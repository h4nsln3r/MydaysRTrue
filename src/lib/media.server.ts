import "server-only";
import { createClient } from "@/lib/supabase/server";
import { addDaysISO, todayLocalISO } from "@/lib/date";
import {
  isMediaCompleted,
  isMediaDayLogDone,
  isMediaListenVia,
  isMediaOtherKind,
  mediaDaySummary,
  yearFromLocalISO,
  type CinemaMediaVisit,
  type DailyMediaContext,
  type MediaDayLog,
  type MediaItem,
  type MediaKind,
  type MediaOtherLog,
  type MonthMediaContext,
  type MonthMediaEntry,
  type MonthMediaOtherEntry,
  type MediaDayLogEntry,
  type YearMediaContext,
} from "@/lib/media";

interface ItemRow {
  id: string;
  year: number;
  kind: string;
  title: string;
  author: string | null;
  director: string | null;
  actors: string | null;
  note: string | null;
  rating: number | null;
  season: number | null;
  total_length: number | null;
  sort_order: number;
  completed_on: string | null;
}

interface LogStat {
  media_item_id: string;
  position: number;
  local_date: string;
}

interface OtherLogRow {
  id: string;
  local_date: string;
  kind: string;
  other_label: string | null;
  listen_via: string | null;
  note: string;
}

const OTHER_LOG_SELECT =
  "id, local_date, kind, other_label, listen_via, note" as const;

function toOtherLog(row: OtherLogRow): MediaOtherLog | null {
  if (!isMediaOtherKind(row.kind)) return null;
  return {
    id: row.id,
    kind: row.kind,
    otherLabel: row.other_label,
    listenVia:
      row.listen_via && isMediaListenVia(row.listen_via) ? row.listen_via : null,
    note: row.note,
  };
}

async function logStatsForItems(
  userId: string,
  itemIds: string[],
): Promise<Map<string, { bestPosition: number; lastActivityDate: string | null }>> {
  if (itemIds.length === 0) return new Map();

  const supabase = await createClient();
  const { data } = await supabase
    .from("media_daily_logs")
    .select("media_item_id, position, local_date")
    .eq("user_id", userId)
    .in("media_item_id", itemIds);

  const map = new Map<string, { bestPosition: number; lastActivityDate: string | null }>();
  for (const row of (data ?? []) as LogStat[]) {
    const prev = map.get(row.media_item_id) ?? {
      bestPosition: 0,
      lastActivityDate: null,
    };
    map.set(row.media_item_id, {
      bestPosition: Math.max(prev.bestPosition, row.position),
      lastActivityDate:
        !prev.lastActivityDate || row.local_date > prev.lastActivityDate
          ? row.local_date
          : prev.lastActivityDate,
    });
  }
  return map;
}

function rowToItem(
  r: ItemRow,
  stats: { bestPosition: number; lastActivityDate: string | null },
): MediaItem {
  const item: MediaItem = {
    id: r.id,
    year: r.year,
    kind: r.kind as MediaKind,
    title: r.title,
    author: r.author,
    director: r.director,
    actors: r.actors,
    note: r.note,
    rating: r.rating,
    season: r.kind === "series" ? r.season : null,
    totalLength: r.total_length,
    sortOrder: r.sort_order,
    bestPosition: stats.bestPosition,
    lastActivityDate: stats.lastActivityDate,
    completedOn: r.completed_on,
    completed: false,
  };
  item.completed = isMediaCompleted(item);
  return item;
}

const MEDIA_ITEM_SELECT =
  "id, year, kind, title, author, director, actors, note, rating, season, total_length, sort_order, completed_on";

export async function getYearMedia(
  userId: string,
  year: number,
): Promise<YearMediaContext> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("media_items")
    .select(MEDIA_ITEM_SELECT)
    .eq("user_id", userId)
    .eq("year", year)
    .is("archived_at", null)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  const rows = data ?? [];
  const stats = await logStatsForItems(
    userId,
    rows.map((r) => r.id),
  );

  return {
    year,
    items: rows.map((r) =>
      rowToItem(r, stats.get(r.id) ?? { bestPosition: 0, lastActivityDate: null }),
    ),
  };
}

async function cinemaVisitsBetween(
  userId: string,
  startISO: string,
  endISO: string,
): Promise<Map<string, CinemaMediaVisit[]>> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("live_events")
    .select("id, event_date, title, director, actors")
    .eq("user_id", userId)
    .eq("kind", "cinema")
    .is("archived_at", null)
    .not("attended_at", "is", null)
    .gte("event_date", startISO)
    .lte("event_date", endISO)
    .order("attended_at", { ascending: true });

  const byDate = new Map<string, CinemaMediaVisit[]>();
  for (const row of data ?? []) {
    const title = row.title.trim();
    if (!title) continue;
    const visits = byDate.get(row.event_date) ?? [];
    visits.push({
      id: row.id,
      title,
      director: row.director?.trim() || null,
      actors: row.actors?.trim() || null,
    });
    byDate.set(row.event_date, visits);
  }
  return byDate;
}

export async function getDailyMedia(
  userId: string,
  localDate: string,
): Promise<DailyMediaContext> {
  const year = yearFromLocalISO(localDate);
  const { items } = await getYearMedia(userId, year);

  const supabase = await createClient();
  const [{ data: dayRows }, { data: otherRows }, cinemaByDate] = await Promise.all([
    supabase
      .from("media_daily_logs")
      .select("media_item_id, position, did_consume")
      .eq("user_id", userId)
      .eq("local_date", localDate),
    supabase
      .from("media_other_logs")
      .select(OTHER_LOG_SELECT)
      .eq("user_id", userId)
      .eq("local_date", localDate)
      .order("created_at", { ascending: true }),
    cinemaVisitsBetween(userId, localDate, localDate),
  ]);

  const dayLogs = (dayRows ?? []).map((row) => ({
    mediaItemId: row.media_item_id,
    position: row.position,
    didConsume: row.did_consume,
  }));
  const otherLogs = (otherRows ?? [])
    .map((row) => toOtherLog(row))
    .filter((row): row is MediaOtherLog => row != null);

  const loggedIds = new Set(dayLogs.map((l) => l.mediaItemId));
  const activeItems = items.filter((item) => !item.completed);
  const availableItems = activeItems.filter((item) => !loggedIds.has(item.id));

  const loggedToday: MediaDayLogEntry[] = [];
  for (const log of dayLogs) {
    if (!isMediaDayLogDone(log)) continue;
    const item = items.find((i) => i.id === log.mediaItemId);
    if (item) loggedToday.push({ log, item });
  }

  return {
    localDate,
    year,
    items: availableItems,
    dayLogs,
    loggedToday,
    otherLogs,
    cinemaVisits: cinemaByDate.get(localDate) ?? [],
    allCompleted: items.length > 0 && activeItems.length === 0,
  };
}

export interface WeekMediaDay {
  date: string;
  isFuture: boolean;
  isToday: boolean;
  /** Full logging context for the day — feeds the week log dialog. */
  context: DailyMediaContext;
  /** One-line summary of what was read/watched that day, if anything. */
  summary: string | null;
}

export interface WeekMediaSummary {
  weekStart: string;
  weekEnd: string;
  /** Year of the week start — used for the "årsvyn" link. */
  year: number;
  days: WeekMediaDay[];
  /** Whether the user has any titles in their library for the week's year(s). */
  hasLibrary: boolean;
}

function datesInRange(startISO: string, endISO: string): string[] {
  const dates: string[] = [];
  let cursor = startISO;
  while (cursor <= endISO) {
    dates.push(cursor);
    cursor = addDaysISO(cursor, 1);
  }
  return dates;
}

/** Logging context for every date in the range — feeds the week and month dialogs. */
export async function getMediaContextsInRange(
  userId: string,
  startISO: string,
  endISO: string,
): Promise<DailyMediaContext[]> {
  const startYear = yearFromLocalISO(startISO);
  const endYear = yearFromLocalISO(endISO);
  const years: number[] = [];
  for (let year = startYear; year <= endYear; year += 1) years.push(year);

  const itemsByYear = new Map<number, MediaItem[]>();
  for (const year of years) {
    const { items } = await getYearMedia(userId, year);
    itemsByYear.set(year, items);
  }

  const supabase = await createClient();
  const [{ data: logRows }, { data: otherRows }, cinemaByDate] = await Promise.all([
    supabase
      .from("media_daily_logs")
      .select("local_date, media_item_id, position, did_consume")
      .eq("user_id", userId)
      .gte("local_date", startISO)
      .lte("local_date", endISO),
    supabase
      .from("media_other_logs")
      .select(OTHER_LOG_SELECT)
      .eq("user_id", userId)
      .gte("local_date", startISO)
      .lte("local_date", endISO)
      .order("created_at", { ascending: true }),
    cinemaVisitsBetween(userId, startISO, endISO),
  ]);

  const logsByDate = new Map<string, MediaDayLog[]>();
  for (const row of logRows ?? []) {
    const arr = logsByDate.get(row.local_date) ?? [];
    arr.push({
      mediaItemId: row.media_item_id,
      position: row.position,
      didConsume: row.did_consume,
    });
    logsByDate.set(row.local_date, arr);
  }

  const othersByDate = new Map<string, MediaOtherLog[]>();
  for (const row of otherRows ?? []) {
    const log = toOtherLog(row);
    if (!log) continue;
    const arr = othersByDate.get(row.local_date) ?? [];
    arr.push(log);
    othersByDate.set(row.local_date, arr);
  }

  return datesInRange(startISO, endISO).map((date) => {
    const year = yearFromLocalISO(date);
    const items = itemsByYear.get(year) ?? [];
    const dayLogs = logsByDate.get(date) ?? [];
    const otherLogs = othersByDate.get(date) ?? [];
    const loggedIds = new Set(dayLogs.map((l) => l.mediaItemId));
    const activeItems = items.filter((item) => !item.completed);
    const availableItems = activeItems.filter((item) => !loggedIds.has(item.id));

    const loggedToday: MediaDayLogEntry[] = [];
    for (const log of dayLogs) {
      if (!isMediaDayLogDone(log)) continue;
      const item = items.find((it) => it.id === log.mediaItemId);
      if (item) loggedToday.push({ log, item });
    }

    return {
      localDate: date,
      year,
      items: availableItems,
      dayLogs,
      loggedToday,
      otherLogs,
      cinemaVisits: cinemaByDate.get(date) ?? [],
      allCompleted: items.length > 0 && activeItems.length === 0,
    };
  });
}

/** Per-day media logging state for the whole week (Mon–Sun). */
export async function getWeekMediaSummary(
  userId: string,
  weekStart: string,
): Promise<WeekMediaSummary> {
  const weekEnd = addDaysISO(weekStart, 6);
  const today = todayLocalISO();
  const contexts = await getMediaContextsInRange(userId, weekStart, weekEnd);
  const days: WeekMediaDay[] = contexts.map((context) => ({
    date: context.localDate,
    isFuture: context.localDate > today,
    isToday: context.localDate === today,
    context,
    summary: mediaDaySummary(
      context.loggedToday,
      context.otherLogs,
      context.cinemaVisits,
    ),
  }));
  const hasLibrary = contexts.some(
    (context) =>
      context.items.length > 0 ||
      context.loggedToday.length > 0 ||
      context.allCompleted,
  );

  return {
    weekStart,
    weekEnd,
    year: yearFromLocalISO(weekStart),
    days,
    hasLibrary,
  };
}

function monthEndFromStart(monthStart: string): string {
  const y = Number(monthStart.slice(0, 4));
  const m = Number(monthStart.slice(5, 7));
  const lastDay = new Date(y, m, 0).getDate();
  return `${monthStart.slice(0, 7)}-${String(lastDay).padStart(2, "0")}`;
}

export async function getMonthMedia(
  userId: string,
  monthStart: string,
): Promise<MonthMediaContext> {
  const monthEnd = monthEndFromStart(monthStart);

  const supabase = await createClient();
  const [{ data: logs }, { data: otherRows }] = await Promise.all([
    supabase
      .from("media_daily_logs")
      .select("local_date, media_item_id, position, did_consume")
      .eq("user_id", userId)
      .gte("local_date", monthStart)
      .lte("local_date", monthEnd)
      .order("local_date", { ascending: true }),
    supabase
      .from("media_other_logs")
      .select(OTHER_LOG_SELECT)
      .eq("user_id", userId)
      .gte("local_date", monthStart)
      .lte("local_date", monthEnd)
      .order("local_date", { ascending: true })
      .order("created_at", { ascending: true }),
  ]);

  const others: MonthMediaOtherEntry[] = [];
  for (const row of otherRows ?? []) {
    const log = toOtherLog(row);
    if (!log) continue;
    others.push({
      id: log.id,
      localDate: row.local_date,
      kind: log.kind,
      otherLabel: log.otherLabel,
      listenVia: log.listenVia,
      note: log.note,
    });
  }

  const logRows = logs ?? [];
  if (logRows.length === 0) {
    return { monthStart, entries: [], others };
  }

  const itemIds = [...new Set(logRows.map((r) => r.media_item_id))];
  const { data: itemRows } = await supabase
    .from("media_items")
    .select(MEDIA_ITEM_SELECT)
    .eq("user_id", userId)
    .in("id", itemIds)
    .is("archived_at", null);

  const stats = await logStatsForItems(userId, itemIds);
  const itemById = new Map(
    (itemRows ?? []).map((r) => [
      r.id,
      rowToItem(r, stats.get(r.id) ?? { bestPosition: 0, lastActivityDate: null }),
    ]),
  );

  const entries: MonthMediaEntry[] = [];
  for (const row of logRows) {
    const item = itemById.get(row.media_item_id);
    if (!item) continue;
    if (!row.did_consume && row.position <= 0) continue;
    entries.push({
      localDate: row.local_date,
      item,
      position: row.position,
      didConsume: row.did_consume,
    });
  }

  return { monthStart, entries, others };
}

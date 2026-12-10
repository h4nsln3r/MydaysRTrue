import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { BathingSessionForWeek } from "@/lib/bathing";
import {
  bathingWaterTempError,
  formatBathingJournalBody,
  parseBathingJournalBody,
} from "@/lib/bathing";
import type { CardioSessionForWeek } from "@/lib/cardio";
import { cardioSessionDisplay, formatCardioDetail } from "@/lib/cardio";
import type { SportSessionForWeek } from "@/lib/sport";
import { formatSportDetail } from "@/lib/sport";
import { addDaysISO, isoWeekdayFromLocalISO } from "@/lib/date";
import type { GymSessionForWeek } from "@/lib/gym";
import { gymWarmupSummary } from "@/lib/gym";
import {
  applyJournalEntryEdits,
  applyJournalEntryOrder,
  buildJournalNarrative,
  buildJournalPreview,
  intakeIdFromJournalEntryId,
  journalTrackedItemDescription,
  mealIdFromJournalEntryId,
  snackJournalEntryId,
  snackSlotFromJournalEntryId,
  type DailyJournal,
  type JournalDisplayEntry,
  type ManualJournalEntry,
  type WeekJournalDay,
  type WeekJournalSummary,
} from "@/lib/journal";
import { INTAKE_REQUIRES_DESCRIPTION } from "@/lib/intake";
import { foodDrinkSummary, foodMacroLabel, foodRatingLabel } from "@/lib/meal-log";
import { MOOD_ICON, MOOD_LABEL, type MoodKey } from "@/lib/mood";
import { isMoodKey } from "@/lib/mood";
import {
  formatMonthlyTaskDetail,
  formatWeeklyTaskDetail,
  musicSessionIcon,
  musicSessionTitle,
  weeklyTaskVisibleOnLocalDate,
  type MonthlyTaskForMonth,
  type WeeklyTaskForWeek,
} from "@/lib/tasks";
import { monthlyTaskDisplayTitle } from "@/lib/monthly-finance";
import { monthlyTasksOnLocalDate } from "@/lib/monthly-bills";
import type { MonthlyBillsWeekContext } from "@/lib/tasks.server";
import { formatWeightKg } from "@/lib/format";
import type { WeightWeekPlan } from "@/lib/weight";
import {
  formatTripDayTitle,
  type TripDayContext,
} from "@/lib/leave";
import {
  WORK_KIND_FULL_LABEL,
  WORK_KIND_ICON,
  workNeedsEnd,
  type WorkDailyLog,
} from "@/lib/work";
import {
  getJournalTrackersForDate,
  getJournalTrackersForWeek,
  intakeJournalIcon,
  intakeJournalTitle,
  mealJournalBody,
  mealJournalIcon,
  mealJournalTitle,
  type JournalDailyTrackers,
} from "@/lib/journal-trackers.server";
import { SNACK_ICON, SNACK_LABEL } from "@/lib/habits";
import { formatMl } from "@/lib/water";

interface ManualRow {
  id: string;
  local_date: string;
  body: string;
  created_at: string;
  updated_at: string;
}

function rowToManual(r: ManualRow): ManualJournalEntry {
  return {
    id: r.id,
    localDate: r.local_date,
    body: r.body,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function manualToDisplay(entry: ManualJournalEntry): JournalDisplayEntry {
  return {
    id: entry.id,
    source: "manual",
    icon: "📝",
    title: "Anteckning",
    body: entry.body,
    at: entry.createdAt,
    editable: true,
  };
}

export interface JournalDayContext {
  localDate: string;
  gymSessions: GymSessionForWeek[];
  cardioSessions: CardioSessionForWeek[];
  sportSessions: SportSessionForWeek[];
  bathingSessions: BathingSessionForWeek[];
  tasks: WeeklyTaskForWeek[];
  monthlyTasks?: MonthlyTaskForMonth[];
  mood: MoodKey | null;
  moodNote: string | null;
  /** First time the day's mood was saved. */
  moodLoggedAt?: string | null;
  weightKg: number | null;
  /** When the weigh-in was saved. Keeps the journal on that clock time. */
  weightLoggedAt?: string | null;
  work: WorkDailyLog | null;
  tripDay?: TripDayContext | null;
  trackers?: JournalDailyTrackers;
}

export interface WeekJournalContext {
  weekStart: string;
  gymSessions: GymSessionForWeek[];
  cardioSessions: CardioSessionForWeek[];
  sportSessions: SportSessionForWeek[];
  bathingSessions: BathingSessionForWeek[];
  tasks: WeeklyTaskForWeek[];
  monthlyBillsWeek?: MonthlyBillsWeekContext;
  weightPlan: WeightWeekPlan;
  workByDate: Map<string, WorkDailyLog>;
  tripByDate?: Map<string, TripDayContext>;
}

function buildTrackerEntries(trackers: JournalDailyTrackers): JournalDisplayEntry[] {
  const entries: JournalDisplayEntry[] = [];

  for (const meal of trackers.meals) {
    entries.push({
      id: `meal-${meal.id}`,
      source: "meal",
      icon: mealJournalIcon(meal.meal),
      title: mealJournalTitle(meal.meal),
      body: [
        mealJournalBody(
          meal.meal,
          meal.description,
          meal.waterMl,
          meal.cookedBy,
          meal.mealBoxes,
          meal.restaurantName,
          meal.cookedByName,
        ),
        foodDrinkSummary(meal.waterMl, meal.drinkNote),
        foodRatingLabel(meal.rating),
        foodMacroLabel(meal.calories, meal.proteinG),
      ]
        .filter(Boolean)
        .join(" · "),
      at: meal.loggedAt,
      editable: false,
      tracksMacros: true,
      calories: meal.calories,
      proteinG: meal.proteinG,
    });
  }

  for (const snack of trackers.snacks) {
    entries.push({
      id: snackJournalEntryId(snack.slot),
      source: "snack",
      icon: SNACK_ICON[snack.slot],
      title: SNACK_LABEL[snack.slot],
      body: [
        snack.description.trim() || "Mellanmål",
        foodDrinkSummary(snack.waterMl, snack.drinkNote),
        foodRatingLabel(snack.rating),
        foodMacroLabel(snack.calories, snack.proteinG),
      ]
        .filter(Boolean)
        .join(" · "),
      at: snack.loggedAt,
      editable: false,
      tracksMacros: true,
      calories: snack.calories,
      proteinG: snack.proteinG,
    });
  }

  for (const item of trackers.intake) {
    const note = item.description.trim();
    const body = [
      item.kind === "creatine"
        ? note || "Kreatin"
        : item.kind === "shake"
          ? note || "Shake"
          : note,
      item.kind === "fruit" || item.kind === "shake"
        ? foodMacroLabel(item.calories, item.proteinG)
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
    entries.push({
      id: `intake-${item.id}`,
      source: "intake",
      icon: intakeJournalIcon(item.kind),
      title: intakeJournalTitle(item.kind),
      body,
      at: item.loggedAt,
      editable: false,
      tracksMacros: item.kind === "fruit" || item.kind === "shake",
      calories: item.calories,
      proteinG: item.proteinG,
    });
  }

  for (const log of trackers.waterLogs) {
    const body = log.note?.trim()
      ? `${formatMl(log.amountMl)} — ${log.note.trim()}`
      : formatMl(log.amountMl);
    entries.push({
      id: `water-${log.id}`,
      source: "water",
      icon: "💧",
      title: "Vatten",
      body,
      at: log.loggedAt,
      editable: false,
    });
  }

  for (const habit of trackers.habits) {
    const statusText =
      habit.status === "yes"
        ? habit.label
        : `${habit.label} (delvis)`;
    const habitNote = habit.note?.trim();
    entries.push({
      id: `habit-${habit.id}`,
      source: "habit",
      icon: habit.icon,
      title: habit.label,
      body: habitNote ? `${statusText} — ${habitNote}` : statusText,
      at: habit.loggedAt,
      editable: false,
    });
  }

  if (trackers.activity.loggedAt) {
    const parts: string[] = [];
    if (trackers.activity.steps != null && trackers.activity.steps > 0) {
      parts.push(`${trackers.activity.steps.toLocaleString("sv-SE")} steg`);
    }
    if (
      trackers.activity.activityHours != null &&
      trackers.activity.activityHours > 0
    ) {
      parts.push(`${trackers.activity.activityHours} h aktivitet`);
    }
    if (parts.length > 0) {
      entries.push({
        id: `activity-${trackers.activity.loggedAt}`,
        source: "activity",
        icon: "👟",
        title: "Aktivitet",
        body: parts.join(", "),
        at: trackers.activity.loggedAt,
        editable: false,
      });
    }
  }

  for (const mediaEntry of trackers.media) {
    const kindLabel = mediaEntry.kindLabel.toLowerCase();
    const parts = [
      mediaEntry.detail
        ? `${kindLabel}: ${mediaEntry.title} (${mediaEntry.detail})`
        : `${kindLabel}: ${mediaEntry.title}`,
    ];
    if (mediaEntry.note?.trim()) {
      parts.push(mediaEntry.note.trim());
    }
    entries.push({
      id: mediaEntry.entryId,
      source: "media",
      icon: "📺",
      title: mediaEntry.kindLabel,
      body: parts.join(" — "),
      at: mediaEntry.loggedAt,
      editable: false,
    });
  }

  for (const event of trackers.liveEvents) {
    const parts = [event.title];
    if (event.kindLabel) parts.push(event.kindLabel);
    if (event.location) parts.push(event.location);
    if (event.director) parts.push(event.director);
    if (event.actors) parts.push(event.actors);
    if (event.ratingLabel) parts.push(event.ratingLabel);
    if (event.note?.trim()) parts.push(event.note.trim());
    entries.push({
      id: `live-event-${event.id}`,
      source: "live_event",
      icon: event.icon,
      title: event.title,
      body: parts.join(" · "),
      at: event.loggedAt,
      editable: false,
    });
  }

  if (trackers.mobileGames) {
    entries.push({
      id: `games-${trackers.mobileGames.loggedAt}`,
      source: "mobile_game",
      icon: "📱",
      title: "Mobilspel",
      body: trackers.mobileGames.labels.join(", "),
      at: trackers.mobileGames.loggedAt,
      editable: false,
    });
  }

  if (trackers.smokeFree) {
    entries.push({
      id: `smoke-free-${trackers.smokeFree.loggedAt}`,
      source: "habit",
      icon: "🚭",
      title: "Rökfri",
      body: trackers.smokeFree.body,
      at: trackers.smokeFree.loggedAt,
      editable: false,
    });
  }

  return entries;
}

function buildAutoEntries(ctx: JournalDayContext): JournalDisplayEntry[] {
  const entries: JournalDisplayEntry[] = [];

  if (ctx.trackers) {
    entries.push(...buildTrackerEntries(ctx.trackers));
  }

  for (const s of ctx.gymSessions) {
    if (!s.placement.doneAt) continue;
    const userNote = s.placement.note?.trim();
    const parts: string[] = [];
    const warmup = gymWarmupSummary(
      s.placement.warmup,
      s.placement.warmupOther,
    );
    if (!userNote && warmup) {
      parts.push(
        s.placement.warmup === "annat"
          ? warmup.label
          : `Uppvärmning: ${warmup.label}`,
      );
    }
    entries.push({
      id: `gym-${s.placement.id}`,
      source: "gym",
      icon: s.icon,
      title: s.label,
      body: userNote || (parts.length > 0 ? parts.join(". ") : s.label),
      at: s.placement.doneAt,
      editable: false,
    });
  }

  for (const s of ctx.cardioSessions) {
    if (!s.placement.doneAt) continue;
    const display = cardioSessionDisplay(s);
    entries.push({
      id: `cardio-${s.placement.id}`,
      source: "cardio",
      icon: display.icon,
      title: display.label,
      body: formatCardioDetail(s.placement) ?? "Pass klart.",
      at: s.placement.doneAt,
      editable: false,
    });
  }

  for (const s of ctx.sportSessions) {
    if (!s.placement.doneAt) continue;
    entries.push({
      id: `sport-${s.placement.id}`,
      source: "sport",
      icon: s.icon,
      title: s.placement.actualSport?.trim() || s.label,
      body: formatSportDetail(s.placement) ?? "Pass klart.",
      at: s.placement.doneAt,
      editable: false,
    });
  }

  for (const s of ctx.bathingSessions) {
    if (!s.placement.doneAt) continue;
    entries.push({
      id: `bathing-${s.placement.id}`,
      source: "bathing",
      icon: s.icon,
      title: s.label,
      body: formatBathingJournalBody(
        s.placement.waterTempC,
        s.placement.note,
        s.description,
      ),
      at: s.placement.doneAt,
      editable: false,
    });
  }

  for (const t of journalWeeklyTasksForDate(ctx.tasks, ctx.localDate)) {
    const placement = t.placement!;
    const parts: string[] = [];
    const purchaseDetail = formatWeeklyTaskDetail(placement);

    if (purchaseDetail) {
      parts.push(purchaseDetail);
    } else {
      if (placement.planNote) parts.push(`Plan: ${placement.planNote}`);
      if (placement.band) parts.push(placement.band);
    }

    const note = placement.note?.trim();
    const purchaseText = placement.shopLocation?.trim();
    if (
      note &&
      note !== purchaseText &&
      !(purchaseDetail && purchaseDetail.includes(note))
    ) {
      parts.push(note);
    } else if (note && !purchaseDetail) {
      parts.push(note);
    }

    entries.push({
      id: `task-${placement.id}`,
      source: "task",
      icon: musicSessionIcon(t, placement),
      title: musicSessionTitle(t, placement),
      body: parts.length > 0 ? parts.join(". ") : "Klar.",
      at: placement.doneAt!,
      editable: false,
    });
  }

  for (const entry of journalChecklistCompletionsForDate(ctx.tasks, ctx.localDate)) {
    entries.push(entry);
  }

  for (const t of journalMonthlyTasksForDate(ctx.monthlyTasks ?? [])) {
    const completion = t.completion!;
    const detail = formatMonthlyTaskDetail(t, completion);
    entries.push({
      id: `monthly-task-${completion.id}`,
      source: "task",
      icon: t.icon,
      title: monthlyTaskDisplayTitle(t, completion),
      body: detail ?? "Klar.",
      at: completion.doneAt!,
      editable: false,
    });
  }

  const tripDay = ctx.tripDay;
  if (tripDay && tripDay.doneAt) {
    const note = tripDay.note.trim();
    entries.push({
      id: `trip-${tripDay.periodId}-${tripDay.localDate}`,
      source: "trip",
      icon: "✈️",
      title: formatTripDayTitle(tripDay.title, tripDay.dayIndex, tripDay.dayCount),
      body: note || "Resedag.",
      at: tripDay.doneAt,
      editable: false,
    });
  }

  if (ctx.mood) {
    const note = ctx.moodNote?.trim();
    entries.push({
      id: `mood-${ctx.localDate}`,
      source: "mood",
      icon: MOOD_ICON[ctx.mood],
      title: "Dagskänsla",
      body: note ? `${MOOD_LABEL[ctx.mood]} — ${note}` : MOOD_LABEL[ctx.mood],
      at: ctx.moodLoggedAt ?? `${ctx.localDate}T21:59:59.000Z`,
      editable: false,
    });
  }

  if (ctx.weightKg != null) {
    entries.push({
      id: `weight-${ctx.localDate}`,
      source: "weight",
      icon: "⚖️",
      title: "Vikt",
      body: formatWeightKg(ctx.weightKg),
      at: ctx.weightLoggedAt ?? `${ctx.localDate}T12:00:00.000Z`,
      editable: false,
    });
  }

  if (ctx.work?.startedAt) {
    entries.push({
      id: `work-start-${ctx.localDate}`,
      source: "work_start",
      icon: ctx.work.kind ? WORK_KIND_ICON[ctx.work.kind] : "💼",
      title: ctx.work.kind ? WORK_KIND_FULL_LABEL[ctx.work.kind] : "Jobb start",
      body: ctx.work.startNote?.trim() || "",
      at: ctx.work.startedAt,
      editable: false,
      workKind: ctx.work.kind,
    });
  }

  if (ctx.work?.endedAt && workNeedsEnd(ctx.work)) {
    entries.push({
      id: `work-end-${ctx.localDate}`,
      source: "work_end",
      icon: "🏠",
      title: "Jobb slut",
      body: ctx.work.endNote?.trim() || "",
      at: ctx.work.endedAt,
      editable: false,
    });
  }

  return entries;
}

function mergeJournalEntries(
  manual: ManualJournalEntry[],
  auto: JournalDisplayEntry[],
): JournalDisplayEntry[] {
  return [...manual.map(manualToDisplay), ...auto].sort(
    (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
  );
}

export async function getJournalEntryOrder(
  userId: string,
  localDate: string,
): Promise<Map<string, number>> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("journal_entry_orders")
    .select("entry_id, sort_order")
    .eq("user_id", userId)
    .eq("local_date", localDate)
    .order("sort_order", { ascending: true });

  const map = new Map<string, number>();
  for (const row of data ?? []) {
    map.set(row.entry_id, row.sort_order);
  }
  return map;
}

export async function getJournalEntryOrdersForWeek(
  userId: string,
  weekStart: string,
): Promise<Map<string, Map<string, number>>> {
  const weekEnd = addDaysISO(weekStart, 6);
  const supabase = await createClient();
  const { data } = await supabase
    .from("journal_entry_orders")
    .select("local_date, entry_id, sort_order")
    .eq("user_id", userId)
    .gte("local_date", weekStart)
    .lte("local_date", weekEnd)
    .order("sort_order", { ascending: true });

  const byDate = new Map<string, Map<string, number>>();
  for (const row of data ?? []) {
    const map = byDate.get(row.local_date) ?? new Map<string, number>();
    map.set(row.entry_id, row.sort_order);
    byDate.set(row.local_date, map);
  }
  return byDate;
}

export async function saveJournalEntryOrder(
  userId: string,
  localDate: string,
  orderedIds: string[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();

  const { error: deleteError } = await supabase
    .from("journal_entry_orders")
    .delete()
    .eq("user_id", userId)
    .eq("local_date", localDate);
  if (deleteError) return { ok: false, error: deleteError.message };

  if (orderedIds.length === 0) return { ok: true };

  const rows = orderedIds.map((entry_id, sort_order) => ({
    user_id: userId,
    local_date: localDate,
    entry_id,
    sort_order,
  }));

  const { error: insertError } = await supabase
    .from("journal_entry_orders")
    .insert(rows);
  if (insertError) return { ok: false, error: insertError.message };

  return { ok: true };
}

export async function getJournalEntryEdits(
  userId: string,
  localDate: string,
): Promise<Map<string, string>> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("journal_entry_edits")
    .select("entry_id, body")
    .eq("user_id", userId)
    .eq("local_date", localDate);

  const map = new Map<string, string>();
  for (const row of data ?? []) {
    map.set(row.entry_id, row.body);
  }
  return map;
}

export async function getJournalEntryEditsForWeek(
  userId: string,
  weekStart: string,
): Promise<Map<string, Map<string, string>>> {
  const weekEnd = addDaysISO(weekStart, 6);
  const supabase = await createClient();
  const { data } = await supabase
    .from("journal_entry_edits")
    .select("local_date, entry_id, body")
    .eq("user_id", userId)
    .gte("local_date", weekStart)
    .lte("local_date", weekEnd);

  const byDate = new Map<string, Map<string, string>>();
  for (const row of data ?? []) {
    const map = byDate.get(row.local_date) ?? new Map<string, string>();
    map.set(row.entry_id, row.body);
    byDate.set(row.local_date, map);
  }
  return byDate;
}

const TRACKED_ITEM_DESC_MAX = 280;

export async function clearPlacementJournalEdit(
  userId: string,
  weekStart: string,
  weekday: number | null,
  entryId: string,
): Promise<void> {
  if (weekday == null) return;
  await clearJournalEntryEdit(
    userId,
    addDaysISO(weekStart, weekday - 1),
    entryId,
  );
}

async function clearJournalEntryEdit(
  userId: string,
  localDate: string,
  entryId: string,
): Promise<void> {
  const supabase = await createClient();
  await supabase
    .from("journal_entry_edits")
    .delete()
    .eq("user_id", userId)
    .eq("local_date", localDate)
    .eq("entry_id", entryId);
}

export async function clearSnackJournalEdits(
  userId: string,
  localDate: string,
  slot: 1 | 2,
): Promise<void> {
  const supabase = await createClient();
  const prefix = snackJournalEntryId(slot);
  await supabase
    .from("journal_entry_edits")
    .delete()
    .eq("user_id", userId)
    .eq("local_date", localDate)
    .or(`entry_id.eq.${prefix},entry_id.like.${prefix}-%`);
}

export async function clearIntakeJournalEdits(
  userId: string,
  localDate: string,
  intakeId: string,
): Promise<void> {
  await clearJournalEntryEdit(userId, localDate, `intake-${intakeId}`);
}

function trackedItemDescriptionFromJournalBody(
  body: string,
  requiredError: string,
): { ok: true; description: string } | { ok: false; error: string } {
  const description = journalTrackedItemDescription(body);
  if (!description) return { ok: false, error: requiredError };
  if (description.length > TRACKED_ITEM_DESC_MAX) {
    return { ok: false, error: "Håll det under 280 tecken." };
  }
  return { ok: true, description };
}

async function saveMealJournalEdit(
  userId: string,
  localDate: string,
  entryId: string,
  body: string,
  macros?: { calories: number | null; proteinG: number | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const mealId = mealIdFromJournalEntryId(entryId);
  if (!mealId) return { ok: false, error: "Ogiltig måltid." };

  const parsed = trackedItemDescriptionFromJournalBody(body, "Skriv vad du åt.");
  if (!parsed.ok) return parsed;

  const supabase = await createClient();
  const { data: existing, error: lookupError } = await supabase
    .from("meal_entries")
    .select("id")
    .eq("id", mealId)
    .eq("user_id", userId)
    .eq("local_date", localDate)
    .maybeSingle();
  if (lookupError) return { ok: false, error: lookupError.message };
  if (!existing) return { ok: false, error: "Måltiden hittades inte." };

  const { error } = await supabase
    .from("meal_entries")
    .update({
      description: parsed.description,
      ...(macros
        ? { calories: macros.calories, protein_g: macros.proteinG }
        : {}),
    })
    .eq("id", existing.id)
    .eq("user_id", userId);
  if (error) return { ok: false, error: error.message };

  await clearJournalEntryEdit(userId, localDate, entryId);
  return { ok: true };
}

async function saveSnackJournalEdit(
  userId: string,
  localDate: string,
  entryId: string,
  body: string,
  macros?: { calories: number | null; proteinG: number | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const slot = snackSlotFromJournalEntryId(entryId);
  if (!slot) return { ok: false, error: "Ogiltigt mellanmål." };

  const parsed = trackedItemDescriptionFromJournalBody(
    body,
    "Skriv vad mellanmålet innehöll.",
  );
  if (!parsed.ok) return parsed;

  const supabase = await createClient();
  const { data: existing, error: lookupError } = await supabase
    .from("snack_checks")
    .select("slot")
    .eq("user_id", userId)
    .eq("local_date", localDate)
    .eq("slot", slot)
    .maybeSingle();
  if (lookupError) return { ok: false, error: lookupError.message };
  if (!existing) return { ok: false, error: "Mellanmålet hittades inte." };

  const { error } = await supabase
    .from("snack_checks")
    .update({
      description: parsed.description,
      ...(macros
        ? { calories: macros.calories, protein_g: macros.proteinG }
        : {}),
    })
    .eq("user_id", userId)
    .eq("local_date", localDate)
    .eq("slot", slot);
  if (error) return { ok: false, error: error.message };

  await clearSnackJournalEdits(userId, localDate, slot);
  return { ok: true };
}

async function saveIntakeJournalEdit(
  userId: string,
  localDate: string,
  entryId: string,
  body: string,
  macros?: { calories: number | null; proteinG: number | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const intakeId = intakeIdFromJournalEntryId(entryId);
  if (!intakeId) return { ok: false, error: "Ogiltig intake." };

  const supabase = await createClient();
  const { data: existing, error: lookupError } = await supabase
    .from("intake_entries")
    .select("id, kind")
    .eq("id", intakeId)
    .eq("user_id", userId)
    .eq("local_date", localDate)
    .maybeSingle();
  if (lookupError) return { ok: false, error: lookupError.message };
  if (!existing) return { ok: false, error: "Intaget hittades inte." };

  const description = journalTrackedItemDescription(body);
  if (INTAKE_REQUIRES_DESCRIPTION[existing.kind] && !description) {
    return { ok: false, error: "Skriv vad du åt." };
  }
  if (description.length > TRACKED_ITEM_DESC_MAX) {
    return { ok: false, error: "Håll det under 280 tecken." };
  }

  const tracksMacros = existing.kind === "fruit" || existing.kind === "shake";
  const { error } = await supabase
    .from("intake_entries")
    .update({
      description,
      ...(tracksMacros && macros
        ? { calories: macros.calories, protein_g: macros.proteinG }
        : {}),
    })
    .eq("id", existing.id)
    .eq("user_id", userId);
  if (error) return { ok: false, error: error.message };

  await clearIntakeJournalEdits(userId, localDate, existing.id);
  return { ok: true };
}

async function saveBathingJournalEdit(
  userId: string,
  localDate: string,
  entryId: string,
  body: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const placementId = entryId.slice("bathing-".length);
  if (!placementId) return { ok: false, error: "Ogiltigt bad." };

  const supabase = await createClient();
  const { data: placement, error: lookupError } = await supabase
    .from("bathing_week_placements")
    .select("id, template_id, week_start, weekday, done_at")
    .eq("id", placementId)
    .eq("user_id", userId)
    .maybeSingle();
  if (lookupError) return { ok: false, error: lookupError.message };
  if (!placement?.done_at || placement.weekday == null) {
    return { ok: false, error: "Badet är inte klarmarkerat." };
  }
  if (addDaysISO(placement.week_start, placement.weekday - 1) !== localDate) {
    return { ok: false, error: "Badet hör inte till den här dagen." };
  }

  const { data: template, error: templateError } = await supabase
    .from("bathing_session_templates")
    .select("key, description")
    .eq("id", placement.template_id)
    .eq("user_id", userId)
    .maybeSingle();
  if (templateError) return { ok: false, error: templateError.message };
  if (!template) return { ok: false, error: "Badet hittades inte." };

  const parsed = parseBathingJournalBody(body);
  const tempError = bathingWaterTempError(template.key, parsed.waterTempC);
  if (tempError) {
    const missing =
      parsed.waterTempC == null &&
      (template.key === "bad" || template.key.startsWith("bad_"));
    return {
      ok: false,
      error: missing
        ? "Skriv temperaturen i texten, t.ex. 4°C."
        : tempError,
    };
  }
  if (parsed.note && parsed.note.length > 280) {
    return { ok: false, error: "Håll kommentaren under 280 tecken." };
  }

  const { error } = await supabase
    .from("bathing_week_placements")
    .update({
      water_temp_c: parsed.waterTempC,
      note: parsed.note,
    })
    .eq("id", placement.id)
    .eq("user_id", userId);
  if (error) return { ok: false, error: error.message };

  const canonical = formatBathingJournalBody(
    parsed.waterTempC,
    parsed.note,
    template.description,
  );
  if (canonical === body.trim()) {
    await clearJournalEntryEdit(userId, localDate, entryId);
    return { ok: true };
  }

  const { error: editError } = await supabase.from("journal_entry_edits").upsert(
    {
      user_id: userId,
      local_date: localDate,
      entry_id: entryId,
      body,
    },
    { onConflict: "user_id,local_date,entry_id" },
  );
  if (editError) return { ok: false, error: editError.message };
  return { ok: true };
}

export async function saveJournalEntryEdit(
  userId: string,
  localDate: string,
  entryId: string,
  body: string,
  macros?: { calories: number | null; proteinG: number | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (mealIdFromJournalEntryId(entryId)) {
    return saveMealJournalEdit(userId, localDate, entryId, body, macros);
  }
  if (snackSlotFromJournalEntryId(entryId)) {
    return saveSnackJournalEdit(userId, localDate, entryId, body, macros);
  }
  if (intakeIdFromJournalEntryId(entryId)) {
    return saveIntakeJournalEdit(userId, localDate, entryId, body, macros);
  }
  if (entryId.startsWith("bathing-")) {
    return saveBathingJournalEdit(userId, localDate, entryId, body);
  }

  const supabase = await createClient();
  const { error } = await supabase.from("journal_entry_edits").upsert(
    {
      user_id: userId,
      local_date: localDate,
      entry_id: entryId,
      body,
    },
    { onConflict: "user_id,local_date,entry_id" },
  );
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function getManualJournalEntries(
  userId: string,
  localDate: string,
): Promise<ManualJournalEntry[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("journal_entries")
    .select("id, local_date, body, created_at, updated_at")
    .eq("user_id", userId)
    .eq("local_date", localDate)
    .order("created_at", { ascending: true });
  return (data ?? []).map(rowToManual);
}

export async function getManualJournalEntriesForWeek(
  userId: string,
  weekStart: string,
): Promise<ManualJournalEntry[]> {
  const weekEnd = addDaysISO(weekStart, 6);
  const supabase = await createClient();
  const { data } = await supabase
    .from("journal_entries")
    .select("id, local_date, body, created_at, updated_at")
    .eq("user_id", userId)
    .gte("local_date", weekStart)
    .lte("local_date", weekEnd)
    .order("created_at", { ascending: true });
  return (data ?? []).map(rowToManual);
}

async function getMoodsForWeek(
  userId: string,
  weekStart: string,
): Promise<
  Map<string, { mood: MoodKey; note: string | null; loggedAt: string }>
> {
  const weekEnd = addDaysISO(weekStart, 6);
  const supabase = await createClient();
  const { data } = await supabase
    .from("mood_daily_logs")
    .select("local_date, mood, note, created_at")
    .eq("user_id", userId)
    .gte("local_date", weekStart)
    .lte("local_date", weekEnd);

  const map = new Map<
    string,
    { mood: MoodKey; note: string | null; loggedAt: string }
  >();
  for (const row of data ?? []) {
    if (isMoodKey(row.mood)) {
      map.set(row.local_date, {
        mood: row.mood,
        note: row.note?.trim() || null,
        loggedAt: row.created_at,
      });
    }
  }
  return map;
}

function sessionsForDate<T extends { placement: { weekday: number | null } }>(
  sessions: T[],
  localDate: string,
): T[] {
  const weekday = isoWeekdayFromLocalISO(localDate);
  return sessions.filter(
    (s) => s.placement.weekday != null && s.placement.weekday === weekday,
  );
}

/** Weekly tasks completed on this calendar day (the day they were planned). */
function journalWeeklyTasksForDate(
  tasks: WeeklyTaskForWeek[],
  localDate: string,
): WeeklyTaskForWeek[] {
  return tasks.filter(
    (t) => Boolean(t.placement?.doneAt) && weeklyTaskVisibleOnLocalDate(t, localDate),
  );
}

/** Checklist sub-tasks completed on this calendar day. */
function journalChecklistCompletionsForDate(
  tasks: WeeklyTaskForWeek[],
  localDate: string,
): JournalDisplayEntry[] {
  const entries: JournalDisplayEntry[] = [];

  for (const task of tasks) {
    if (task.completionKind !== "music") continue;
    const checklistById = new Map(task.checklist.map((item) => [item.id, item]));

    for (const completion of task.checklistCompletions) {
      if (completion.localDate !== localDate) continue;
      const item = checklistById.get(completion.checklistItemId);
      if (!item) continue;

      const body = completion.note?.trim() || item.text;
      entries.push({
        id: `task-checklist-${completion.id}`,
        source: "task_checklist",
        icon: task.icon,
        title: `${task.title}: ${item.text}`,
        body,
        at: completion.doneAt,
        editable: false,
      });
    }
  }

  return entries;
}

/** Monthly tasks for this day that are done (callers already scope by planned day). */
function journalMonthlyTasksForDate(
  tasks: MonthlyTaskForMonth[],
): MonthlyTaskForMonth[] {
  return tasks.filter((t) => t.completion?.doneAt != null);
}

function monthlyTasksForDate(
  billsWeek: MonthlyBillsWeekContext,
  localDate: string,
): MonthlyTaskForMonth[] {
  const monthStart = `${localDate.slice(0, 7)}-01`;
  const merged = billsWeek.tasks.map((task) => {
    const all =
      billsWeek.completionsByTaskMonth.get(`${task.id}|${monthStart}`) ??
      task.completions ??
      [];
    return {
      ...task,
      completion:
        all.find((c) => !c.isInstance) ?? all[0] ?? task.completion ?? null,
      completions: all,
    };
  });
  return monthlyTasksOnLocalDate(
    merged,
    localDate,
    billsWeek.completionsByTaskMonth,
    { includeWhenDone: true },
  );
}

function weightForDate(
  weightPlan: WeightWeekPlan,
  localDate: string,
): { weightKg: number; loggedAt: string } | null {
  if (!weightPlan.enabled || weightPlan.log?.localDate !== localDate) return null;
  return {
    weightKg: weightPlan.log.weightKg,
    loggedAt: weightPlan.log.loggedAt,
  };
}

export function buildDailyJournal(
  manual: ManualJournalEntry[],
  ctx: JournalDayContext,
  savedOrder?: Map<string, number> | null,
  savedEdits?: Map<string, string> | null,
): DailyJournal {
  const entries = applyJournalEntryOrder(
    applyJournalEntryEdits(
      mergeJournalEntries(manual, buildAutoEntries(ctx)),
      savedEdits,
    ),
    savedOrder,
  );
  const narrative = buildJournalNarrative(entries);
  return {
    localDate: ctx.localDate,
    entries,
    narrative,
  };
}

export async function getDailyJournal(
  userId: string,
  ctx: JournalDayContext,
): Promise<DailyJournal> {
  const [manual, trackers, savedOrder, savedEdits] = await Promise.all([
    getManualJournalEntries(userId, ctx.localDate),
    ctx.trackers
      ? Promise.resolve(ctx.trackers)
      : getJournalTrackersForDate(userId, ctx.localDate),
    getJournalEntryOrder(userId, ctx.localDate),
    getJournalEntryEdits(userId, ctx.localDate),
  ]);
  return buildDailyJournal(manual, { ...ctx, trackers }, savedOrder, savedEdits);
}

export async function getWeekJournalSummary(
  userId: string,
  context: WeekJournalContext,
): Promise<WeekJournalSummary> {
  const [manualEntries, moods, trackersByDate, ordersByDate, editsByDate] =
    await Promise.all([
      getManualJournalEntriesForWeek(userId, context.weekStart),
      getMoodsForWeek(userId, context.weekStart),
      getJournalTrackersForWeek(
        userId,
        context.weekStart,
        addDaysISO(context.weekStart, 6),
      ),
      getJournalEntryOrdersForWeek(userId, context.weekStart),
      getJournalEntryEditsForWeek(userId, context.weekStart),
    ]);

  const manualByDate = new Map<string, ManualJournalEntry[]>();
  for (const entry of manualEntries) {
    const list = manualByDate.get(entry.localDate) ?? [];
    list.push(entry);
    manualByDate.set(entry.localDate, list);
  }

  const days: WeekJournalDay[] = [];
  for (let i = 0; i < 7; i++) {
    const localDate = addDaysISO(context.weekStart, i);
    const weight = weightForDate(context.weightPlan, localDate);
    const dayCtx: JournalDayContext = {
      localDate,
      gymSessions: sessionsForDate(context.gymSessions, localDate),
      cardioSessions: sessionsForDate(context.cardioSessions, localDate),
      sportSessions: sessionsForDate(context.sportSessions, localDate),
      bathingSessions: sessionsForDate(context.bathingSessions, localDate),
      tasks: context.tasks,
      monthlyTasks: context.monthlyBillsWeek
        ? monthlyTasksForDate(context.monthlyBillsWeek, localDate)
        : undefined,
      mood: moods.get(localDate)?.mood ?? null,
      moodNote: moods.get(localDate)?.note ?? null,
      moodLoggedAt: moods.get(localDate)?.loggedAt ?? null,
      weightKg: weight?.weightKg ?? null,
      weightLoggedAt: weight?.loggedAt ?? null,
      work: context.workByDate.get(localDate) ?? null,
      tripDay: context.tripByDate?.get(localDate) ?? null,
      trackers: trackersByDate.get(localDate),
    };
    const manual = manualByDate.get(localDate) ?? [];
    const entries = applyJournalEntryOrder(
      applyJournalEntryEdits(
        mergeJournalEntries(manual, buildAutoEntries(dayCtx)),
        editsByDate.get(localDate),
      ),
      ordersByDate.get(localDate),
    );
    const narrative = buildJournalNarrative(entries);
    days.push({
      localDate,
      entries,
      narrative,
      preview: buildJournalPreview(entries, narrative),
      entryCount: entries.length,
    });
  }

  return { weekStart: context.weekStart, days };
}

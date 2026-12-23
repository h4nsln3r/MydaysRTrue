// Compact, week-by-week brief of the diary so a question can be answered
// from the whole history without sending every raw row.

import {
  addDaysISO,
  formatDayShort,
  formatWeekLabel,
  parseLocalISO,
  weekStartISO,
} from "@/lib/date";
import { LEAVE_KIND_LABEL, type LeavePeriod } from "@/lib/leave";
import {
  MEDIA_KIND_LABEL,
  mediaDisplayTitle,
  mediaRatingLabel,
  type MediaKind,
} from "@/lib/media";
import {
  buildDiaryAskDomainLines,
  diaryAskDomainsHaveMaterial,
  emptyDiaryAskDomains,
  type DiaryAskDomains,
} from "@/lib/diary-ask-domains";
import { MOOD_LABEL, type MoodKey } from "@/lib/mood";
import { WORK_KIND_LABEL, type WorkKind } from "@/lib/work";

export type { DiaryAskDomains };
export { emptyDiaryAskDomains };

export const DIARY_QUESTION_MAX = 400;
export const DIARY_ANSWER_MAX = 4000;
export const SAVED_DIARY_ANSWERS_MAX = 80;

export interface SavedDiaryAnswer {
  id: string;
  question: string;
  answer: string;
  savedLabel: string;
}

export interface DiaryAskNote {
  date: string;
  body: string;
}

export interface DiaryAskMood {
  date: string;
  mood: MoodKey;
  note: string | null;
}

export interface DiaryAskWork {
  date: string;
  kind: WorkKind;
  note: string | null;
}

export interface DiaryAskMoment {
  date: string;
  label: string;
}

export interface DiaryAskMedia {
  date: string | null;
  year: number;
  kind: MediaKind;
  title: string;
  season: number | null;
  rating: number | null;
  note: string | null;
}

export interface DiaryAskRating {
  date: string | null;
  year: number;
  kindLabel: string;
  title: string;
  rating: number;
  /** Film, bok, serie eller bio. */
  media: boolean;
}

export interface DiaryAskBriefInput {
  through: string;
  notes: DiaryAskNote[];
  moods: DiaryAskMood[];
  work: DiaryAskWork[];
  training: DiaryAskMoment[];
  moments: DiaryAskMoment[];
  media: DiaryAskMedia[];
  ratings: DiaryAskRating[];
  domains: DiaryAskDomains;
  leave: LeavePeriod[];
  /** Older rows were cut off by the fetch cap. */
  olderRowsOmitted: boolean;
}

export interface DiaryAskBrief {
  brief: string;
  hasMaterial: boolean;
  /** First and last week that made it into the brief, for the page kicker. */
  spanLabel: string | null;
}

const WEEK_BUDGET = 48_000;
const RECENT_DAYS = 550;

interface WeekBits {
  weekStart: string;
  moods: Map<string, number>;
  jobs: Map<string, number>;
  training: string[];
  fragments: string[];
  leave: string[];
}

export function cleanDiaryQuestion(raw: string): string | null {
  const text = raw.replace(/\s+/g, " ").trim();
  if (text.length < 2 || text.length > DIARY_QUESTION_MAX) return null;
  return text;
}

export function buildDiaryAskBrief(input: DiaryAskBriefInput): DiaryAskBrief {
  const weeks = new Map<string, WeekBits>();
  const bucket = (date: string): WeekBits | null => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > input.through) return null;
    const weekStart = weekStartISO(parseLocalISO(date));
    const existing = weeks.get(weekStart);
    if (existing) return existing;
    const created: WeekBits = {
      weekStart,
      moods: new Map(),
      jobs: new Map(),
      training: [],
      fragments: [],
      leave: [],
    };
    weeks.set(weekStart, created);
    return created;
  };

  const moodCounts = new Map<MoodKey, number>();
  let noteCount = 0;
  let trainingCount = 0;
  let momentCount = 0;
  let mediaCount = 0;
  let ratedMediaCount = 0;

  for (const note of input.notes) {
    const body = clip(note.body, 180);
    const week = body ? bucket(note.date) : null;
    if (!week || !body) continue;
    week.fragments.push(body);
    noteCount += 1;
  }

  for (const mood of input.moods) {
    const week = bucket(mood.date);
    if (!week) continue;
    const label = MOOD_LABEL[mood.mood].toLowerCase();
    week.moods.set(label, (week.moods.get(label) ?? 0) + 1);
    moodCounts.set(mood.mood, (moodCounts.get(mood.mood) ?? 0) + 1);
    const extra = clip(mood.note ?? "", 90);
    if (extra) week.fragments.push(extra);
  }

  for (const row of input.work) {
    const week = bucket(row.date);
    if (!week) continue;
    const label = WORK_KIND_LABEL[row.kind].toLowerCase();
    week.jobs.set(label, (week.jobs.get(label) ?? 0) + 1);
    const extra = clip(row.note ?? "", 80);
    if (extra) week.fragments.push(extra);
  }

  for (const session of input.training) {
    const label = clip(session.label, 60);
    const week = label ? bucket(session.date) : null;
    if (!week || !label) continue;
    week.training.push(label);
    trainingCount += 1;
  }

  for (const moment of input.moments) {
    const label = clip(moment.label, 80);
    const week = label ? bucket(moment.date) : null;
    if (!week || !label) continue;
    week.fragments.push(label);
    momentCount += 1;
  }

  for (const item of input.media) {
    if (item.year < 2016) continue;
    const date = mediaDate(item, input.through);
    if (item.date && item.date > input.through) continue;
    const label = clip(mediaMomentLabel(item), 80);
    mediaCount += 1;
    if (item.rating != null) ratedMediaCount += 1;
    const week = date && label ? bucket(date) : null;
    if (!week || !label) continue;
    week.fragments.push(label);
    const extra = clip(item.note ?? "", 80);
    if (extra) week.fragments.push(extra);
  }

  for (const period of input.leave) {
    if (period.endDate < "2016-01-01" || period.startDate > input.through) continue;
    let cursor = weekStartISO(parseLocalISO(period.startDate));
    const last = weekStartISO(parseLocalISO(period.endDate < input.through ? period.endDate : input.through));
    let first = true;
    while (cursor <= last) {
      const week = bucket(cursor);
      if (week) {
        week.leave.push(first ? leaveBit(period) : `${leaveName(period)} pågår`);
      }
      first = false;
      cursor = addDaysISO(cursor, 7);
    }
  }

  const ordered = [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const ratingLines = buildRatingLines(input.media, input.ratings, input.through);
  const domainLines = buildDiaryAskDomainLines(input.domains, input.through);
  if (
    ordered.length === 0 &&
    ratingLines.length === 0 &&
    !diaryAskDomainsHaveMaterial(input.domains)
  ) {
    return { brief: "Inget loggat i dagboken.", hasMaterial: false, spanLabel: null };
  }

  const recentFrom = addDaysISO(input.through, -RECENT_DAYS);
  const detailed = ordered.map((week) => weekLine(week, true));
  const mixed = ordered.map((week) => weekLine(week, week.weekStart >= recentFrom));
  const chosen = joinLength(detailed) <= WEEK_BUDGET ? detailed : fitBudget(ordered, mixed);

  const facts: string[] = [];
  if (moodCounts.size > 0) {
    const total = [...moodCounts.values()].reduce((sum, count) => sum + count, 0);
    facts.push(
      `Humör loggat ${total} dagar: ${countPhrase(moodCounts, (key) => MOOD_LABEL[key])}`,
    );
  }
  if (noteCount > 0) facts.push(`Anteckningar: ${noteCount}`);
  if (trainingCount > 0) facts.push(`Träningspass: ${trainingCount}`);
  if (momentCount > 0) facts.push(`Live och spelningar: ${momentCount}`);
  if (mediaCount > 0) {
    facts.push(
      ratedMediaCount > 0
        ? `Film, bok och serie: ${mediaCount} titlar, ${ratedMediaCount} med betyg`
        : `Film, bok och serie: ${mediaCount} titlar`,
    );
  }

  const first = ordered[0]?.weekStart;
  const last = ordered[ordered.length - 1]?.weekStart;
  const spanLabel =
    first && last
      ? first === last
        ? formatWeekLabel(first)
        : `${formatDayShort(first)}–${formatDayShort(addDaysISO(last, 6))}`
      : null;

  const lines = [
    spanLabel ? `Omfång: ${spanLabel}` : "Omfång: okänt",
    "Dagboken står per vecka. Övriga loggar står i egna avsnitt.",
    "",
    "Fakta:",
    ...(facts.length > 0 ? facts.map((fact) => `- ${fact}`) : ["- Inga summerade siffror."]),
    "",
    ...(ratingLines.length > 0 ? [...ratingLines, ""] : []),
    ...(domainLines.length > 0 ? [...domainLines, ""] : []),
    "Veckor:",
    ...(chosen.length > 0 ? chosen : ["Inga veckorader."]),
  ];

  if (input.olderRowsOmitted) {
    lines.push("", "Äldre rader kan saknas för att dagboken är längre än det som lästes in.");
  }

  return { brief: lines.join("\n"), hasMaterial: true, spanLabel };
}

function fitBudget(ordered: WeekBits[], mixed: string[]): string[] {
  if (joinLength(mixed) <= WEEK_BUDGET) return mixed;
  const short = ordered.map((week) => weekLine(week, false));
  if (joinLength(short) <= WEEK_BUDGET) return short;

  const kept: string[] = [];
  let used = 0;
  for (let index = short.length - 1; index >= 0; index--) {
    const line = short[index];
    if (used + line.length > WEEK_BUDGET && kept.length > 0) break;
    kept.push(line);
    used += line.length + 1;
  }
  kept.reverse();
  const dropped = short.length - kept.length;
  if (dropped > 0) {
    const from = formatWeekLabel(ordered[0].weekStart);
    kept.unshift(`(${dropped} tidigare veckor utelämnade, från ${from} och framåt)`);
  }
  return kept;
}

function weekLine(week: WeekBits, detailed: boolean): string {
  const bits: string[] = [];
  if (week.moods.size > 0) bits.push(`humör ${countPhrase(week.moods, (key) => key)}`);
  if (week.jobs.size > 0) bits.push(`jobb ${countPhrase(week.jobs, (key) => key)}`);
  if (week.training.length > 0) {
    const unique = [
      ...new Set(week.training.map((label) => label.split("—")[0]?.trim() || label)),
    ];
    bits.push(`träning ${week.training.length} (${unique.slice(0, 3).join(", ")})`);
  }

  const extras = [...week.leave, ...week.fragments].slice(0, detailed ? 4 : 2);
  const body = [bits.join(". "), extras.join(" · ")].filter(Boolean).join(". ");
  return clip(
    `${formatWeekLabel(week.weekStart)} — ${body || "få loggar"}`,
    detailed ? 360 : 200,
  );
}

function mediaDate(item: DiaryAskMedia, through: string): string | null {
  if (item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && item.date <= through) {
    return item.date;
  }
  return null;
}

function mediaMomentLabel(item: DiaryAskMedia): string {
  const kind = MEDIA_KIND_LABEL[item.kind].toLowerCase();
  const title = mediaDisplayTitle(item);
  const rating = mediaRatingLabel(item.rating);
  return rating ? `${kind} ${title} ${rating}` : `${kind} ${title}`;
}

function buildRatingLines(
  media: DiaryAskMedia[],
  ratings: DiaryAskRating[],
  through: string,
): string[] {
  const rows: DiaryAskRating[] = [];
  for (const item of media) {
    if (item.rating == null || item.year < 2016) continue;
    if (item.date && item.date > through) continue;
    rows.push({
      date: mediaDate(item, through),
      year: item.year,
      kindLabel: MEDIA_KIND_LABEL[item.kind].toLowerCase(),
      title: mediaDisplayTitle(item),
      rating: item.rating,
      media: true,
    });
  }
  for (const row of ratings) {
    if ((row.date && row.date > through) || row.year < 2016) continue;
    rows.push(row);
  }
  if (rows.length === 0) return [];

  rows.sort((a, b) => {
    if (a.year !== b.year) return b.year - a.year;
    if (a.rating !== b.rating) return b.rating - a.rating;
    return (b.date ?? "").localeCompare(a.date ?? "");
  });

  const lines = [
    "Betyg 1–10:",
    "Film, bok, serie och bio räknas som media. Live och spelningar har egna betyg.",
  ];

  const years = [...new Set(rows.map((row) => row.year))];
  for (const year of years) {
    const mediaRows = rows.filter((row) => row.year === year && row.media);
    if (mediaRows.length === 0) continue;
    const top = mediaRows[0]?.rating;
    if (top == null) continue;
    const winners = mediaRows
      .filter((row) => row.rating === top)
      .map((row) => `${row.title} (${row.kindLabel})`);
    lines.push(`Högst ${year} bland film, bok, serie och bio: ${top}/10 — ${winners.join(", ")}`);
  }

  lines.push("Alla betyg:");
  for (const row of rows) {
    const when = row.date ? formatDayShort(row.date) : String(row.year);
    lines.push(`- ${when} ${row.kindLabel} ${clip(row.title, 70)} ${row.rating}/10`);
  }
  return lines;
}

function leaveBit(period: LeavePeriod): string {
  const span =
    period.startDate === period.endDate
      ? formatDayShort(period.startDate)
      : `${formatDayShort(period.startDate)}–${formatDayShort(period.endDate)}`;
  const title =
    period.kind !== "travel" && period.title?.trim() ? ` ${clip(period.title, 40)}` : "";
  return `${leaveName(period)}${title} ${span}`;
}

function leaveName(period: LeavePeriod): string {
  if (period.kind === "travel") return period.title?.trim() || "resa";
  return LEAVE_KIND_LABEL[period.kind].toLowerCase();
}

function countPhrase<K extends string>(
  counts: Map<K, number>,
  labelOf: (key: K) => string,
): string {
  return [...counts.entries()]
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => `${labelOf(key).toLowerCase()} ${count}`)
    .join(", ");
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

function joinLength(lines: string[]): number {
  return lines.reduce((sum, line) => sum + line.length + 1, 0);
}

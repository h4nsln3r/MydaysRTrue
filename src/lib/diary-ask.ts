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
import { MOOD_LABEL, type MoodKey } from "@/lib/mood";
import { WORK_KIND_LABEL, type WorkKind } from "@/lib/work";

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

export interface DiaryAskBriefInput {
  through: string;
  notes: DiaryAskNote[];
  moods: DiaryAskMood[];
  work: DiaryAskWork[];
  training: DiaryAskMoment[];
  moments: DiaryAskMoment[];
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
  if (ordered.length === 0) {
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
    "Varje rad är en vecka. Detaljer kan vara förkortade.",
    "",
    "Fakta:",
    ...(facts.length > 0 ? facts.map((fact) => `- ${fact}`) : ["- Inga summerade siffror."]),
    "",
    "Veckor:",
    ...chosen,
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

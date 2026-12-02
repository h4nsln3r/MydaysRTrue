// Compact diary brief for a week, month, or year.
// Pure — the server loads rows and hands them in.

import {
  addDaysISO,
  formatDayLong,
  formatDayShort,
  formatWeekLabel,
  monthEndISO,
  parseLocalISO,
  weekStartISO,
} from "@/lib/date";
import { LEAVE_KIND_LABEL, type LeavePeriod } from "@/lib/leave";
import { MOOD_LABEL, type MoodKey } from "@/lib/mood";
import { WORK_KIND_LABEL, type WorkKind } from "@/lib/work";

export type PeriodStoryScope = "week" | "month" | "year";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface PeriodStoryAddition {
  id: string;
  body: string;
}

export interface PeriodStoryView {
  scope: PeriodStoryScope;
  periodStart: string;
  title: string;
  kicker: string;
  body: string | null;
  writtenLabel: string | null;
  stale: boolean;
  canWrite: boolean;
  /** The period has started, so the user can add something that should be included. */
  canAdd: boolean;
  additions: PeriodStoryAddition[];
  /** Shown when there is nothing to write, or the period has not started. */
  note: string | null;
}

export interface PeriodStoryNote {
  date: string;
  body: string;
}

export interface PeriodStoryMood {
  date: string;
  mood: MoodKey;
  note: string | null;
}

export interface PeriodStoryWork {
  date: string;
  kind: WorkKind;
  note: string | null;
}

export interface PeriodStoryMoment {
  date: string;
  label: string;
}

export interface PeriodStoryInput {
  scope: PeriodStoryScope;
  periodStart: string;
  periodEnd: string;
  /** Last day included. Earlier than periodEnd while the period is still going. */
  through: string;
  notes: PeriodStoryNote[];
  moods: PeriodStoryMood[];
  work: PeriodStoryWork[];
  training: PeriodStoryMoment[];
  moments: PeriodStoryMoment[];
  leave: LeavePeriod[];
  /** Lines the user added because the diary missed them. */
  additions: string[];
}

export function isPeriodStoryScope(value: string): value is PeriodStoryScope {
  return value === "week" || value === "month" || value === "year";
}

export function periodStoryBounds(
  scope: PeriodStoryScope,
  periodStart: string,
): { start: string; end: string } | null {
  if (!ISO_DATE.test(periodStart)) return null;
  if (scope === "week") {
    if (weekStartISO(parseLocalISO(periodStart)) !== periodStart) return null;
    return { start: periodStart, end: addDaysISO(periodStart, 6) };
  }
  if (scope === "month") {
    if (!periodStart.endsWith("-01")) return null;
    return { start: periodStart, end: monthEndISO(periodStart) };
  }
  if (!periodStart.endsWith("-01-01")) return null;
  return { start: periodStart, end: `${periodStart.slice(0, 4)}-12-31` };
}

export function periodStoryTitle(scope: PeriodStoryScope): string {
  if (scope === "week") return "Veckans dagbok";
  if (scope === "month") return "Månadens dagbok";
  return "Årets dagbok";
}

export function periodStoryLabel(scope: PeriodStoryScope, periodStart: string): string {
  if (scope === "week") return formatWeekLabel(periodStart);
  if (scope === "month") {
    const raw = parseLocalISO(periodStart).toLocaleDateString("sv-SE", {
      month: "long",
      year: "numeric",
    });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  return periodStart.slice(0, 4);
}

const SCOPE_WORD: Record<PeriodStoryScope, string> = {
  week: "vecka",
  month: "månad",
  year: "år",
};

interface DayBits {
  date: string;
  mood: string | null;
  notes: string[];
  work: string | null;
  training: string[];
  happened: string[];
}

export function buildPeriodStorySource(input: PeriodStoryInput): {
  source: string;
  hasMaterial: boolean;
} {
  const { periodStart: start, through } = input;
  const inRange = (date: string) => date >= start && date <= through;

  const days = new Map<string, DayBits>();
  const bucket = (date: string): DayBits => {
    const existing = days.get(date);
    if (existing) return existing;
    const created: DayBits = {
      date,
      mood: null,
      notes: [],
      work: null,
      training: [],
      happened: [],
    };
    days.set(date, created);
    return created;
  };

  let noteCount = 0;
  for (const note of input.notes) {
    const body = clip(note.body, input.scope === "year" ? 180 : 360);
    if (!body || !inRange(note.date)) continue;
    bucket(note.date).notes.push(body);
    noteCount += 1;
  }

  const moodCounts = new Map<MoodKey, number>();
  for (const mood of input.moods) {
    if (!inRange(mood.date)) continue;
    const label = MOOD_LABEL[mood.mood].toLowerCase();
    const extra = mood.note ? ` (${clip(mood.note, 140)})` : "";
    bucket(mood.date).mood = `${label}${extra}`;
    moodCounts.set(mood.mood, (moodCounts.get(mood.mood) ?? 0) + 1);
  }

  const workCounts = new Map<WorkKind, number>();
  for (const row of input.work) {
    if (!inRange(row.date)) continue;
    const note = row.note ? `, ${clip(row.note, 100)}` : "";
    bucket(row.date).work = `${WORK_KIND_LABEL[row.kind].toLowerCase()}${note}`;
    workCounts.set(row.kind, (workCounts.get(row.kind) ?? 0) + 1);
  }

  let trainingCount = 0;
  for (const session of input.training) {
    const label = clip(session.label, 80);
    if (!label || !inRange(session.date)) continue;
    bucket(session.date).training.push(label);
    trainingCount += 1;
  }

  let momentCount = 0;
  for (const moment of input.moments) {
    const label = clip(moment.label, 80);
    if (!label || !inRange(moment.date)) continue;
    bucket(moment.date).happened.push(label);
    momentCount += 1;
  }

  const leave = input.leave
    .filter((period) => period.startDate <= through && period.endDate >= start)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  const ordered = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  const additions = input.additions
    .map((line) => clip(line, 200))
    .filter(Boolean)
    .slice(0, 30);
  const hasMaterial = ordered.length > 0 || leave.length > 0 || additions.length > 0;

  const facts: string[] = [];
  if (moodCounts.size > 0) {
    const total = [...moodCounts.values()].reduce((sum, n) => sum + n, 0);
    facts.push(`Humör loggat ${total} dagar: ${countPhrase(moodCounts, (key) => MOOD_LABEL[key])}`);
  }
  if (workCounts.size > 0) {
    facts.push(`Jobb: ${countPhrase(workCounts, (key) => WORK_KIND_LABEL[key])}`);
  }
  if (trainingCount > 0) facts.push(`Träningspass: ${trainingCount}`);
  if (noteCount > 0) facts.push(`Anteckningar: ${noteCount}`);
  if (momentCount > 0) facts.push(`Live och spelningar: ${momentCount}`);

  const diary =
    input.scope === "year"
      ? yearLines(start, through, ordered, leave)
      : ordered.map(dayLine);

  const lines = [
    `Period: ${periodStoryLabel(input.scope, start)}`,
    `Omfång: ${SCOPE_WORD[input.scope]}`,
    "",
    "Fakta:",
    ...(facts.length > 0 ? facts.map((fact) => `- ${fact}`) : ["- Inget loggat i siffror."]),
    "",
    input.scope === "year" ? "Veckor:" : "Dagar:",
    ...(diary.length > 0 ? limitLines(diary, 16_000) : ["- Inga dagar med dagbok, humör eller händelser."]),
  ];

  if (leave.length > 0) {
    lines.push("", "Ledighet och resor:", ...leave.map((period) => `- ${leaveLine(period)}`));
  }

  if (additions.length > 0) {
    lines.push(
      "",
      "Tillagt av dig (ska med i texten):",
      ...additions.map((line) => `- ${line}`),
    );
  }

  return { source: lines.join("\n"), hasMaterial };
}

function dayLine(day: DayBits): string {
  const bits: string[] = [];
  if (day.mood) bits.push(`humör: ${day.mood}`);
  if (day.notes.length > 0) bits.push(`anteckning: ${day.notes.join(" · ")}`);
  if (day.work) bits.push(`jobb: ${day.work}`);
  if (day.training.length > 0) bits.push(`träning: ${day.training.join(", ")}`);
  if (day.happened.length > 0) bits.push(`hände: ${day.happened.join(", ")}`);
  return `${formatDayLong(day.date)} — ${bits.join(". ")}`;
}

function yearLines(
  start: string,
  through: string,
  days: DayBits[],
  leave: LeavePeriod[],
): string[] {
  const lines: string[] = [];
  let cursor = weekStartISO(parseLocalISO(start));
  const last = weekStartISO(parseLocalISO(through));
  while (cursor <= last) {
    const weekEnd = addDaysISO(cursor, 6);
    const inWeek = days.filter((day) => day.date >= cursor && day.date <= weekEnd);
    const weekLeave = leave.filter(
      (period) => period.startDate <= weekEnd && period.endDate >= cursor,
    );
    const line = yearWeekLine(cursor, inWeek, weekLeave);
    if (line) lines.push(line);
    cursor = addDaysISO(cursor, 7);
  }
  return lines;
}

function yearWeekLine(
  weekStart: string,
  days: DayBits[],
  leave: LeavePeriod[],
): string | null {
  if (days.length === 0 && leave.length === 0) return null;

  const moods = new Map<string, number>();
  const jobs = new Map<string, number>();
  const training: string[] = [];
  const fragments: string[] = [];

  for (const day of days) {
    if (day.mood) {
      const key = day.mood.replace(/\s*\(.*$/, "");
      moods.set(key, (moods.get(key) ?? 0) + 1);
      const note = day.mood.match(/\((.+)\)$/)?.[1];
      if (note) fragments.push(note);
    }
    if (day.work) {
      const key = day.work.split(",")[0]?.trim() || day.work;
      jobs.set(key, (jobs.get(key) ?? 0) + 1);
    }
    training.push(...day.training);
    fragments.push(...day.notes, ...day.happened);
  }
  for (const period of leave) fragments.push(leaveLine(period));

  const bits: string[] = [];
  if (moods.size > 0) bits.push(`humör ${countPhrase(moods, (key) => key)}`);
  if (jobs.size > 0) bits.push(`jobb ${countPhrase(jobs, (key) => key)}`);
  if (training.length > 0) {
    const unique = [...new Set(training.map((label) => label.split("—")[0]?.trim() || label))];
    bits.push(`träning ${training.length} (${unique.slice(0, 4).join(", ")})`);
  }

  const picked = fragments
    .map((fragment) => clip(fragment, 160))
    .filter(Boolean)
    .slice(0, 6);
  const head = `${formatWeekLabel(weekStart)} — ${bits.join(". ") || "få loggar"}`;
  const detail = picked.length > 0 ? `. ${picked.join(" · ")}` : "";
  return clip(`${head}${detail}`, 720);
}

function leaveLine(period: LeavePeriod): string {
  const span =
    period.startDate === period.endDate
      ? formatDayShort(period.startDate)
      : `${formatDayShort(period.startDate)}–${formatDayShort(period.endDate)}`;
  const name =
    period.kind === "travel"
      ? period.title?.trim() || "Resa"
      : LEAVE_KIND_LABEL[period.kind];
  const title =
    period.kind !== "travel" && period.title?.trim() ? `, ${period.title.trim()}` : "";
  const note = period.note?.trim() ? ` — ${clip(period.note, 140)}` : "";
  return `${span}: ${name}${title}${note}`;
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

function limitLines(lines: string[], maxChars: number): string[] {
  const kept: string[] = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (used + line.length > maxChars && kept.length > 0) break;
    kept.push(line);
    used += line.length + 1;
  }
  kept.reverse();
  if (kept.length < lines.length) {
    kept.unshift(`(${lines.length - kept.length} tidigare rader utelämnade)`);
  }
  return kept;
}

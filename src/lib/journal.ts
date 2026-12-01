// Client-safe journal types and helpers.

import { formatTime, localHourFromISO } from "@/lib/date";
import type { WorkKind } from "@/lib/work";

export type JournalEntrySource =
  | "manual"
  | "gym"
  | "cardio"
  | "sport"
  | "bathing"
  | "mood"
  | "task"
  | "task_checklist"
  | "weight"
  | "work_start"
  | "work_end"
  | "meal"
  | "snack"
  | "intake"
  | "water"
  | "habit"
  | "activity"
  | "media"
  | "mobile_game"
  | "live_event"
  | "trip";

export const JOURNAL_SOURCE_LABEL: Record<JournalEntrySource, string> = {
  manual: "Anteckning",
  gym: "Gym",
  cardio: "Cardio",
  sport: "Sport",
  bathing: "Bad & bastu",
  mood: "Dagskänsla",
  task: "Uppgift",
  task_checklist: "Deluppgift",
  weight: "Vikt",
  work_start: "Jobb start",
  work_end: "Jobb slut",
  meal: "Måltid",
  snack: "Mellanmål",
  intake: "Intake",
  water: "Vatten",
  habit: "Vana",
  activity: "Aktivitet",
  media: "Media",
  mobile_game: "Mobilspel",
  live_event: "Live",
  trip: "Resa",
};

export interface ManualJournalEntry {
  id: string;
  localDate: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface JournalDisplayEntry {
  id: string;
  source: JournalEntrySource;
  icon: string;
  title: string;
  body: string;
  at: string;
  /** Manual note — can be deleted from the journal list. */
  editable: boolean;
  /** Meal, snack, fruit, or shake — the edit form can change these numbers. */
  tracksMacros?: boolean;
  calories?: number | null;
  proteinG?: number | null;
  /** Body was customized in the journal — use as-is in the narrative. */
  customBody?: boolean;
  workKind?: WorkKind | null;
}

export interface DailyJournal {
  localDate: string;
  entries: JournalDisplayEntry[];
  narrative: string;
}

export interface WeekJournalDay {
  localDate: string;
  entries: JournalDisplayEntry[];
  narrative: string;
  /** Short preview for week grid. */
  preview: string | null;
  entryCount: number;
}

export interface WeekJournalSummary {
  weekStart: string;
  days: WeekJournalDay[];
}

function lowercaseFirst(text: string): string {
  if (!text) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function ensureSentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  if (/[.!?…]$/.test(trimmed)) return trimmed;
  return `${trimmed}.`;
}

function timeOfDayIntro(at: string): string {
  const h = localHourFromISO(at);
  if (h < 10) return "På morgonen";
  if (h < 14) return "På förmiddagen";
  if (h < 18) return "På eftermiddagen";
  return "På kvällen";
}

function noteAlreadyNamesTitle(note: string, title: string): boolean {
  if (!title) return true;
  const noteLower = note.toLowerCase();
  const titleLower = title.toLowerCase();
  return noteLower.startsWith(titleLower) || noteLower.includes(titleLower);
}

function phraseGym(entry: JournalDisplayEntry): string {
  const intro = timeOfDayIntro(entry.at);
  const note = entry.body.trim();
  const title = entry.title.trim();
  if (note && !note.startsWith("Uppvärmning:")) {
    if (noteAlreadyNamesTitle(note, title)) {
      return ensureSentence(`${intro} tränade jag ${lowercaseFirst(note)}`);
    }
    return ensureSentence(
      `${intro} tränade jag ${lowercaseFirst(title)} — ${lowercaseFirst(note)}`,
    );
  }
  return ensureSentence(`${intro} tränade jag ${lowercaseFirst(title)}`);
}

function phraseWorkStart(entry: JournalDisplayEntry): string {
  const note = entry.body.trim();
  const time = formatTime(entry.at);
  const kind = entry.workKind;

  if (kind === "off") {
    if (note) {
      return ensureSentence(`Kl. ${time} var jag ledig — ${lowercaseFirst(note)}`);
    }
    return ensureSentence(`Kl. ${time} var jag ledig`);
  }
  if (kind === "sick") {
    if (note) {
      return ensureSentence(`Kl. ${time} var jag sjuk — ${lowercaseFirst(note)}`);
    }
    return ensureSentence(`Kl. ${time} var jag sjuk`);
  }
  if (kind === "home") {
    if (note) {
      return ensureSentence(`Kl. ${time} började jobbet hemma — ${lowercaseFirst(note)}`);
    }
    return ensureSentence(`Kl. ${time} började jobbet hemma`);
  }
  if (kind === "office") {
    if (note) {
      return ensureSentence(
        `Kl. ${time} började jobbet på kontoret — ${lowercaseFirst(note)}`,
      );
    }
    return ensureSentence(`Kl. ${time} började jobbet på kontoret`);
  }
  if (note) {
    return ensureSentence(`Kl. ${time} började jobbet — ${lowercaseFirst(note)}`);
  }
  return ensureSentence(`Kl. ${time} började jobbet`);
}

function phraseWorkEnd(entry: JournalDisplayEntry): string {
  const note = entry.body.trim();
  if (note) {
    return ensureSentence(`Kl. ${formatTime(entry.at)} slutade jobbet — ${lowercaseFirst(note)}`);
  }
  return ensureSentence(`Kl. ${formatTime(entry.at)} slutade jobbet`);
}

function workPlacePhrase(kind: WorkKind | null | undefined, startNote: string): string | null {
  if (kind === "home") return "hemma";
  if (kind === "office") return "på kontoret";
  if (startNote) return lowercaseFirst(startNote);
  return null;
}

function mergeWorkPhrases(start: JournalDisplayEntry, end: JournalDisplayEntry): string {
  const startNote = start.body.trim();
  const endNote = end.body.trim();
  const place = workPlacePhrase(start.workKind, startNote);

  if (place && endNote) {
    const detail = lowercaseFirst(endNote);
    if (detail.startsWith("det ") || detail.startsWith("det var ")) {
      return ensureSentence(`Jobbade ${place}, ${detail}`);
    }
    return ensureSentence(`Jobbade ${place}. ${endNote.charAt(0).toUpperCase() + endNote.slice(1)}`);
  }
  if (place) return ensureSentence(`Jobbade ${place}`);
  if (startNote) return ensureSentence(`Jobbade ${lowercaseFirst(startNote)}`);
  if (endNote) return phraseWorkEnd(end);
  return ensureSentence("Jobbade");
}

function phraseEntry(entry: JournalDisplayEntry): string {
  if (entry.customBody) {
    return ensureSentence(entry.body);
  }

  switch (entry.source) {
    case "gym":
      return phraseGym(entry);
    case "work_start":
      return phraseWorkStart(entry);
    case "work_end":
      return phraseWorkEnd(entry);
    case "manual":
      return ensureSentence(entry.body);
    case "cardio": {
      const note = entry.body.trim();
      const intro = timeOfDayIntro(entry.at);
      const title = entry.title.trim();
      if (note && note !== "Pass klart.") {
        if (noteAlreadyNamesTitle(note, title)) {
          return ensureSentence(`${intro} ${lowercaseFirst(note)}`);
        }
        return ensureSentence(
          `${intro} ${lowercaseFirst(title)} — ${lowercaseFirst(note)}`,
        );
      }
      return ensureSentence(`${intro} cardio — ${lowercaseFirst(title)}`);
    }
    case "sport": {
      const note = entry.body.trim();
      const intro = timeOfDayIntro(entry.at);
      if (note && note !== "Pass klart.") {
        return ensureSentence(`${intro} ${lowercaseFirst(note)}`);
      }
      return ensureSentence(`${intro} sport — ${lowercaseFirst(entry.title)}`);
    }
    case "task": {
      const note = entry.body.trim();
      if (note && note !== "Klar.") {
        const title = entry.title.trim();
        if (noteAlreadyNamesTitle(note, title)) {
          return ensureSentence(note);
        }
        return ensureSentence(`${title} — ${note}`);
      }
      return ensureSentence(`${entry.title} — klart`);
    }
    case "task_checklist": {
      const note = entry.body.trim();
      const title = entry.title.trim();
      const itemText = title.includes(": ")
        ? title.slice(title.indexOf(": ") + 2)
        : title;
      if (note && note !== itemText) {
        return ensureSentence(`${title} — ${lowercaseFirst(note)}`);
      }
      return ensureSentence(title);
    }
    case "mood":
      return ensureSentence(`Kände mig ${lowercaseFirst(entry.body)}`);
    case "bathing": {
      const note = entry.body.trim();
      if (note && note !== "Klart.") {
        return ensureSentence(`${entry.title}: ${lowercaseFirst(note)}`);
      }
      return ensureSentence(entry.title);
    }
    case "weight":
      return ensureSentence(`Vägde ${entry.body}`);
    case "meal": {
      const note = entry.body.trim();
      const title = entry.title.toLowerCase();
      if (title === "frukost") {
        return ensureSentence(`Till frukost åt jag ${lowercaseFirst(note)}`);
      }
      if (title === "lunch") {
        return ensureSentence(`Till lunch åt jag ${lowercaseFirst(note)}`);
      }
      if (title === "middag") {
        return ensureSentence(`Till middag åt jag ${lowercaseFirst(note)}`);
      }
      return ensureSentence(`${entry.title}: ${note}`);
    }
    case "snack":
      return ensureSentence(`Mellanmål: ${lowercaseFirst(entry.body)}`);
    case "intake": {
      const note = entry.body.trim();
      if (entry.title === "Frukt") {
        return ensureSentence(`Åt ${lowercaseFirst(note)}`);
      }
      const label = entry.title.toLowerCase();
      // Default body is the title itself when no flavour/note was logged.
      if (note && note.toLowerCase() !== label) {
        return ensureSentence(`Tog ${label}: ${lowercaseFirst(note)}`);
      }
      return ensureSentence(`Tog ${label}`);
    }
    case "water":
      return ensureSentence(entry.body);
    case "habit": {
      const note = entry.body.trim();
      if (note) return ensureSentence(note);
      return ensureSentence(entry.title);
    }
    case "activity":
      return ensureSentence(entry.body);
    case "media":
      return ensureSentence(entry.body);
    case "mobile_game":
      return ensureSentence(`Spelade ${lowercaseFirst(entry.body)}`);
    case "live_event": {
      const note = entry.body.trim();
      return note
        ? ensureSentence(note)
        : ensureSentence(`Var på ${lowercaseFirst(entry.title)}`);
    }
    case "trip": {
      const note = entry.body.trim();
      return note
        ? ensureSentence(`${entry.title}: ${lowercaseFirst(note)}`)
        : ensureSentence(entry.title);
    }
    default:
      return ensureSentence(entry.body || entry.title);
  }
}

export function snackJournalEntryId(slot: 1 | 2): string {
  return `snack-${slot}`;
}

/** Stable snack ids (`snack-1`) plus legacy ids (`snack-1-{loggedAt}`). */
export function snackSlotFromJournalEntryId(entryId: string): 1 | 2 | null {
  if (entryId === "snack-1" || entryId.startsWith("snack-1-")) return 1;
  if (entryId === "snack-2" || entryId.startsWith("snack-2-")) return 2;
  return null;
}

const UUID_RE =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const INTAKE_JOURNAL_ID_RE = new RegExp(`^intake-(${UUID_RE})$`, "i");
const MEAL_JOURNAL_ID_RE = new RegExp(`^meal-(${UUID_RE})$`, "i");

export function intakeIdFromJournalEntryId(entryId: string): string | null {
  return INTAKE_JOURNAL_ID_RE.exec(entryId)?.[1] ?? null;
}

export function mealIdFromJournalEntryId(entryId: string): string | null {
  return MEAL_JOURNAL_ID_RE.exec(entryId)?.[1] ?? null;
}

function mapValueForJournalEntry<T>(
  entry: JournalDisplayEntry,
  values: Map<string, T>,
): T | undefined {
  const direct = values.get(entry.id);
  if (direct != null) return direct;
  if (entry.source !== "snack") return undefined;
  const slot = snackSlotFromJournalEntryId(entry.id);
  if (!slot) return undefined;
  for (const [id, value] of values) {
    if (snackSlotFromJournalEntryId(id) === slot) return value;
  }
  return undefined;
}

/** Apply saved body overrides for auto (and optionally manual) entries. */
export function applyJournalEntryEdits(
  entries: JournalDisplayEntry[],
  edits?: Map<string, string> | null,
): JournalDisplayEntry[] {
  if (!edits || edits.size === 0) return entries;
  return entries.map((entry) => {
    const body = mapValueForJournalEntry(entry, edits);
    return body != null ? { ...entry, body, customBody: true } : entry;
  });
}

/** Day-feeling is a summary — keep it last unless the user has reordered it. */
function compareJournalEntries(a: JournalDisplayEntry, b: JournalDisplayEntry): number {
  const aMood = a.source === "mood";
  const bMood = b.source === "mood";
  if (aMood !== bMood) return aMood ? 1 : -1;
  return new Date(a.at).getTime() - new Date(b.at).getTime();
}

/** Apply a saved custom order; unknown ids keep relative time order at the end. */
export function applyJournalEntryOrder(
  entries: JournalDisplayEntry[],
  savedOrder?: Map<string, number> | null,
): JournalDisplayEntry[] {
  const byTime = [...entries].sort(compareJournalEntries);
  if (!savedOrder || savedOrder.size === 0) return byTime;

  const maxSaved = Math.max(...savedOrder.values());
  let fallback = maxSaved + 1;
  const ranked = byTime.map((entry) => {
    const saved = mapValueForJournalEntry(entry, savedOrder);
    const order = saved ?? fallback++;
    return { entry, order, at: new Date(entry.at).getTime() };
  });
  ranked.sort((a, b) => a.order - b.order || a.at - b.at);
  return ranked.map((r) => r.entry);
}

/** Food/note text from a tracker journal body (`description · extra`). */
export function journalTrackedItemDescription(body: string): string {
  const trimmed = body.trim();
  const first = trimmed.split(" · ")[0]?.trim();
  return first || trimmed;
}

/** Build narrative from entries in the given order (caller decides sort). */
export function buildJournalNarrative(entries: JournalDisplayEntry[]): string {
  if (entries.length === 0) return "";

  const sentences: string[] = [];
  let i = 0;
  while (i < entries.length) {
    const current = entries[i];
    const next = entries[i + 1];

    if (
      current.source === "work_start" &&
      next?.source === "work_end" &&
      !current.customBody &&
      !next.customBody
    ) {
      sentences.push(mergeWorkPhrases(current, next));
      i += 2;
      continue;
    }

    sentences.push(phraseEntry(current));
    i += 1;
  }

  let text = sentences.join(" ");
  text = text.replace(/\.\s+Sen var det jobb/g, ", sen var det jobb");
  return text;
}

export function truncateJournalPreview(text: string, maxLen = 80): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1)}…`;
}

export function buildJournalPreview(
  entries: JournalDisplayEntry[],
  narrative?: string,
): string | null {
  const flow = narrative ?? buildJournalNarrative(entries);
  if (flow) return truncateJournalPreview(flow, 120);
  if (entries.length === 0) return null;
  return truncateJournalPreview(entries[0].body || entries[0].title, 80);
}

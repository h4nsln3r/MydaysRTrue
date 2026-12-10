// Client-safe gym types and helpers.
// Server-only queries live in `./gym.server`.

import type { Weekday } from "@/lib/tasks";

export type GymWarmup =
  | "skidor"
  | "rodd"
  | "cykel"
  | "crosstrainer"
  | "magmaskin"
  | "annat";

export const GYM_WARMUPS: GymWarmup[] = [
  "skidor",
  "rodd",
  "cykel",
  "crosstrainer",
  "magmaskin",
  "annat",
];

export const GYM_WARMUP_OTHER_MAX = 80;

export const GYM_WARMUP_LABEL: Record<GymWarmup, string> = {
  skidor: "Skidor",
  rodd: "Rodd",
  cykel: "Cykel",
  crosstrainer: "Crosstrainer",
  magmaskin: "Magmaskin",
  annat: "Annat",
};

export const GYM_WARMUP_ICON: Record<GymWarmup, string> = {
  skidor: "⛷️",
  rodd: "🚣",
  cykel: "🚴",
  crosstrainer: "🏃",
  magmaskin: "🎯",
  annat: "✏️",
};

export interface GymSessionTemplate {
  id: string;
  key: string;
  label: string;
  description: string | null;
  icon: string;
  accent: string;
  sortOrder: number;
  /** Default ISO weekday when a new week is opened (1 = Mon … 7 = Sun). */
  defaultWeekday: Weekday;
}

export interface GymPlacement {
  id: string;
  templateId: string;
  weekStart: string;
  /** null = in the week backlog until placed on a day. */
  weekday: Weekday | null;
  /** Order on the weekday in the unified week plan. */
  daySortOrder: number;
  warmup: GymWarmup | null;
  /** Free text when warmup is "annat". */
  warmupOther: string | null;
  doneAt: string | null;
  note: string | null;
}

/** A gym pass in the context of a specific week. */
export interface GymSessionForWeek extends GymSessionTemplate {
  placement: GymPlacement;
}

export function isGymWarmup(value: string): value is GymWarmup {
  return (GYM_WARMUPS as readonly string[]).includes(value);
}

export function gymWarmupOtherValue(
  warmup: GymWarmup | null,
  other: string | null | undefined,
): string | null {
  if (warmup !== "annat") return null;
  const trimmed = other?.trim() ?? "";
  return trimmed || null;
}

export function gymWarmupOtherError(
  warmup: GymWarmup | null,
  other: string | null | undefined,
): string | null {
  if (warmup !== "annat") return null;
  const trimmed = other?.trim() ?? "";
  if (!trimmed) return "Skriv vad du gjorde istället.";
  if (trimmed.length > GYM_WARMUP_OTHER_MAX) {
    return "Håll texten under 80 tecken.";
  }
  return null;
}

export function gymWarmupSummary(
  warmup: GymWarmup | null,
  other: string | null | undefined,
): { icon: string; label: string } | null {
  if (!warmup) return null;
  if (warmup === "annat") {
    return {
      icon: GYM_WARMUP_ICON.annat,
      label: other?.trim() || GYM_WARMUP_LABEL.annat,
    };
  }
  return { icon: GYM_WARMUP_ICON[warmup], label: GYM_WARMUP_LABEL[warmup] };
}

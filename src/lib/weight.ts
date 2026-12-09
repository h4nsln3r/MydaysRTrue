import { localHourFromISO } from "@/lib/date";
import type { Weekday } from "@/lib/tasks";

export type WeightTimeOfDay = "morning" | "day" | "evening";

export const WEIGHT_TIMES_OF_DAY: WeightTimeOfDay[] = [
  "morning",
  "day",
  "evening",
];

export const WEIGHT_TIME_LABEL: Record<WeightTimeOfDay, string> = {
  morning: "Morgon",
  day: "Dag",
  evening: "Kväll",
};

export const WEIGHT_ITEM_ID = "weight-check";

export interface WeightLog {
  localDate: string;
  timeOfDay: WeightTimeOfDay;
  weightKg: number;
  loggedAt: string;
}

export interface WeightWeekPlan {
  weekStart: string;
  enabled: boolean;
  weekday: Weekday | null;
  daySortOrder: number;
  /** User default from profile — used when seeding new weeks. */
  defaultWeekday: Weekday | null;
  /** Log for the scheduled day this week, if placed and logged. */
  log: WeightLog | null;
}

export interface WeightDayContext {
  localDate: string;
  weekStart: string;
  weekday: Weekday;
  /** Enabled and placed on this calendar day for the current week. */
  scheduled: boolean;
  /** Order on this weekday in the week plan (when scheduled). */
  daySortOrder: number;
  log: WeightLog | null;
}

export function isWeightTimeOfDay(value: string): value is WeightTimeOfDay {
  return WEIGHT_TIMES_OF_DAY.includes(value as WeightTimeOfDay);
}

/** Morgon före 11, dag 11–16, kväll från 17. Timmen är svensk tid (0–23). */
export function weightTimeOfDayFromHour(hour: number): WeightTimeOfDay {
  if (hour < 11) return "morning";
  if (hour < 17) return "day";
  return "evening";
}

/** Vilken del av dagen svensk tid faller i just nu. */
export function weightTimeOfDayNow(now: Date = new Date()): WeightTimeOfDay {
  const hour = localHourFromISO(now.toISOString());
  return weightTimeOfDayFromHour(hour === 24 ? 0 : hour);
}

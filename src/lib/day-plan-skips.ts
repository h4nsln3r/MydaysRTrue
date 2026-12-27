import type { HabitKind } from "@/lib/habits";

const MEAL_KEYS = new Set(["breakfast", "lunch", "dinner"]);
const SNACK_KEYS = new Set(["1", "2"]);
const INTAKE_KEYS = new Set(["fruit", "creatine", "vitamin", "shake"]);
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Daily plan rows that can be struck through for one day. */
export function isSkippableDayPlanKey(itemKey: string): boolean {
  const sep = itemKey.indexOf(":");
  if (sep <= 0) return false;
  const kind = itemKey.slice(0, sep);
  const id = itemKey.slice(sep + 1);
  switch (kind) {
    case "meal":
      return MEAL_KEYS.has(id);
    case "snack":
      return SNACK_KEYS.has(id);
    case "intake":
      return INTAKE_KEYS.has(id);
    case "habit":
      return UUID_RE.test(id);
    case "steps":
      return id === "steps";
    case "activity_hours":
      return id === "activity_hours";
    case "media":
      return id === "media";
    case "work_start":
      return id === "start";
    case "work_end":
      return id === "end";
    default:
      return false;
  }
}

export function skipKeysByDate(
  rows: Array<{ local_date: string; item_key: string }>,
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const row of rows) {
    const date = row.local_date.slice(0, 10);
    const set = map.get(date) ?? new Set<string>();
    set.add(row.item_key);
    map.set(date, set);
  }
  return map;
}

/** Whole-habit skip keys used by steps, activity and media. */
export function habitSkipItemKey(habit: {
  kind: HabitKind | string;
}): string | null {
  if (habit.kind === "steps") return "steps:steps";
  if (habit.kind === "activity_hours") return "activity_hours:activity_hours";
  if (habit.kind === "media") return "media:media";
  return null;
}

export function isHabitSkipped(
  habit: { kind: HabitKind | string },
  skipKeys: ReadonlySet<string>,
): boolean {
  const key = habitSkipItemKey(habit);
  return key != null && skipKeys.has(key);
}

/**
 * Part keys struck through for a habit.
 * Meal rows also carry snack slots, because week/month boards list snacks under meals.
 */
export function skippedPartKeysForHabit(
  habit: { kind: HabitKind | string; key?: string },
  skipKeys: ReadonlySet<string>,
): string[] {
  if (habit.kind === "meal") {
    const meals = ["breakfast", "lunch", "dinner"].filter((key) =>
      skipKeys.has(`meal:${key}`),
    );
    const snacks = ["1", "2"].filter((key) => skipKeys.has(`snack:${key}`));
    return [...meals, ...snacks];
  }
  if (habit.kind === "snack") {
    return ["1", "2"].filter((key) => skipKeys.has(`snack:${key}`));
  }
  if (habit.kind === "intake") {
    return ["fruit", "creatine", "vitamin", "shake"].filter((key) =>
      skipKeys.has(`intake:${key}`),
    );
  }
  return [];
}

export function mealSkipPartKeys(skipKeys: ReadonlySet<string>): string[] {
  return ["breakfast", "lunch", "dinner"].filter((key) =>
    skipKeys.has(`meal:${key}`),
  );
}

export function snackSkipPartKeys(skipKeys: ReadonlySet<string>): string[] {
  return ["1", "2"].filter((key) => skipKeys.has(`snack:${key}`));
}

export function intakeSkipPartKeys(skipKeys: ReadonlySet<string>): string[] {
  return ["fruit", "creatine", "vitamin", "shake"].filter((key) =>
    skipKeys.has(`intake:${key}`),
  );
}

export function mergePartKeys(
  hidden: readonly string[],
  skipped: readonly string[],
): string[] {
  if (skipped.length === 0) return [...hidden];
  return [...new Set([...hidden, ...skipped])];
}

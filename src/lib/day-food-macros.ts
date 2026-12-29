import {
  MEAL_ORDER,
  SNACK_LABEL,
  SNACK_SLOTS,
  type DailySnacks,
  type MealEntry,
  type MealKey,
  type SnackSlot,
} from "@/lib/habits";
import { intakeTracksMacros, type IntakeEntry, type IntakeKind } from "@/lib/intake";
import {
  MEAL_WATER_LABEL,
  foodDrinkSummary,
  foodMacroInput,
  foodMacroLabel,
} from "@/lib/meal-log";
import type { SavedFoodKind } from "@/lib/saved-foods";

export type DayFoodSource = "meal" | "snack" | "intake";

export interface DayFoodItem {
  id: string;
  source: DayFoodSource;
  meal?: MealKey;
  slot?: SnackSlot;
  kind?: IntakeKind;
  label: string;
  description: string;
  foodKind: SavedFoodKind;
  calories: number | null;
  proteinG: number | null;
}

export interface DayFoodEstimateRow {
  id: string;
  calories: number | null;
  proteinG: number | null;
  note: string;
}

const INTAKE_FOOD_LABEL: Partial<Record<IntakeKind, string>> = {
  fruit: "Frukt",
  shake: "Shake",
};

export function dayFoodItemId(
  source: DayFoodSource,
  key: string,
): string {
  return `${source}:${key}`;
}

export function parseDayFoodItemId(
  id: string,
):
  | { source: "meal"; meal: MealKey }
  | { source: "snack"; slot: SnackSlot }
  | { source: "intake"; kind: "fruit" | "shake" }
  | null {
  const [source, key] = id.split(":");
  if (source === "meal" && (key === "breakfast" || key === "lunch" || key === "dinner")) {
    return { source, meal: key };
  }
  if (source === "snack" && (key === "1" || key === "2")) {
    return { source, slot: Number(key) as SnackSlot };
  }
  if (source === "intake" && (key === "fruit" || key === "shake")) {
    return { source, kind: key };
  }
  return null;
}

function itemDescription(description: string, fallback: string): string {
  const text = description.trim();
  return text || fallback;
}

function withDrink(
  description: string,
  waterMl: number,
  drinkNote: string | null,
): string {
  const drink = foodDrinkSummary(waterMl, drinkNote);
  return drink ? `${description} · ${drink}` : description;
}

/** Logged meals, snacks, fruit and shakes for one day, in eating order. */
export function collectDayFoodItems(
  meals: Record<MealKey, MealEntry | null> | null | undefined,
  snacks: DailySnacks | null | undefined,
  intake: Partial<Record<IntakeKind, IntakeEntry | null>> | null | undefined,
): DayFoodItem[] {
  const items: DayFoodItem[] = [];

  for (const meal of MEAL_ORDER) {
    const entry = meals?.[meal];
    if (!entry) continue;
    items.push({
      id: dayFoodItemId("meal", meal),
      source: "meal",
      meal,
      label: MEAL_WATER_LABEL[meal],
      description: withDrink(
        itemDescription(entry.description, MEAL_WATER_LABEL[meal]),
        entry.waterMl,
        entry.drinkNote,
      ),
      foodKind: "food",
      calories: entry.calories,
      proteinG: entry.proteinG,
    });
  }

  for (const slot of SNACK_SLOTS) {
    const entry = snacks?.[slot];
    if (!entry) continue;
    items.push({
      id: dayFoodItemId("snack", String(slot)),
      source: "snack",
      slot,
      label: SNACK_LABEL[slot],
      description: withDrink(
        itemDescription(entry.description, SNACK_LABEL[slot]),
        entry.waterMl,
        entry.drinkNote,
      ),
      foodKind: "food",
      calories: entry.calories,
      proteinG: entry.proteinG,
    });
  }

  for (const kind of ["fruit", "shake"] as const) {
    const entry = intake?.[kind];
    if (!entry || !intakeTracksMacros(kind)) continue;
    const label = INTAKE_FOOD_LABEL[kind] ?? kind;
    items.push({
      id: dayFoodItemId("intake", kind),
      source: "intake",
      kind,
      label,
      description: itemDescription(entry.description, label),
      foodKind: kind === "shake" ? "shake" : "food",
      calories: entry.calories,
      proteinG: entry.proteinG,
    });
  }

  return items;
}

export function dayFoodDraftTotals(
  rows: Array<{ calories: string; protein: string }>,
): { calories: number | null; proteinG: number | null; label: string | null } {
  let calories = 0;
  let protein = 0;
  let hasCalories = false;
  let hasProtein = false;

  for (const row of rows) {
    const calorieText = row.calories.trim();
    const proteinText = row.protein.trim();
    if (calorieText !== "") {
      const value = Number(calorieText.replace(",", "."));
      if (Number.isFinite(value) && value >= 0) {
        calories += Math.round(value);
        hasCalories = true;
      }
    }
    if (proteinText !== "") {
      const value = Number(proteinText.replace(",", "."));
      if (Number.isFinite(value) && value >= 0) {
        protein += Math.round(value);
        hasProtein = true;
      }
    }
  }

  const calorieValue = hasCalories ? calories : null;
  const proteinValue = hasProtein ? protein : null;
  return {
    calories: calorieValue,
    proteinG: proteinValue,
    label: foodMacroLabel(calorieValue, proteinValue),
  };
}

export function dayFoodField(value: number | null | undefined): string {
  return foodMacroInput(value);
}

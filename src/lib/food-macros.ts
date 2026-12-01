import { foodMacroLabel } from "@/lib/meal-log";

export interface FoodMacroPoint {
  date: string;
  calories: number | null;
  proteinG: number | null;
  /** Logged meals, snacks or shakes where both fields were left empty. */
  missing: number;
}

export interface FoodMacroSummary {
  calories: number | null;
  proteinG: number | null;
  missing: number;
  /** Days that contributed at least one number. */
  days: number;
}

interface MacroRow {
  local_date: string;
  calories: number | null;
  protein_g: number | null;
}

export function foodMacroPointsFromRows(rows: MacroRow[]): FoodMacroPoint[] {
  const byDate = new Map<
    string,
    { calories: number; protein: number; hasCalories: boolean; hasProtein: boolean; missing: number }
  >();

  for (const row of rows) {
    const slot = byDate.get(row.local_date) ?? {
      calories: 0,
      protein: 0,
      hasCalories: false,
      hasProtein: false,
      missing: 0,
    };
    if (row.calories == null && row.protein_g == null) {
      slot.missing += 1;
    } else {
      if (row.calories != null) {
        slot.calories += row.calories;
        slot.hasCalories = true;
      }
      if (row.protein_g != null) {
        slot.protein += row.protein_g;
        slot.hasProtein = true;
      }
    }
    byDate.set(row.local_date, slot);
  }

  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, slot]) => ({
      date,
      calories: slot.hasCalories ? slot.calories : null,
      proteinG: slot.hasProtein ? slot.protein : null,
      missing: slot.missing,
    }));
}

/** Sum points on or before `through`. Returns null when nothing was filled in. */
export function summarizeFoodMacros(
  points: FoodMacroPoint[],
  through?: string,
): FoodMacroSummary | null {
  let calories = 0;
  let protein = 0;
  let hasCalories = false;
  let hasProtein = false;
  let missing = 0;
  let days = 0;

  for (const point of points) {
    if (through && point.date > through) continue;
    missing += point.missing;
    if (point.calories == null && point.proteinG == null) continue;
    days += 1;
    if (point.calories != null) {
      calories += point.calories;
      hasCalories = true;
    }
    if (point.proteinG != null) {
      protein += point.proteinG;
      hasProtein = true;
    }
  }

  if (!hasCalories && !hasProtein && missing === 0) return null;
  return {
    calories: hasCalories ? calories : null,
    proteinG: hasProtein ? protein : null,
    missing,
    days,
  };
}

export function foodMacroAverageLabel(summary: FoodMacroSummary): string | null {
  if (summary.days <= 0) return null;
  const calories =
    summary.calories == null ? null : Math.round(summary.calories / summary.days);
  const protein =
    summary.proteinG == null ? null : Math.round(summary.proteinG / summary.days);
  const label = foodMacroLabel(calories, protein, "compact");
  return label ? `snitt ${label} per dag` : null;
}

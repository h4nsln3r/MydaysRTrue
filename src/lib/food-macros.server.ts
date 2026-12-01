import "server-only";

import { createClient } from "@/lib/supabase/server";
import {
  foodMacroPointsFromRows,
  type FoodMacroPoint,
} from "@/lib/food-macros";

/** Calories and protein from meals, snacks, fruit and shakes in a date range. */
export async function getFoodMacrosInRange(
  userId: string,
  start: string,
  end: string,
): Promise<FoodMacroPoint[]> {
  const supabase = await createClient();
  const [meals, snacks, shakes] = await Promise.all([
    supabase
      .from("meal_entries")
      .select("local_date, calories, protein_g")
      .eq("user_id", userId)
      .gte("local_date", start)
      .lte("local_date", end),
    supabase
      .from("snack_checks")
      .select("local_date, calories, protein_g")
      .eq("user_id", userId)
      .gte("local_date", start)
      .lte("local_date", end),
    supabase
      .from("intake_entries")
      .select("local_date, calories, protein_g")
      .eq("user_id", userId)
      .in("kind", ["fruit", "shake"])
      .gte("local_date", start)
      .lte("local_date", end),
  ]);

  return foodMacroPointsFromRows([
    ...(meals.data ?? []),
    ...(snacks.data ?? []),
    ...(shakes.data ?? []),
  ]);
}

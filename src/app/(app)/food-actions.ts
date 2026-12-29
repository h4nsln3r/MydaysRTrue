"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  collectDayFoodItems,
  parseDayFoodItemId,
  type DayFoodEstimateRow,
  type DayFoodItem,
} from "@/lib/day-food-macros";
import {
  estimateDayFoodWithGemini,
  estimateFoodWithGemini,
  estimateMeasuredIngredient,
} from "@/lib/gemini-food";
import { getDailyMeals, getDailySnacks } from "@/lib/habits.server";
import { getDailyIntake } from "@/lib/intake.server";
import { parseFoodMacros } from "@/lib/meal-log";
import { parseShakeQuantity } from "@/lib/shake-schedule";
import {
  matchSavedFoods,
  normFoodName,
  shakePortionEstimate,
  type FoodEstimate,
  type SavedFood,
  type SavedFoodKind,
} from "@/lib/saved-foods";

type ActionError = { ok: false; error: string };

async function requireUser(): Promise<
  | { ok: true; supabase: Awaited<ReturnType<typeof createClient>>; userId: string }
  | ActionError
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Du är inte inloggad." };
  return { ok: true, supabase, userId: user.id };
}

function isKind(value: string): value is SavedFoodKind {
  return value === "food" || value === "shake";
}

function isUuid(value: string): boolean {
  return /^[0-9a-f-]{36}$/i.test(value);
}

function refreshFoodPages() {
  revalidatePath("/", "layout");
}

export async function listSavedFoodsAction(): Promise<
  { ok: true; foods: SavedFood[] } | ActionError
> {
  const auth = await requireUser();
  if (!auth.ok) return auth;

  const { data, error } = await auth.supabase
    .from("saved_foods")
    .select("id, name, kind, calories, protein_g")
    .eq("user_id", auth.userId)
    .order("name");
  if (error) return { ok: false, error: error.message };

  const foods: SavedFood[] = (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    calories: row.calories,
    proteinG: row.protein_g,
  }));
  return { ok: true, foods };
}

export async function saveSavedFoodAction(input: {
  id?: string;
  name: string;
  kind: SavedFoodKind;
  calories: number | null;
  proteinG: number | null;
}): Promise<{ ok: true; food: SavedFood } | ActionError> {
  if (!isKind(input.kind)) return { ok: false, error: "Ogiltig typ." };
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 80) {
    return { ok: false, error: "Namnet ska vara 1–80 tecken." };
  }
  const macros = parseFoodMacros(
    input.calories == null ? "" : String(input.calories),
    input.proteinG == null ? "" : String(input.proteinG),
  );
  if (!macros.ok) return macros;
  if (macros.calories == null && macros.proteinG == null) {
    return { ok: false, error: "Fyll i kalorier eller protein innan du sparar." };
  }

  const auth = await requireUser();
  if (!auth.ok) return auth;

  if (input.id && !isUuid(input.id)) return { ok: false, error: "Ogiltigt id." };

  const existing = await listSavedFoodsAction();
  if (!existing.ok) return existing;
  const named = existing.foods.find(
    (food) =>
      food.kind === input.kind && normFoodName(food.name) === normFoodName(name),
  );
  const match = input.id
    ? existing.foods.find((food) => food.id === input.id && food.kind === input.kind)
    : named;
  if (input.id && !match) return { ok: false, error: "Den sparade maten hittades inte." };
  if (input.id && named && named.id !== input.id) {
    return { ok: false, error: "Det namnet finns redan." };
  }

  if (match) {
    const { data, error } = await auth.supabase
      .from("saved_foods")
      .update({
        name,
        calories: macros.calories,
        protein_g: macros.proteinG,
        updated_at: new Date().toISOString(),
      })
      .eq("id", match.id)
      .eq("user_id", auth.userId)
      .select("id, name, kind, calories, protein_g")
      .single();
    if (error) return { ok: false, error: error.message };
    refreshFoodPages();
    return {
      ok: true,
      food: {
        id: data.id,
        name: data.name,
        kind: data.kind,
        calories: data.calories,
        proteinG: data.protein_g,
      },
    };
  }

  const { data, error } = await auth.supabase
    .from("saved_foods")
    .insert({
      user_id: auth.userId,
      name,
      kind: input.kind,
      calories: macros.calories,
      protein_g: macros.proteinG,
    })
    .select("id, name, kind, calories, protein_g")
    .single();
  if (error) return { ok: false, error: error.message };
  refreshFoodPages();
  return {
    ok: true,
    food: {
      id: data.id,
      name: data.name,
      kind: data.kind,
      calories: data.calories,
      proteinG: data.protein_g,
    },
  };
}

export async function deleteSavedFoodAction(input: {
  id: string;
}): Promise<{ ok: true } | ActionError> {
  if (!/^[0-9a-f-]{36}$/i.test(input.id)) {
    return { ok: false, error: "Ogiltigt id." };
  }
  const auth = await requireUser();
  if (!auth.ok) return auth;
  const { error } = await auth.supabase
    .from("saved_foods")
    .delete()
    .eq("id", input.id)
    .eq("user_id", auth.userId);
  if (error) return { ok: false, error: error.message };
  refreshFoodPages();
  return { ok: true };
}

function parseIngredientAmount(
  amount: number | null,
  unit: string | null,
): { ok: true; amount: number; unit: string } | ActionError {
  const trimmed = (unit ?? "").trim().replace(/\s+/g, " ");
  if (amount == null || trimmed === "") {
    return { ok: false, error: "Skriv hur mycket och vilken enhet, till exempel 3 dl." };
  }
  if (!Number.isFinite(amount) || amount < 0 || amount > 100000) {
    return { ok: false, error: "Mängden ska vara mellan 0 och 100000." };
  }
  if (trimmed.length > 16) {
    return { ok: false, error: "Enheten får vara högst 16 tecken." };
  }
  return { ok: true, amount: Math.round(amount * 100) / 100, unit: trimmed };
}

export async function saveShakeIngredientAction(input: {
  id?: string;
  shakeId: string;
  name: string;
  amount: number | null;
  unit: string | null;
  calories: number | null;
  proteinG: number | null;
}): Promise<{ ok: true } | ActionError> {
  if (!isUuid(input.shakeId)) return { ok: false, error: "Ogiltig shake." };
  if (input.id && !isUuid(input.id)) return { ok: false, error: "Ogiltigt id." };
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 80) {
    return { ok: false, error: "Namnet ska vara 1–80 tecken." };
  }
  const measured = parseIngredientAmount(input.amount, input.unit);
  if (!measured.ok) return measured;
  const macros = parseFoodMacros(
    input.calories == null ? "" : String(input.calories),
    input.proteinG == null ? "" : String(input.proteinG),
  );
  if (!macros.ok) return macros;
  if (macros.calories == null && macros.proteinG == null) {
    return { ok: false, error: "Fyll i kalorier eller protein." };
  }

  const auth = await requireUser();
  if (!auth.ok) return auth;

  const { data: shake, error: shakeError } = await auth.supabase
    .from("saved_foods")
    .select("id, kind")
    .eq("id", input.shakeId)
    .eq("user_id", auth.userId)
    .maybeSingle();
  if (shakeError) return { ok: false, error: shakeError.message };
  if (!shake || shake.kind !== "shake") {
    return { ok: false, error: "Shaken hittades inte." };
  }

  if (input.id) {
    const { error } = await auth.supabase
      .from("saved_food_ingredients")
      .update({
        name,
        amount: measured.amount,
        unit: measured.unit,
        calories: macros.calories,
        protein_g: macros.proteinG,
      })
      .eq("id", input.id)
      .eq("saved_food_id", input.shakeId)
      .eq("user_id", auth.userId);
    if (error) return { ok: false, error: error.message };
  } else {
    const { count, error: countError } = await auth.supabase
      .from("saved_food_ingredients")
      .select("id", { count: "exact", head: true })
      .eq("saved_food_id", input.shakeId)
      .eq("user_id", auth.userId);
    if (countError) return { ok: false, error: countError.message };
    const { error } = await auth.supabase.from("saved_food_ingredients").insert({
      user_id: auth.userId,
      saved_food_id: input.shakeId,
      name,
      amount: measured.amount,
      unit: measured.unit,
      calories: macros.calories,
      protein_g: macros.proteinG,
      sort_order: count ?? 0,
    });
    if (error) return { ok: false, error: error.message };
  }

  const synced = await syncShakeTotals(auth.supabase, auth.userId, input.shakeId);
  if (!synced.ok) return synced;
  refreshFoodPages();
  return { ok: true };
}

export async function deleteShakeIngredientAction(input: {
  id: string;
  shakeId: string;
}): Promise<{ ok: true } | ActionError> {
  if (!isUuid(input.id) || !isUuid(input.shakeId)) {
    return { ok: false, error: "Ogiltigt id." };
  }
  const auth = await requireUser();
  if (!auth.ok) return auth;
  const { error } = await auth.supabase
    .from("saved_food_ingredients")
    .delete()
    .eq("id", input.id)
    .eq("saved_food_id", input.shakeId)
    .eq("user_id", auth.userId);
  if (error) return { ok: false, error: error.message };
  const synced = await syncShakeTotals(auth.supabase, auth.userId, input.shakeId);
  if (!synced.ok) return synced;
  refreshFoodPages();
  return { ok: true };
}

async function syncShakeTotals(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  shakeId: string,
): Promise<{ ok: true } | ActionError> {
  const { data, error } = await supabase
    .from("saved_food_ingredients")
    .select("calories, protein_g")
    .eq("saved_food_id", shakeId)
    .eq("user_id", userId);
  if (error) return { ok: false, error: error.message };
  if ((data ?? []).length === 0) {
    const { error: clearError } = await supabase
      .from("saved_foods")
      .update({
        calories: 0,
        protein_g: 0,
        updated_at: new Date().toISOString(),
      })
      .eq("id", shakeId)
      .eq("user_id", userId)
      .eq("kind", "shake");
    if (clearError) return { ok: false, error: clearError.message };
    return { ok: true };
  }

  let calories = 0;
  let protein = 0;
  let hasCalories = false;
  let hasProtein = false;
  for (const row of data ?? []) {
    if (row.calories != null) {
      calories += row.calories;
      hasCalories = true;
    }
    if (row.protein_g != null) {
      protein += row.protein_g;
      hasProtein = true;
    }
  }

  const { error: updateError } = await supabase
    .from("saved_foods")
    .update({
      calories: hasCalories ? calories : 0,
      protein_g: hasProtein ? protein : 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", shakeId)
    .eq("user_id", userId)
    .eq("kind", "shake");
  if (updateError) return { ok: false, error: updateError.message };
  return { ok: true };
}

function estimateNoteFromSaved(estimate: FoodEstimate): DayFoodEstimateRow {
  return {
    id: "",
    calories: estimate.calories,
    proteinG: estimate.proteinG,
    note: estimate.note,
  };
}

async function shakeServingsForDate(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  localDate: string,
): Promise<number | null> {
  const { data: habit } = await supabase
    .from("habits")
    .select("id, shake_reset_on")
    .eq("user_id", userId)
    .eq("key", "gor_shake")
    .maybeSingle();
  if (!habit) return null;

  let query = supabase
    .from("habit_checks")
    .select("local_date, quantity")
    .eq("user_id", userId)
    .eq("habit_id", habit.id)
    .eq("status", "yes")
    .not("quantity", "is", null)
    .lte("local_date", localDate)
    .order("local_date", { ascending: false })
    .limit(1);
  if (habit.shake_reset_on) query = query.gte("local_date", habit.shake_reset_on);

  const { data } = await query;
  const row = data?.[0];
  return row ? parseShakeQuantity(row.quantity) : null;
}

export async function suggestDayFoodMacrosAction(input: {
  localDate: string;
}): Promise<
  | { ok: true; items: DayFoodItem[]; estimates: DayFoodEstimateRow[] }
  | ActionError
> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.localDate)) {
    return { ok: false, error: "Ogiltigt datum." };
  }
  const auth = await requireUser();
  if (!auth.ok) return auth;

  const [meals, snacks, intake, listed] = await Promise.all([
    getDailyMeals(auth.userId, input.localDate),
    getDailySnacks(auth.userId, input.localDate),
    getDailyIntake(auth.userId, input.localDate),
    listSavedFoodsAction(),
  ]);
  if (!listed.ok) return listed;

  const items = collectDayFoodItems(meals, snacks, intake);
  if (items.length === 0) {
    return { ok: false, error: "Logga minst en måltid innan du räknar dagen." };
  }

  const servings = await shakeServingsForDate(
    auth.supabase,
    auth.userId,
    input.localDate,
  );
  const estimates: DayFoodEstimateRow[] = [];
  const pending: DayFoodItem[] = [];

  for (const item of items) {
    const pool = listed.foods.filter((food) => food.kind === item.foodKind);
    const match = matchSavedFoods(item.description, pool, item.foodKind);
    if (match) {
      const portion =
        item.foodKind === "shake" ? shakePortionEstimate(match, servings) : match;
      estimates.push({ ...estimateNoteFromSaved(portion), id: item.id });
      continue;
    }
    pending.push(item);
  }

  if (pending.length > 0) {
    const gemini = await estimateDayFoodWithGemini(
      pending.map((item) => ({
        id: item.id,
        label: item.label,
        description: item.description,
        kind: item.foodKind,
      })),
      listed.foods,
    );
    if (!gemini.ok && estimates.length === 0) return gemini;
    if (gemini.ok) {
      estimates.push(...gemini.rows);
    } else if (estimates.length > 0) {
      return {
        ok: true,
        items,
        estimates,
      };
    }
  }

  if (estimates.length === 0) {
    return { ok: false, error: "Kunde inte räkna måltiderna. Försök igen." };
  }
  return { ok: true, items, estimates };
}

export async function saveDayFoodMacrosAction(input: {
  localDate: string;
  items: Array<{ id: string; calories: number | null; proteinG: number | null }>;
}): Promise<{ ok: true } | ActionError> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.localDate)) {
    return { ok: false, error: "Ogiltigt datum." };
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { ok: false, error: "Det finns inget att spara." };
  }
  if (input.items.length > 12) {
    return { ok: false, error: "För många rader att spara." };
  }

  const auth = await requireUser();
  if (!auth.ok) return auth;

  for (const row of input.items) {
    const parsedId = parseDayFoodItemId(row.id);
    if (!parsedId) return { ok: false, error: "Ogiltig måltid." };
    const macros = parseFoodMacros(
      row.calories == null ? "" : String(row.calories),
      row.proteinG == null ? "" : String(row.proteinG),
    );
    if (!macros.ok) return macros;

    if (parsedId.source === "meal") {
      const { data, error } = await auth.supabase
        .from("meal_entries")
        .update({
          calories: macros.calories,
          protein_g: macros.proteinG,
        })
        .eq("user_id", auth.userId)
        .eq("local_date", input.localDate)
        .eq("meal", parsedId.meal)
        .select("id")
        .maybeSingle();
      if (error) return { ok: false, error: error.message };
      if (!data) return { ok: false, error: "Måltiden hittades inte." };
      continue;
    }

    if (parsedId.source === "snack") {
      const { data, error } = await auth.supabase
        .from("snack_checks")
        .update({
          calories: macros.calories,
          protein_g: macros.proteinG,
        })
        .eq("user_id", auth.userId)
        .eq("local_date", input.localDate)
        .eq("slot", parsedId.slot)
        .select("slot")
        .maybeSingle();
      if (error) return { ok: false, error: error.message };
      if (!data) return { ok: false, error: "Mellanmålet hittades inte." };
      continue;
    }

    const { data, error } = await auth.supabase
      .from("intake_entries")
      .update({
        calories: macros.calories,
        protein_g: macros.proteinG,
      })
      .eq("user_id", auth.userId)
      .eq("local_date", input.localDate)
      .eq("kind", parsedId.kind)
      .select("id")
      .maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: "Raden hittades inte." };
  }

  refreshFoodPages();
  return { ok: true };
}

export async function suggestFoodMacrosAction(input: {
  description: string;
  kind: SavedFoodKind;
}): Promise<{ ok: true; estimate: FoodEstimate } | ActionError> {
  if (!isKind(input.kind)) return { ok: false, error: "Ogiltig typ." };
  const description = input.description.trim();
  if (description.length < 2 || description.length > 280) {
    return { ok: false, error: "Skriv vad du åt, högst 280 tecken." };
  }
  const auth = await requireUser();
  if (!auth.ok) return auth;

  const listed = await listSavedFoodsAction();
  if (!listed.ok) return listed;
  const foods = listed.foods.filter((food) => food.kind === input.kind);
  return estimateFoodWithGemini(description, foods);
}

export async function suggestIngredientMacrosAction(input: {
  name: string;
  amount: number | null;
  unit: string | null;
}): Promise<
  | { ok: true; calories: number | null; proteinG: number | null; note: string }
  | ActionError
> {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 80) {
    return { ok: false, error: "Skriv vad raden är först." };
  }
  const measured = parseIngredientAmount(input.amount, input.unit);
  if (!measured.ok) return measured;
  if (measured.amount <= 0) {
    return { ok: false, error: "Mängden behöver vara mer än 0." };
  }
  const auth = await requireUser();
  if (!auth.ok) return auth;
  return estimateMeasuredIngredient(name, measured.amount, measured.unit);
}

/** How many shakes the latest Gör shake batch made, on or before this day. */
export async function latestShakeServingAction(input: {
  localDate: string;
}): Promise<
  { ok: true; servings: number | null; madeOn: string | null } | ActionError
> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.localDate)) {
    return { ok: false, error: "Ogiltigt datum." };
  }
  const auth = await requireUser();
  if (!auth.ok) return auth;

  const { data: habit, error: habitError } = await auth.supabase
    .from("habits")
    .select("id, shake_reset_on")
    .eq("user_id", auth.userId)
    .eq("key", "gor_shake")
    .maybeSingle();
  if (habitError) return { ok: false, error: habitError.message };
  if (!habit) return { ok: true, servings: null, madeOn: null };

  let query = auth.supabase
    .from("habit_checks")
    .select("local_date, quantity")
    .eq("user_id", auth.userId)
    .eq("habit_id", habit.id)
    .eq("status", "yes")
    .not("quantity", "is", null)
    .lte("local_date", input.localDate)
    .order("local_date", { ascending: false })
    .limit(1);
  if (habit.shake_reset_on) query = query.gte("local_date", habit.shake_reset_on);

  const { data, error } = await query;
  if (error) return { ok: false, error: error.message };
  const row = data?.[0];
  const servings = row ? parseShakeQuantity(row.quantity) : null;
  return {
    ok: true,
    servings,
    madeOn: servings != null && row ? row.local_date : null,
  };
}

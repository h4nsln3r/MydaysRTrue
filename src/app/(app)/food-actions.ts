"use server";

import { createClient } from "@/lib/supabase/server";
import { estimateFoodWithGemini } from "@/lib/gemini-food";
import { parseFoodMacros } from "@/lib/meal-log";
import {
  normFoodName,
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

  const existing = await listSavedFoodsAction();
  if (!existing.ok) return existing;
  const match = existing.foods.find(
    (food) =>
      food.kind === input.kind && normFoodName(food.name) === normFoodName(name),
  );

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

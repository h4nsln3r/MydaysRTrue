import { FOOD_CALORIES_MAX, FOOD_PROTEIN_MAX } from "@/lib/meal-log";

export type SavedFoodKind = "food" | "shake";

export interface SavedFood {
  id: string;
  name: string;
  kind: SavedFoodKind;
  calories: number | null;
  proteinG: number | null;
}

export interface SavedFoodIngredient {
  id: string;
  savedFoodId: string;
  name: string;
  amount: number | null;
  unit: string | null;
  calories: number | null;
  proteinG: number | null;
  sortOrder: number;
}

export const FOOD_AMOUNT_UNITS = ["g", "dl", "ml", "msk", "tsk", "st"] as const;

export function formatFoodAmount(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

/** One shake when the whole recipe was split into `servings` portions. */
export function shareOfBatch(
  total: number | null,
  servings: number | null,
): number | null {
  if (total == null || servings == null || servings <= 0) return null;
  return Math.round(total / servings);
}

/**
 * A saved shake stores the whole batch. Logging one drink uses one share of
 * that batch. `servings` of 1, or unknown, leaves the estimate as stored.
 */
export function shakePortionEstimate(
  estimate: FoodEstimate,
  servings: number | null,
): FoodEstimate {
  if (servings == null || servings <= 1) return estimate;
  const items = estimate.items.map((item) => ({
    ...item,
    caloriesEach: shareOfBatch(item.caloriesEach, servings),
    proteinEach: shareOfBatch(item.proteinEach, servings),
  }));
  return foodEstimateFromItems(items, estimate.source) ?? estimate;
}

export interface FoodEstimateItem {
  name: string;
  quantity: number;
  caloriesEach: number | null;
  proteinEach: number | null;
  savedId: string | null;
}

export interface FoodEstimate {
  calories: number | null;
  proteinG: number | null;
  note: string;
  source: "saved" | "gemini";
  items: FoodEstimateItem[];
}

const NUMBER_WORDS: Record<string, number> = {
  en: 1,
  ett: 1,
  två: 2,
  tre: 3,
  fyra: 4,
  fem: 5,
  sex: 6,
  sju: 7,
  åtta: 8,
  nio: 9,
  tio: 10,
  elva: 11,
  tolv: 12,
};

export function normFoodName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function splitFoodParts(text: string): string[] {
  return text
    .split(/\s+(?:och|samt|&|\+)\s+|,\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function parseQty(raw: string): number | null {
  const n = Number(raw.replace(",", "."));
  if (!Number.isFinite(n) || n <= 0 || n > 50) return null;
  return n;
}

/** "2 ägg", "ägg x 2", "två ägg", or a bare name (quantity 1). */
export function parseFoodPart(
  part: string,
): { quantity: number; name: string } | null {
  const trimmed = part.trim();
  if (!trimmed) return null;

  const leading = trimmed.match(/^(\d+(?:[.,]\d+)?)\s*(?:x|×)?\s*(.+)$/i);
  if (leading) {
    const quantity = parseQty(leading[1]);
    const name = leading[2].trim();
    if (quantity == null || !name) return null;
    return { quantity, name };
  }

  const trailing = trimmed.match(/^(.+?)\s*(?:x|×)\s*(\d+(?:[.,]\d+)?)$/i);
  if (trailing) {
    const quantity = parseQty(trailing[2]);
    const name = trailing[1].trim();
    if (quantity == null || !name) return null;
    return { quantity, name };
  }

  const bits = trimmed.split(/\s+/);
  const wordQty = NUMBER_WORDS[bits[0].toLowerCase()];
  if (wordQty != null && bits.length > 1) {
    return { quantity: wordQty, name: bits.slice(1).join(" ") };
  }

  return { quantity: 1, name: trimmed };
}

function namesMatch(query: string, saved: string): boolean {
  const q = normFoodName(query);
  const s = normFoodName(saved);
  if (!q || !s) return false;
  if (q === s) return true;
  if (s.length < 3 || q.length < 3) return false;
  const close = (longer: string, shorter: string) =>
    longer.startsWith(shorter) && longer.length - shorter.length <= 3;
  return close(q, s) || close(s, q);
}

export function findSavedFood(name: string, foods: SavedFood[]): SavedFood | null {
  const matches = foods.filter((food) => namesMatch(name, food.name));
  if (matches.length === 0) return null;
  const query = normFoodName(name);
  matches.sort((a, b) => {
    const aExact = normFoodName(a.name) === query ? 0 : 1;
    const bExact = normFoodName(b.name) === query ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return b.name.length - a.name.length;
  });
  return matches[0];
}

function formatQty(quantity: number): string {
  if (Number.isInteger(quantity)) return String(quantity);
  return String(quantity).replace(".", ",");
}

export function estimateTotals(items: FoodEstimateItem[]): {
  calories: number | null;
  proteinG: number | null;
} {
  let calories = 0;
  let protein = 0;
  let anyCalories = false;
  let anyProtein = false;
  for (const item of items) {
    if (item.caloriesEach != null) {
      anyCalories = true;
      calories += item.caloriesEach * item.quantity;
    }
    if (item.proteinEach != null) {
      anyProtein = true;
      protein += item.proteinEach * item.quantity;
    }
  }
  const roundedCalories = anyCalories ? Math.round(calories) : null;
  const roundedProtein = anyProtein ? Math.round(protein) : null;
  if (
    roundedCalories != null &&
    (roundedCalories < 0 || roundedCalories > FOOD_CALORIES_MAX)
  ) {
    return { calories: null, proteinG: null };
  }
  if (
    roundedProtein != null &&
    (roundedProtein < 0 || roundedProtein > FOOD_PROTEIN_MAX)
  ) {
    return { calories: null, proteinG: null };
  }
  return { calories: roundedCalories, proteinG: roundedProtein };
}

function estimateNote(
  items: FoodEstimateItem[],
  source: "saved" | "gemini",
  geminiNote?: string,
): string {
  const parts = items.map(
    (item) => `${formatQty(item.quantity)} × ${item.name}`,
  );
  const base = parts.join(" + ");
  if (source === "saved") return `${base} · från sparade`;
  const extra = geminiNote?.trim();
  return extra
    ? `${extra} Kolla innan du sparar.`
    : `${base}. Uppskattning, kolla innan du sparar.`;
}

export function foodEstimateFromItems(
  items: FoodEstimateItem[],
  source: "saved" | "gemini",
  geminiNote?: string,
): FoodEstimate | null {
  if (items.length === 0) return null;
  const totals = estimateTotals(items);
  if (totals.calories == null && totals.proteinG == null) return null;
  return {
    calories: totals.calories,
    proteinG: totals.proteinG,
    note: estimateNote(items, source, geminiNote),
    source,
    items,
  };
}

/** Every part of the text must match a saved food. Otherwise returns null. */
export function matchSavedFoods(
  text: string,
  foods: SavedFood[],
  kind: SavedFoodKind,
): FoodEstimate | null {
  const pool = foods.filter((food) => food.kind === kind);
  const parts = splitFoodParts(text);
  if (parts.length === 0 || pool.length === 0) return null;
  const items: FoodEstimateItem[] = [];
  for (const part of parts) {
    const parsed = parseFoodPart(part);
    if (!parsed) return null;
    const saved = findSavedFood(parsed.name, pool);
    if (!saved) return null;
    items.push({
      name: saved.name,
      quantity: parsed.quantity,
      caloriesEach: saved.calories,
      proteinEach: saved.proteinG,
      savedId: saved.id,
    });
  }
  return foodEstimateFromItems(items, "saved");
}

function clampMacro(value: unknown, max: number): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < 0 || rounded > max) return null;
  return rounded;
}

/** Parses Gemini's JSON and prefers saved numbers when the name matches. */
export function parseGeminiItems(
  raw: unknown,
  foods: SavedFood[],
): { items: FoodEstimateItem[]; note: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as { note?: unknown; items?: unknown };
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 12) {
    return null;
  }
  const items: FoodEstimateItem[] = [];
  for (const entry of body.items) {
    if (!entry || typeof entry !== "object") return null;
    const row = entry as Record<string, unknown>;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const quantity =
      typeof row.quantity === "number" ? row.quantity : Number(row.quantity);
    if (
      !name ||
      name.length > 80 ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity > 50
    ) {
      return null;
    }
    const caloriesEach = clampMacro(row.calories_each, FOOD_CALORIES_MAX);
    const proteinEach = clampMacro(row.protein_each, FOOD_PROTEIN_MAX);
    if (caloriesEach == null && proteinEach == null) return null;
    const saved = findSavedFood(name, foods);
    items.push({
      name: saved?.name ?? name,
      quantity,
      caloriesEach: saved?.calories ?? caloriesEach,
      proteinEach: saved?.proteinG ?? proteinEach,
      savedId: saved?.id ?? null,
    });
  }
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 240) : "";
  return { items, note };
}

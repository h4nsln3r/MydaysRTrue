import "server-only";

import {
  geminiAnswerText,
  geminiCapacityMessage,
  geminiModelsToTry,
  GEMINI_KEY_MISSING,
  isRetryableGeminiError,
  postGemini,
  type GeminiPayload,
} from "@/lib/gemini";
import { FOOD_CALORIES_MAX, FOOD_PROTEIN_MAX } from "@/lib/meal-log";
import {
  foodEstimateFromItems,
  type FoodEstimate,
  type SavedFood,
  parseGeminiItems,
} from "@/lib/saved-foods";

function savedFoodLines(foods: SavedFood[]): string {
  if (foods.length === 0) return "Inga.";
  return foods
    .map((food) => {
      const bits: string[] = [];
      if (food.calories != null) bits.push(`${food.calories} kcal`);
      if (food.proteinG != null) bits.push(`${food.proteinG} g protein`);
      return `- ${food.name}: ${bits.join(", ")} per styck`;
    })
    .join("\n");
}

function promptFor(description: string, foods: SavedFood[]): string {
  return `Du uppskattar kalorier och protein för det någon åt eller drack.
Svara bara med JSON:
{"note":"kort mening på svenska","items":[{"name":"ägg","quantity":2,"calories_each":78,"protein_each":6}]}

Regler:
- calories_each och protein_each är heltal för EN enhet. quantity är hur många.
- "2 ägg" blir name "ägg", quantity 2, siffror för ett ägg.
- Dela upp på "och" när det är flera saker.
- För restaurangmat, använd typiska publicerade värden för just den produkten.
- För hemlagad mat, uppskatta en normal portion och skriv i note att det är en uppskattning.
- name är kort, utan antal, på svenska.
- För frukt och bär är kalorier det viktiga. Protein är ofta lågt, men ska ändå vara ett heltal.
- När listan nedan har samma livsmedel, använd de siffrorna exakt.

Kända livsmedel:
${savedFoodLines(foods)}

Text: ${description}`;
}

export async function estimateFoodWithGemini(
  description: string,
  foods: SavedFood[],
): Promise<{ ok: true; estimate: FoodEstimate } | { ok: false; error: string }> {
  const body = jsonBody(promptFor(description, foods), {
    type: "object",
    properties: {
      note: { type: "string" },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            quantity: { type: "number" },
            calories_each: { type: "integer" },
            protein_each: { type: "integer" },
          },
          required: ["name", "quantity", "calories_each", "protein_each"],
        },
      },
    },
    required: ["note", "items"],
  });

  const result = await completeGeminiValue(body, (text) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.replace(/^```json\s*|\s*```$/g, ""));
    } catch {
      return null;
    }
    const items = parseGeminiItems(parsed, foods);
    if (!items) return null;
    return foodEstimateFromItems(items.items, "gemini", items.note);
  });
  if (!result.ok) return result;
  return { ok: true, estimate: result.value };
}

export async function estimateMeasuredIngredient(
  name: string,
  amount: number,
  unit: string,
): Promise<
  | { ok: true; calories: number | null; proteinG: number | null; note: string }
  | { ok: false; error: string }
> {
  const prompt = `Uppskatta kalorier och protein för exakt den här mängden mat.
Svara bara med JSON: {"calories":180,"protein":30,"note":"kort mening på svenska"}

Regler:
- calories och protein är heltal för HELA mängden, inte per 100 g och inte per enhet.
- Protein får vara 0 om maten nästan inte har något.
- note säger kort att det är en uppskattning.

Mängd: ${amount} ${unit} ${name}`;

  const body = jsonBody(prompt, {
    type: "object",
    properties: {
      calories: { type: "integer" },
      protein: { type: "integer" },
      note: { type: "string" },
    },
    required: ["calories", "protein", "note"],
  });

  const result = await completeGeminiValue(body, (text) => parseMeasuredAnswer(text));
  if (!result.ok) return result;
  return { ok: true, ...result.value };
}

function parseMeasuredAnswer(
  text: string,
): { calories: number | null; proteinG: number | null; note: string } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^```json\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const body = raw as { calories?: unknown; protein?: unknown; note?: unknown };
  const calories = clampMeasured(body.calories, FOOD_CALORIES_MAX);
  const proteinG = clampMeasured(body.protein, FOOD_PROTEIN_MAX);
  if (calories == null && proteinG == null) return null;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 240) : "";
  return { calories, proteinG, note };
}

function clampMeasured(value: unknown, max: number): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < 0 || rounded > max) return null;
  return rounded;
}

function jsonBody(prompt: string, responseSchema: object): string {
  return JSON.stringify({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
      responseSchema,
    },
  });
}

async function completeGeminiValue<T>(
  body: string,
  parse: (text: string) => T | null,
): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    return { ok: false, error: GEMINI_KEY_MISSING };
  }

  let lastError = "Gemini är upptagen just nu. Försök igen om en stund.";
  for (const model of geminiModelsToTry()) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    let posted: { status: number; json: GeminiPayload | null };
    try {
      posted = await postGemini(url, key, body);
    } catch {
      return { ok: false, error: "Gemini svarade inte. Försök igen." };
    }

    const payload = posted.json;
    if (posted.status < 200 || posted.status >= 300) {
      const message = payload?.error?.message?.trim() ?? "";
      if (isRetryableGeminiError(posted.status, message)) {
        lastError = geminiCapacityMessage(message);
        continue;
      }
      return {
        ok: false,
        error: message ? `Gemini: ${message}` : "Gemini kunde inte räkna ut det här.",
      };
    }

    const value = parse(geminiAnswerText(payload));
    if (!value) {
      lastError = "Gemini gav inga användbara siffror.";
      continue;
    }
    return { ok: true, value };
  }

  return { ok: false, error: lastError };
}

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
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    return { ok: false, error: GEMINI_KEY_MISSING };
  }

  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: promptFor(description, foods) }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
      responseSchema: {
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
      },
    },
  });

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
        error: message
          ? `Gemini: ${message}`
          : "Gemini kunde inte räkna ut det här.",
      };
    }

    const text = geminiAnswerText(payload);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.replace(/^```json\s*|\s*```$/g, ""));
    } catch {
      lastError = "Gemini svarade i ett format jag inte kunde läsa.";
      continue;
    }

    const items = parseGeminiItems(parsed, foods);
    if (!items) {
      lastError = "Gemini gav inga användbara siffror.";
      continue;
    }
    const estimate = foodEstimateFromItems(items.items, "gemini", items.note);
    if (!estimate) {
      return { ok: false, error: "Uppskattningen blev orimlig. Fyll i siffrorna själv." };
    }
    return { ok: true, estimate };
  }

  return { ok: false, error: lastError };
}

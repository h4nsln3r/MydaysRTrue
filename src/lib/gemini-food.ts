import "server-only";

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  foodEstimateFromItems,
  type FoodEstimate,
  type SavedFood,
  parseGeminiItems,
} from "@/lib/saved-foods";

const MODEL_CANDIDATES = [
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
];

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
    return {
      ok: false,
      error:
        "Saknar GEMINI_API_KEY. Lokalt läggs den i .env.local. I produktion läggs den som miljövariabel i Vercel, och sedan behövs en ny deploy.",
    };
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
  for (const model of modelsToTry()) {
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
      if (isRetryableModelError(posted.status, message)) {
        lastError = capacityMessage(message);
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

function modelsToTry(): string[] {
  const preferred = process.env.GEMINI_MODEL?.trim();
  const models = preferred ? [preferred, ...MODEL_CANDIDATES] : MODEL_CANDIDATES;
  return [...new Set(models)];
}

function isRetryableModelError(status: number, message: string): boolean {
  if (status === 404 || status === 429 || status === 503) return true;
  return /high demand|overloaded|unavailable|resource exhausted|try again later/i.test(
    message,
  );
}

function capacityMessage(message: string): string {
  if (/high demand|overloaded|unavailable|resource exhausted|try again/i.test(message)) {
    return "Gemini är upptagen just nu. Försök igen om en stund.";
  }
  return message ? `Gemini: ${message}` : "Gemini kunde inte räkna ut det här.";
}

interface GeminiPayload {
  error?: { message?: string };
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

function geminiAnswerText(payload: GeminiPayload | null): string {
  const parts = payload?.candidates?.[0]?.content?.parts ?? [];
  const texts = parts
    .map((part) => part.text?.trim() ?? "")
    .filter((text) => text.length > 0);
  return texts.find((text) => text.startsWith("{")) ?? texts.at(-1) ?? "";
}

async function postGemini(
  url: string,
  key: string,
  body: string,
): Promise<{ status: number; json: GeminiPayload | null }> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      body,
      signal: AbortSignal.timeout(8_000),
    });
    const json = (await response.json().catch(() => null)) as GeminiPayload | null;
    return { status: response.status, json };
  } catch (error) {
    if (process.platform !== "win32") throw error;
    return postGeminiWithCurl(url, key, body);
  }
}

/** Node on this machine does not trust the same roots as Windows. curl.exe does. */
function postGeminiWithCurl(
  url: string,
  key: string,
  body: string,
): Promise<{ status: number; json: GeminiPayload | null }> {
  return new Promise((resolve, reject) => {
    mkdtemp(join(tmpdir(), "gemini-"))
      .then(async (dir) => {
        const bodyFile = join(dir, "body.json");
        const outFile = join(dir, "out.json");
        await writeFile(bodyFile, body, "utf8");
        execFile(
          "curl.exe",
          [
            "-sS",
            "-o",
            outFile,
            "-w",
            "%{http_code}",
            "-X",
            "POST",
            url,
            "-H",
            "Content-Type: application/json",
            "-H",
            `x-goog-api-key: ${key}`,
            "--data-binary",
            `@${bodyFile}`,
            "--max-time",
            "40",
          ],
          { windowsHide: true, timeout: 45_000 },
          async (error, stdout) => {
            try {
              if (error) {
                reject(error);
                return;
              }
              const status = Number(String(stdout).trim());
              const raw = await readFile(outFile, "utf8").catch(() => "");
              const json = raw ? (JSON.parse(raw) as GeminiPayload) : null;
              resolve({ status: Number.isFinite(status) ? status : 0, json });
            } catch (parseError) {
              reject(parseError);
            } finally {
              await rm(dir, { recursive: true, force: true });
            }
          },
        );
      })
      .catch(reject);
  });
}

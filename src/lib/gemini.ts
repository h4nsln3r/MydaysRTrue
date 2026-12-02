import "server-only";

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MODEL_CANDIDATES = [
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
];

export interface GeminiPayload {
  error?: { message?: string };
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

export function geminiModelsToTry(): string[] {
  const preferred = process.env.GEMINI_MODEL?.trim();
  const models = preferred ? [preferred, ...MODEL_CANDIDATES] : MODEL_CANDIDATES;
  return [...new Set(models)];
}

export function isRetryableGeminiError(status: number, message: string): boolean {
  if (status === 404 || status === 429 || status === 503) return true;
  return /high demand|overloaded|unavailable|resource exhausted|try again later/i.test(
    message,
  );
}

export function geminiCapacityMessage(message: string): string {
  if (/high demand|overloaded|unavailable|resource exhausted|try again/i.test(message)) {
    return "Gemini är upptagen just nu. Försök igen om en stund.";
  }
  return message ? `Gemini: ${message}` : "Gemini kunde inte svara just nu.";
}

export function geminiAnswerText(payload: GeminiPayload | null): string {
  const parts = payload?.candidates?.[0]?.content?.parts ?? [];
  const texts = parts
    .map((part) => part.text?.trim() ?? "")
    .filter((text) => text.length > 0);
  return texts.find((text) => text.startsWith("{")) ?? texts.at(-1) ?? "";
}

export function geminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key ? key : null;
}

export const GEMINI_KEY_MISSING =
  "Saknar GEMINI_API_KEY. Lokalt läggs den i .env.local. I produktion läggs den som miljövariabel i Vercel, och sedan behövs en ny deploy.";

interface PostOptions {
  fetchTimeoutMs?: number;
  curlMaxTimeSec?: number;
}

export async function postGemini(
  url: string,
  key: string,
  body: string,
  options?: PostOptions,
): Promise<{ status: number; json: GeminiPayload | null }> {
  const fetchTimeoutMs = options?.fetchTimeoutMs ?? 8_000;
  const curlMaxTimeSec = options?.curlMaxTimeSec ?? 40;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      body,
      signal: AbortSignal.timeout(fetchTimeoutMs),
    });
    const json = (await response.json().catch(() => null)) as GeminiPayload | null;
    return { status: response.status, json };
  } catch (error) {
    if (process.platform !== "win32") throw error;
    return postGeminiWithCurl(url, key, body, curlMaxTimeSec);
  }
}

/** Node on this machine does not trust the same roots as Windows. curl.exe does. */
function postGeminiWithCurl(
  url: string,
  key: string,
  body: string,
  curlMaxTimeSec: number,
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
            String(curlMaxTimeSec),
          ],
          { windowsHide: true, timeout: (curlMaxTimeSec + 5) * 1000 },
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

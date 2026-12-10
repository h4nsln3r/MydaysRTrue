import "server-only";

import { cardioKindMeta, isCardioKind } from "@/lib/cardio";
import {
  addDaysISO,
  formatDayShort,
  localISOFromTimestamp,
  parseLocalISO,
  weekStartISO,
} from "@/lib/date";
import {
  buildDiaryAskBrief,
  cleanDiaryQuestion,
  DIARY_ANSWER_MAX,
  SAVED_DIARY_ANSWERS_MAX,
  type DiaryAskMoment,
  type SavedDiaryAnswer,
} from "@/lib/diary-ask";
import {
  GEMINI_KEY_MISSING,
  geminiAnswerText,
  geminiApiKey,
  geminiCapacityMessage,
  geminiModelsToTry,
  isRetryableGeminiError,
  postGemini,
} from "@/lib/gemini";
import { getAttendedLiveMoments } from "@/lib/insights.server";
import { getLeavePeriodsInRange } from "@/lib/leave.server";
import { isMoodKey } from "@/lib/mood";
import { createClient } from "@/lib/supabase/server";
import { isWorkKind } from "@/lib/work";

const ASK_TIMEOUT = { fetchTimeoutMs: 28_000, curlMaxTimeSec: 55 };
const DIARY_FROM = "2016-01-01";
const PAGE = 1000;
const MAX_PAGES = 8;

const ANSWER_SCHEMA = {
  type: "object",
  properties: {
    paragraphs: {
      type: "array",
      items: { type: "string" },
    },
  },
  required: ["paragraphs"],
};

const SUGGEST_SCHEMA = {
  type: "object",
  properties: {
    question: { type: "string" },
  },
  required: ["question"],
};

export async function listSavedDiaryAnswers(
  userId: string,
  today: string,
): Promise<{ items: SavedDiaryAnswer[]; tableMissing: boolean; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("diary_questions")
    .select("id, question, answer, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(40);

  if (error) {
    if (missingTable(error.message)) return { items: [], tableMissing: true, error: null };
    return { items: [], tableMissing: false, error: error.message };
  }

  return {
    items: (data ?? []).map((row) => ({
      id: row.id,
      question: row.question,
      answer: row.answer,
      savedLabel: savedOn(row.created_at, today),
    })),
    tableMissing: false,
    error: null,
  };
}

export async function askDiary(
  userId: string,
  today: string,
  rawQuestion: string,
): Promise<{ ok: true; question: string; answer: string } | { ok: false; error: string }> {
  const question = cleanDiaryQuestion(rawQuestion);
  if (!question) return { ok: false, error: "Skriv en fråga på 2–400 tecken." };

  const loaded = await loadDiaryBrief(userId, today);
  if (!loaded.ok) return loaded;
  if (!loaded.hasMaterial) {
    return { ok: false, error: "Det finns inget i dagboken att svara utifrån än." };
  }

  return askGemini(question, loaded.brief);
}

export async function suggestDiaryQuestion(
  userId: string,
  today: string,
  avoid: string[],
): Promise<{ ok: true; question: string } | { ok: false; error: string }> {
  const loaded = await loadDiaryBrief(userId, today);
  if (!loaded.ok) return loaded;
  if (!loaded.hasMaterial) {
    return { ok: false, error: "Det finns inget i dagboken att föreslå utifrån än." };
  }
  return suggestWithGemini(loaded.brief, avoid);
}

export async function saveDiaryAnswer(
  userId: string,
  rawQuestion: string,
  rawAnswer: string,
): Promise<{ ok: true; item: SavedDiaryAnswer } | { ok: false; error: string }> {
  const question = cleanDiaryQuestion(rawQuestion);
  if (!question) return { ok: false, error: "Frågan går inte att spara." };
  const answer = rawAnswer.replace(/\s+\n/g, "\n").trim();
  if (answer.length < 1 || answer.length > DIARY_ANSWER_MAX) {
    return { ok: false, error: "Svaret går inte att spara." };
  }

  const supabase = await createClient();
  const { count, error: countError } = await supabase
    .from("diary_questions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  if (countError) {
    return {
      ok: false,
      error: missingTable(countError.message)
        ? "Sparade svar är inte kopplade till databasen än."
        : countError.message,
    };
  }
  if ((count ?? 0) >= SAVED_DIARY_ANSWERS_MAX) {
    return {
      ok: false,
      error: `Det får plats ${SAVED_DIARY_ANSWERS_MAX} sparade svar. Ta bort ett om du vill spara ett nytt.`,
    };
  }

  const { data, error } = await supabase
    .from("diary_questions")
    .insert({ user_id: userId, question, answer })
    .select("id, question, answer, created_at")
    .single();
  if (error || !data) {
    return {
      ok: false,
      error: error && missingTable(error.message)
        ? "Sparade svar är inte kopplade till databasen än."
        : (error?.message ?? "Kunde inte spara svaret."),
    };
  }

  return {
    ok: true,
    item: {
      id: data.id,
      question: data.question,
      answer: data.answer,
      savedLabel: "Sparad idag",
    },
  };
}

export async function deleteDiaryAnswer(
  userId: string,
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Ogiltigt svar." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("diary_questions")
    .delete()
    .eq("user_id", userId)
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

async function loadDiaryBrief(
  userId: string,
  today: string,
): Promise<{ ok: true; brief: string; hasMaterial: boolean } | { ok: false; error: string }> {
  const supabase = await createClient();
  const fromWeek = weekStartISO(parseLocalISO(DIARY_FROM));
  const toWeek = weekStartISO(parseLocalISO(today));

  const [
    notes,
    moods,
    work,
    leave,
    live,
    gigsRes,
    gym,
    gymTemplatesRes,
    cardio,
    sport,
    bath,
  ] = await Promise.all([
    eachPage<{ local_date: string; body: string }>((from, to) =>
      supabase
        .from("journal_entries")
        .select("local_date, body")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .order("created_at", { ascending: true })
        .range(from, to),
    ),
    eachPage<{ local_date: string; mood: string; note: string | null }>((from, to) =>
      supabase
        .from("mood_daily_logs")
        .select("local_date, mood, note")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    eachPage<{
      local_date: string;
      start_note: string | null;
      end_note: string | null;
      work_kind: string | null;
    }>((from, to) =>
      supabase
        .from("work_daily_logs")
        .select("local_date, start_note, end_note, work_kind")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    getLeavePeriodsInRange(userId, DIARY_FROM, today),
    getAttendedLiveMoments(userId, DIARY_FROM, today),
    supabase
      .from("gigs")
      .select("event_date, title, band, venue")
      .eq("user_id", userId)
      .not("played_at", "is", null)
      .is("archived_at", null)
      .gte("event_date", DIARY_FROM)
      .lte("event_date", today)
      .limit(1000),
    eachPage<{ week_start: string; weekday: number | null; note: string | null; template_id: string }>(
      (from, to) =>
        supabase
          .from("gym_week_placements")
          .select("week_start, weekday, note, template_id")
          .eq("user_id", userId)
          .gte("week_start", fromWeek)
          .lte("week_start", toWeek)
          .not("done_at", "is", null)
          .order("week_start", { ascending: true })
          .order("weekday", { ascending: true })
          .range(from, to),
    ),
    supabase.from("gym_session_templates").select("id, label").eq("user_id", userId),
    eachPage<{
      week_start: string;
      weekday: number | null;
      note: string | null;
      actual_kind: string | null;
      plan_kind: string | null;
    }>((from, to) =>
      supabase
        .from("cardio_week_placements")
        .select("week_start, weekday, note, actual_kind, plan_kind")
        .eq("user_id", userId)
        .gte("week_start", fromWeek)
        .lte("week_start", toWeek)
        .not("done_at", "is", null)
        .order("week_start", { ascending: true })
        .range(from, to),
    ),
    eachPage<{
      week_start: string;
      weekday: number | null;
      note: string | null;
      actual_sport: string | null;
      plan_sport: string | null;
    }>((from, to) =>
      supabase
        .from("sport_week_placements")
        .select("week_start, weekday, note, actual_sport, plan_sport")
        .eq("user_id", userId)
        .gte("week_start", fromWeek)
        .lte("week_start", toWeek)
        .not("done_at", "is", null)
        .order("week_start", { ascending: true })
        .range(from, to),
    ),
    eachPage<{ week_start: string; weekday: number | null; note: string | null }>((from, to) =>
      supabase
        .from("bathing_week_placements")
        .select("week_start, weekday, note")
        .eq("user_id", userId)
        .gte("week_start", fromWeek)
        .lte("week_start", toWeek)
        .not("done_at", "is", null)
        .order("week_start", { ascending: true })
        .range(from, to),
    ),
  ]);

  const failed = [notes, moods, work, gym, cardio, sport, bath].find((result) => result.error);
  if (failed?.error) return { ok: false, error: failed.error };
  if (gigsRes.error) return { ok: false, error: gigsRes.error.message };
  if (gymTemplatesRes.error) return { ok: false, error: gymTemplatesRes.error.message };

  const gymLabels = new Map(
    (gymTemplatesRes.data ?? []).map((row) => [row.id, row.label.trim() || "gym"]),
  );
  const training: DiaryAskMoment[] = [];
  for (const row of gym.rows) {
    pushTraining(training, row.week_start, row.weekday, withNote(gymLabels.get(row.template_id) ?? "gym", row.note));
  }
  for (const row of cardio.rows) {
    const kind = isCardioKind(row.actual_kind)
      ? row.actual_kind
      : isCardioKind(row.plan_kind)
        ? row.plan_kind
        : null;
    pushTraining(training, row.week_start, row.weekday, withNote(cardioKindMeta(kind)?.label ?? "cardio", row.note));
  }
  for (const row of sport.rows) {
    const name = row.actual_sport?.trim() || row.plan_sport?.trim() || "sport";
    pushTraining(training, row.week_start, row.weekday, withNote(name, row.note));
  }
  for (const row of bath.rows) {
    pushTraining(training, row.week_start, row.weekday, withNote("bad", row.note));
  }

  const moments: DiaryAskMoment[] = [
    ...live,
    ...(gigsRes.data ?? []).map((gig) => ({
      date: gig.event_date,
      label: gigLabel(gig.title, gig.band, gig.venue),
    })),
  ];

  const built = buildDiaryAskBrief({
    through: today,
    notes: notes.rows.map((row) => ({ date: row.local_date, body: row.body })),
    moods: moods.rows.flatMap((row) =>
      isMoodKey(row.mood)
        ? [{ date: row.local_date, mood: row.mood, note: row.note?.trim() || null }]
        : [],
    ),
    work: work.rows.flatMap((row) => {
      if (!isWorkKind(row.work_kind)) return [];
      const note =
        [row.start_note, row.end_note]
          .map((item) => item?.trim() || "")
          .filter(Boolean)
          .join(". ") || null;
      return [{ date: row.local_date, kind: row.work_kind, note }];
    }),
    training,
    moments,
    leave,
    olderRowsOmitted: [notes, moods, work, gym, cardio, sport, bath].some((result) => result.hitCap),
  });

  return { ok: true, brief: built.brief, hasMaterial: built.hasMaterial };
}

async function askGemini(
  question: string,
  brief: string,
): Promise<{ ok: true; question: string; answer: string } | { ok: false; error: string }> {
  const key = geminiApiKey();
  if (!key) return { ok: false, error: GEMINI_KEY_MISSING };

  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: promptFor(question, brief) }] }],
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 900,
      responseMimeType: "application/json",
      responseSchema: ANSWER_SCHEMA,
    },
  });

  let lastError = "Gemini är upptagen just nu. Försök igen om en stund.";
  for (const model of geminiModelsToTry()) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    let posted: { status: number; json: Awaited<ReturnType<typeof postGemini>>["json"] };
    try {
      posted = await postGemini(url, key, body, ASK_TIMEOUT);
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
        error: message ? `Gemini: ${message}` : "Gemini kunde inte svara.",
      };
    }

    const paragraphs = paragraphsFrom(geminiAnswerText(payload));
    if (!paragraphs) {
      lastError = "Gemini svarade i ett format jag inte kunde läsa.";
      continue;
    }
    const answer = paragraphs.join("\n\n");
    if (answer.length > DIARY_ANSWER_MAX) {
      return { ok: true, question, answer: `${answer.slice(0, DIARY_ANSWER_MAX - 1).trimEnd()}…` };
    }
    return { ok: true, question, answer };
  }

  return { ok: false, error: lastError };
}

async function suggestWithGemini(
  brief: string,
  avoid: string[],
): Promise<{ ok: true; question: string } | { ok: false; error: string }> {
  const key = geminiApiKey();
  if (!key) return { ok: false, error: GEMINI_KEY_MISSING };

  const skipped = avoid
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter((item) => item.length >= 2)
    .slice(-8);
  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: suggestPrompt(brief, skipped) }] }],
    generationConfig: {
      temperature: 0.9,
      maxOutputTokens: 160,
      responseMimeType: "application/json",
      responseSchema: SUGGEST_SCHEMA,
    },
  });

  let lastError = "Gemini är upptagen just nu. Försök igen om en stund.";
  for (const model of geminiModelsToTry()) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    let posted: { status: number; json: Awaited<ReturnType<typeof postGemini>>["json"] };
    try {
      posted = await postGemini(url, key, body, ASK_TIMEOUT);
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
        error: message ? `Gemini: ${message}` : "Gemini kunde inte föreslå en fråga.",
      };
    }

    const question = questionFrom(geminiAnswerText(payload), skipped);
    if (!question) {
      lastError = "Gemini gav inget nytt förslag. Försök igen.";
      continue;
    }
    return { ok: true, question };
  }

  return { ok: false, error: lastError };
}

function suggestPrompt(brief: string, avoid: string[]): string {
  const skipped =
    avoid.length > 0
      ? avoid.map((item) => `- ${item}`).join("\n")
      : "- (inga tidigare förslag)";
  return `Du läser en komprimerad dagbok. Föreslå EN fråga personen kan ställa om sin egen tid.
Frågan ska gå att besvara från underlaget och handla om något som faktiskt syns där: en period, en vana, ett skifte, en resa eller ett humör.
Skriv på svenska, som en fråga till sig själv. En mening, högst 140 tecken.
Upprepa inte dessa frågor:
${skipped}
Svara bara med JSON: {"question":"..."}

Underlag:
${brief}`;
}

function questionFrom(raw: string, avoid: string[]): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const text = (parsed as { question?: unknown }).question;
  if (typeof text !== "string") return null;
  const question = cleanDiaryQuestion(text);
  if (!question) return null;
  const normalized = question.toLowerCase();
  if (avoid.some((item) => item.toLowerCase() === normalized)) return null;
  return question;
}

function promptFor(question: string, brief: string): string {
  return `Du svarar på en fråga om en persons egen dagbok.
Skriv på svenska och tilltala läsaren med du, aldrig ni.
Ton: konkret och varm, som någon som har läst dagboken. Inte en coach och inte en rapport.

Frågan:
${question}

Svara i två eller tre korta stycken. Nämn veckor eller datum när underlaget stödjer det.
Om frågan handlar om en period personen inte märkte: peka på en sammanhängande tid där humör, händelser eller anteckningar ser starkare ut än veckorna runt omkring, och säg vad som faktiskt står där.

Regler:
- Hitta inte på händelser, känslor, orsaker eller råd som inte står i underlaget.
- Om underlaget inte räcker, säg det i en mening.
- Underlaget är komprimerat per vecka. Saknas en detalj är den inte nödvändigtvis osann, men du får bara använda det som står.
- Steg, mat och pengar ingår inte. Säg det bara om frågan handlar om dem.
- Inga punktlistor, inga rubriker, inga emojis.
- Svara bara med JSON: {"paragraphs":["stycke"]}

Underlag:
${brief}`;
}

function paragraphsFrom(raw: string): string[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const list = (parsed as { paragraphs?: unknown }).paragraphs;
  if (!Array.isArray(list)) return null;
  const paragraphs = list
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter((item) => item.length > 0)
    .slice(0, 4)
    .map((item) => (item.length > 900 ? `${item.slice(0, 899).trimEnd()}…` : item));
  if (paragraphs.length === 0) return null;
  if (paragraphs.join(" ").length < 12) return null;
  return paragraphs;
}

function savedOn(createdAt: string, today: string): string {
  const date = localISOFromTimestamp(createdAt);
  if (date === today) return "Sparad idag";
  return `Sparad ${formatDayShort(date)}`;
}

function missingTable(message: string): boolean {
  return /diary_questions|schema cache/i.test(message);
}

function withNote(label: string, note: string | null): string {
  const name = label.replace(/\s+/g, " ").trim();
  const extra = note?.replace(/\s+/g, " ").trim();
  if (!extra) return name;
  return `${name} — ${extra}`;
}

function pushTraining(
  list: DiaryAskMoment[],
  weekStart: string,
  weekday: number | null,
  label: string,
) {
  if (weekday == null || weekday < 1 || weekday > 7) return;
  const date = addDaysISO(weekStart, weekday - 1);
  const clean = label.replace(/\s+/g, " ").trim();
  if (!clean) return;
  list.push({ date, label: clean });
}

function gigLabel(title: string, band: string, venue: string | null): string {
  const place = venue?.trim() ? ` på ${venue.trim()}` : "";
  return `spelningen ${title.trim()} med ${band}${place}`;
}

async function eachPage<T>(
  load: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ rows: T[]; error: string | null; hitCap: boolean }> {
  const rows: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE;
    const result = await load(from, from + PAGE - 1);
    if (result.error) return { rows, error: result.error.message, hitCap: false };
    const batch = result.data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE) return { rows, error: null, hitCap: false };
  }
  return { rows, error: null, hitCap: true };
}

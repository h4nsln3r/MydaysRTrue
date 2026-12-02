import "server-only";

import { createHash } from "node:crypto";

import { cardioKindMeta, isCardioKind } from "@/lib/cardio";
import { addDaysISO, formatDayShort, localISOFromTimestamp, parseLocalISO, weekStartISO } from "@/lib/date";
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
import {
  buildPeriodStorySource,
  periodStoryBounds,
  periodStoryLabel,
  periodStoryTitle,
  type PeriodStoryMoment,
  type PeriodStoryScope,
  type PeriodStoryView,
} from "@/lib/period-story";
import { createClient } from "@/lib/supabase/server";
import { isWorkKind } from "@/lib/work";
import { getWorkLogsInRange } from "@/lib/work.server";

const STORY_TIMEOUT = { fetchTimeoutMs: 28_000, curlMaxTimeSec: 55 };

export async function getPeriodStoryView(
  userId: string,
  scope: PeriodStoryScope,
  periodStart: string,
  today: string,
): Promise<PeriodStoryView> {
  const loaded = await loadPeriodStory(userId, scope, periodStart, today);
  if (!loaded.ok) {
    return baseView(scope, periodStart, {
      canWrite: false,
      note: loaded.error,
    });
  }
  return viewFromLoaded(loaded, today);
}

export async function writePeriodStory(
  userId: string,
  scope: PeriodStoryScope,
  periodStart: string,
  today: string,
): Promise<
  { ok: true; body: string; writtenLabel: string } | { ok: false; error: string }
> {
  const loaded = await loadPeriodStory(userId, scope, periodStart, today);
  if (!loaded.ok) return loaded;
  if (loaded.tableMissing) {
    return { ok: false, error: "Sammanställningar är inte kopplade till databasen än." };
  }
  if (!loaded.hasMaterial) {
    return { ok: false, error: "Det finns inget att sammanställa än." };
  }

  const written = await askGemini(scope, loaded.source);
  if (!written.ok) return written;

  const supabase = await createClient();
  const updatedAt = new Date().toISOString();
  const { error } = await supabase.from("period_stories").upsert(
    {
      user_id: userId,
      scope,
      period_start: periodStart,
      body: written.body,
      source_hash: loaded.hash,
      updated_at: updatedAt,
    },
    { onConflict: "user_id,scope,period_start" },
  );
  if (error) {
    return {
      ok: false,
      error: missingTable(error.message)
        ? "Sammanställningar är inte kopplade till databasen än."
        : error.message,
    };
  }

  return {
    ok: true,
    body: written.body,
    writtenLabel: writtenOn(updatedAt, today),
  };
}

interface LoadedStory {
  ok: true;
  scope: PeriodStoryScope;
  periodStart: string;
  source: string;
  hash: string;
  hasMaterial: boolean;
  tableMissing: boolean;
  savedBody: string | null;
  savedHash: string | null;
  savedAt: string | null;
}

async function loadPeriodStory(
  userId: string,
  scope: PeriodStoryScope,
  periodStart: string,
  today: string,
): Promise<LoadedStory | { ok: false; error: string }> {
  const bounds = periodStoryBounds(scope, periodStart);
  if (!bounds) return { ok: false, error: "Ogiltig period." };
  if (bounds.start > today) {
    return { ok: false, error: "Den här perioden har inte börjat än." };
  }

  const through = bounds.end < today ? bounds.end : today;
  const fromWeek = weekStartISO(parseLocalISO(bounds.start));
  const toWeek = weekStartISO(parseLocalISO(through));
  const supabase = await createClient();

  const [
    notesRes,
    moodRes,
    workByDate,
    leave,
    live,
    gigsRes,
    savedRes,
    gymRes,
    gymTemplatesRes,
    cardioRes,
    sportRes,
    bathRes,
  ] = await Promise.all([
    supabase
      .from("journal_entries")
      .select("local_date, body")
      .eq("user_id", userId)
      .gte("local_date", bounds.start)
      .lte("local_date", through),
    supabase
      .from("mood_daily_logs")
      .select("local_date, mood, note")
      .eq("user_id", userId)
      .gte("local_date", bounds.start)
      .lte("local_date", through),
    getWorkLogsInRange(userId, bounds.start, through),
    getLeavePeriodsInRange(userId, bounds.start, through),
    getAttendedLiveMoments(userId, bounds.start, through),
    supabase
      .from("gigs")
      .select("event_date, title, band, venue")
      .eq("user_id", userId)
      .not("played_at", "is", null)
      .is("archived_at", null)
      .gte("event_date", bounds.start)
      .lte("event_date", through),
    supabase
      .from("period_stories")
      .select("body, source_hash, updated_at")
      .eq("user_id", userId)
      .eq("scope", scope)
      .eq("period_start", periodStart)
      .maybeSingle(),
    supabase
      .from("gym_week_placements")
      .select("week_start, weekday, note, template_id")
      .eq("user_id", userId)
      .gte("week_start", fromWeek)
      .lte("week_start", toWeek)
      .not("done_at", "is", null),
    supabase.from("gym_session_templates").select("id, label").eq("user_id", userId),
    supabase
      .from("cardio_week_placements")
      .select("week_start, weekday, note, actual_kind, plan_kind")
      .eq("user_id", userId)
      .gte("week_start", fromWeek)
      .lte("week_start", toWeek)
      .not("done_at", "is", null),
    supabase
      .from("sport_week_placements")
      .select("week_start, weekday, note, actual_sport, plan_sport")
      .eq("user_id", userId)
      .gte("week_start", fromWeek)
      .lte("week_start", toWeek)
      .not("done_at", "is", null),
    supabase
      .from("bathing_week_placements")
      .select("week_start, weekday, note")
      .eq("user_id", userId)
      .gte("week_start", fromWeek)
      .lte("week_start", toWeek)
      .not("done_at", "is", null),
  ]);

  const failed = [notesRes, moodRes, gigsRes, gymRes, gymTemplatesRes, cardioRes, sportRes, bathRes].find(
    (result) => result.error,
  );
  if (failed?.error) return { ok: false, error: failed.error.message };

  if (savedRes.error && !missingTable(savedRes.error.message)) {
    return { ok: false, error: savedRes.error.message };
  }

  const gymLabels = new Map(
    (gymTemplatesRes.data ?? []).map((row) => [row.id, row.label.trim() || "gym"]),
  );
  const training: PeriodStoryMoment[] = [];
  for (const row of gymRes.data ?? []) {
    pushTraining(
      training,
      row.week_start,
      row.weekday,
      withNote(gymLabels.get(row.template_id) ?? "gym", row.note),
      bounds.start,
      through,
    );
  }
  for (const row of cardioRes.data ?? []) {
    const kind = isCardioKind(row.actual_kind)
      ? row.actual_kind
      : isCardioKind(row.plan_kind)
        ? row.plan_kind
        : null;
    pushTraining(
      training,
      row.week_start,
      row.weekday,
      withNote(cardioKindMeta(kind)?.label ?? "cardio", row.note),
      bounds.start,
      through,
    );
  }
  for (const row of sportRes.data ?? []) {
    const name = row.actual_sport?.trim() || row.plan_sport?.trim() || "sport";
    pushTraining(training, row.week_start, row.weekday, withNote(name, row.note), bounds.start, through);
  }
  for (const row of bathRes.data ?? []) {
    pushTraining(training, row.week_start, row.weekday, withNote("bad", row.note), bounds.start, through);
  }

  const moments: PeriodStoryMoment[] = [
    ...live,
    ...(gigsRes.data ?? []).map((gig) => ({
      date: gig.event_date,
      label: gigLabel(gig.title, gig.band, gig.venue),
    })),
  ];

  const built = buildPeriodStorySource({
    scope,
    periodStart: bounds.start,
    periodEnd: bounds.end,
    through,
    notes: (notesRes.data ?? []).map((row) => ({ date: row.local_date, body: row.body })),
    moods: (moodRes.data ?? []).flatMap((row) =>
      isMoodKey(row.mood)
        ? [{ date: row.local_date, mood: row.mood, note: row.note?.trim() || null }]
        : [],
    ),
    work: [...workByDate.values()].flatMap((log) =>
      log.kind && isWorkKind(log.kind)
        ? [
            {
              date: log.localDate,
              kind: log.kind,
              note: [log.startNote, log.endNote]
                .map((note) => note?.trim() || "")
                .filter(Boolean)
                .join(". ") || null,
            },
          ]
        : [],
    ),
    training,
    moments,
    leave,
  });

  const tableMissing = Boolean(savedRes.error && missingTable(savedRes.error.message));
  return {
    ok: true,
    scope,
    periodStart: bounds.start,
    source: built.source,
    hash: hashSource(built.source),
    hasMaterial: built.hasMaterial,
    tableMissing,
    savedBody: savedRes.data?.body ?? null,
    savedHash: savedRes.data?.source_hash ?? null,
    savedAt: savedRes.data?.updated_at ?? null,
  };
}

function viewFromLoaded(loaded: LoadedStory, today: string): PeriodStoryView {
  const stale = Boolean(
    loaded.savedBody && loaded.savedHash && loaded.savedHash !== loaded.hash,
  );
  const blocked = loaded.tableMissing
    ? "Sammanställningar är inte kopplade till databasen än."
    : !loaded.hasMaterial
      ? "Det finns inget i dagboken, humöret eller periodens händelser att sammanställa än."
      : null;
  return baseView(loaded.scope, loaded.periodStart, {
    body: loaded.savedBody,
    writtenLabel: loaded.savedAt ? writtenOn(loaded.savedAt, today) : null,
    stale,
    canWrite: loaded.hasMaterial && !loaded.tableMissing,
    note: blocked,
  });
}

function baseView(
  scope: PeriodStoryScope,
  periodStart: string,
  patch: Partial<Pick<PeriodStoryView, "body" | "writtenLabel" | "stale" | "canWrite" | "note">>,
): PeriodStoryView {
  return {
    scope,
    periodStart,
    title: periodStoryTitle(scope),
    kicker: periodStoryLabel(scope, periodStart),
    body: patch.body ?? null,
    writtenLabel: patch.writtenLabel ?? null,
    stale: patch.stale ?? false,
    canWrite: patch.canWrite ?? false,
    note: patch.note ?? null,
  };
}

function writtenOn(updatedAt: string, today: string): string {
  const date = localISOFromTimestamp(updatedAt);
  const todayDate = today.length > 10 ? localISOFromTimestamp(today) : today;
  if (date === todayDate) return "Skriven idag";
  return `Skriven ${formatDayShort(date)}`;
}

function hashSource(source: string): string {
  return createHash("sha256").update(source).digest("hex");
}

function missingTable(message: string): boolean {
  return /period_stories|schema cache/i.test(message);
}

function withNote(label: string, note: string | null): string {
  const name = label.replace(/\s+/g, " ").trim();
  const extra = note?.replace(/\s+/g, " ").trim();
  if (!extra) return name;
  return `${name} — ${extra}`;
}

function pushTraining(
  list: PeriodStoryMoment[],
  weekStart: string,
  weekday: number | null,
  label: string,
  start: string,
  end: string,
) {
  if (weekday == null || weekday < 1 || weekday > 7) return;
  const date = addDaysISO(weekStart, weekday - 1);
  if (date < start || date > end) return;
  const clean = label.replace(/\s+/g, " ").trim();
  if (!clean) return;
  list.push({ date, label: clean });
}

function gigLabel(title: string, band: string, venue: string | null): string {
  const place = venue?.trim() ? ` på ${venue.trim()}` : "";
  return `spelningen ${title.trim()} med ${band}${place}`;
}

const STORY_SCHEMA = {
  type: "object",
  properties: {
    paragraphs: {
      type: "array",
      items: { type: "string" },
    },
  },
  required: ["paragraphs"],
};

function promptFor(scope: PeriodStoryScope, source: string): string {
  const length =
    scope === "week"
      ? "Skriv två eller tre korta stycken."
      : scope === "month"
        ? "Skriv tre eller fyra korta stycken."
        : "Skriv fyra eller fem korta stycken. Följ året i stora drag, inte varje vecka.";

  return `Du skriver en personlig sammanställning av en period i en dagbok.
Skriv på svenska och tilltala läsaren med du.
Ton: varm och konkret, som en vän som har läst dagboken. Inte en rapport och inte en coach.

${length}

Ta med, utan rubriker:
- vad som hände
- hur du mådde
- hur perioden funkade, till exempel jobb, träning, ork och ledighet
- en sista mening som är en liten insikt, och som följer av underlaget

Regler:
- Hitta inte på händelser, känslor, orsaker eller råd som inte står i underlaget.
- Om underlaget är tunt, säg det kort och håll texten kort.
- Nämn tunga känslor varsamt, utan att förklara varför om det inte står.
- Inga punktlistor, inga rubriker, inga emojis.
- Svara bara med JSON: {"paragraphs":["stycke"]}

Underlag:
${source}`;
}

async function askGemini(
  scope: PeriodStoryScope,
  source: string,
): Promise<{ ok: true; body: string } | { ok: false; error: string }> {
  const key = geminiApiKey();
  if (!key) return { ok: false, error: GEMINI_KEY_MISSING };

  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: promptFor(scope, source) }] }],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: scope === "year" ? 1200 : 700,
      responseMimeType: "application/json",
      responseSchema: STORY_SCHEMA,
    },
  });

  let lastError = "Gemini är upptagen just nu. Försök igen om en stund.";
  for (const model of geminiModelsToTry()) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    let posted: { status: number; json: Awaited<ReturnType<typeof postGemini>>["json"] };
    try {
      posted = await postGemini(url, key, body, STORY_TIMEOUT);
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
        error: message ? `Gemini: ${message}` : "Gemini kunde inte skriva sammanställningen.",
      };
    }

    const paragraphs = paragraphsFrom(geminiAnswerText(payload));
    if (!paragraphs) {
      lastError = "Gemini svarade i ett format jag inte kunde läsa.";
      continue;
    }
    const text = fitBody(paragraphs.join("\n\n"));
    if (!text) {
      lastError = "Gemini gav ingen text.";
      continue;
    }
    return { ok: true, body: text };
  }

  return { ok: false, error: lastError };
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
    .slice(0, 6)
    .map((item) => (item.length > 700 ? `${item.slice(0, 699).trimEnd()}…` : item));
  if (paragraphs.length === 0) return null;
  if (paragraphs.join(" ").length < 40) return null;
  return paragraphs;
}

function fitBody(body: string): string {
  const clean = body.trim();
  if (clean.length <= 4000) return clean;
  return `${clean.slice(0, 3990).trimEnd()}…`;
}

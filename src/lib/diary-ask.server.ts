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
  type DiaryAskMedia,
  type DiaryAskMoment,
  type DiaryAskRating,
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
import { RING_PERSONS } from "@/lib/calls";
import {
  emptyDiaryAskDomains,
  placementDateISO,
  type DiaryAskBill,
  type DiaryAskDomains,
  type DiaryAskFinance,
  type DiaryAskTaskDone,
} from "@/lib/diary-ask-domains";
import { liveMomentLabel } from "@/lib/insights.server";
import { INTAKE_ORDER, type IntakeKind } from "@/lib/intake";
import { getLeavePeriodsInRange } from "@/lib/leave.server";
import {
  isMediaListenVia,
  isMediaOtherKind,
  mediaOtherKindLabel,
  type MediaKind,
} from "@/lib/media";
import { financeTotal, type MonthlyFinanceBalances } from "@/lib/monthly-finance";
import {
  LIVE_EVENT_KIND_LABEL,
  LIVE_EVENT_KINDS,
  liveRatingLabel,
  type LiveEventKind,
} from "@/lib/live-events";
import { isMoodKey } from "@/lib/mood";
import { createClient } from "@/lib/supabase/server";
import { isWorkKind } from "@/lib/work";

const ASK_TIMEOUT = { fetchTimeoutMs: 40_000, curlMaxTimeSec: 55 };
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
    mediaItems,
    mediaLogs,
    gym,
    gymTemplatesRes,
    cardio,
    sport,
    bath,
    meals,
    snacks,
    intake,
    activity,
    weight,
    water,
    habitsRes,
    habitChecks,
    smoke,
    games,
    weeklyTasksRes,
    weeklyDone,
    monthlyTasksRes,
    monthlyDone,
    financeRes,
    restaurantsRes,
    codingRes,
    codingVersions,
    otherMedia,
    trips,
    additions,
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
    eachPage<{
      event_date: string;
      kind: string;
      title: string;
      rating: number | null;
    }>((from, to) =>
      supabase
        .from("live_events")
        .select("event_date, kind, title, rating")
        .eq("user_id", userId)
        .not("attended_at", "is", null)
        .is("archived_at", null)
        .gte("event_date", DIARY_FROM)
        .lte("event_date", today)
        .order("event_date", { ascending: true })
        .range(from, to),
    ),
    supabase
      .from("gigs")
      .select("event_date, title, band, venue, rating")
      .eq("user_id", userId)
      .not("played_at", "is", null)
      .is("archived_at", null)
      .gte("event_date", DIARY_FROM)
      .lte("event_date", today)
      .limit(1000),
    eachPage<{
      id: string;
      year: number;
      kind: string;
      title: string;
      season: number | null;
      note: string | null;
      rating: number | null;
      completed_on: string | null;
    }>((from, to) =>
      supabase
        .from("media_items")
        .select("id, year, kind, title, season, note, rating, completed_on")
        .eq("user_id", userId)
        .is("archived_at", null)
        .gte("year", 2016)
        .lte("year", Number(today.slice(0, 4)))
        .order("year", { ascending: true })
        .order("created_at", { ascending: true })
        .range(from, to),
    ),
    eachPage<{ media_item_id: string; local_date: string }>((from, to) =>
      supabase
        .from("media_daily_logs")
        .select("media_item_id, local_date")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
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
    eachPage<{
      local_date: string;
      meal: string;
      description: string;
      drink_note: string | null;
      rating: number | null;
      calories: number | null;
      protein_g: number | null;
      restaurant_id: string | null;
    }>((from, to) =>
      supabase
        .from("meal_entries")
        .select("local_date, meal, description, drink_note, rating, calories, protein_g, restaurant_id")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    eachPage<{
      local_date: string;
      description: string;
      rating: number | null;
      calories: number | null;
      protein_g: number | null;
    }>((from, to) =>
      supabase
        .from("snack_checks")
        .select("local_date, description, rating, calories, protein_g")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    eachPage<{
      local_date: string;
      kind: string;
      description: string;
      calories: number | null;
      protein_g: number | null;
    }>((from, to) =>
      supabase
        .from("intake_entries")
        .select("local_date, kind, description, calories, protein_g")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    eachPage<{
      local_date: string;
      steps: number | null;
      activity_hours: number | null;
    }>((from, to) =>
      supabase
        .from("daily_activity_logs")
        .select("local_date, steps, activity_hours")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    eachPage<{ local_date: string; weight_kg: number }>((from, to) =>
      supabase
        .from("weight_logs")
        .select("local_date, weight_kg")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    eachPage<{ local_date: string; amount_ml: number; note: string | null }>((from, to) =>
      supabase
        .from("water_logs")
        .select("local_date, amount_ml, note")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    supabase.from("habits").select("id, label").eq("user_id", userId),
    eachPage<{
      habit_id: string;
      local_date: string;
      status: string;
      note: string | null;
    }>((from, to) =>
      supabase
        .from("habit_checks")
        .select("habit_id, local_date, status, note")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    eachPage<{
      local_date: string;
      nicotine_status: string | null;
      cannabis_status: string | null;
    }>((from, to) =>
      supabase
        .from("smoke_free_daily_logs")
        .select("local_date, nicotine_status, cannabis_status")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    eachPage<{
      local_date: string;
      chess_done: boolean;
      duolingo_done: boolean;
      pokemon_go_done: boolean;
    }>((from, to) =>
      supabase
        .from("mobile_game_daily_logs")
        .select("local_date, chess_done, duolingo_done, pokemon_go_done")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    supabase.from("weekly_tasks").select("id, title").eq("user_id", userId),
    eachPage<{
      task_id: string;
      week_start: string;
      weekday: number | null;
      note: string | null;
      shop_location: string | null;
      shop_amount: number | null;
      music_activity: string | null;
      call_person: string | null;
      call_other_name: string | null;
      call_met: boolean;
    }>((from, to) =>
      supabase
        .from("weekly_task_placements")
        .select(
          "task_id, week_start, weekday, note, shop_location, shop_amount, music_activity, call_person, call_other_name, call_met",
        )
        .eq("user_id", userId)
        .gte("week_start", fromWeek)
        .lte("week_start", toWeek)
        .not("done_at", "is", null)
        .order("week_start", { ascending: true })
        .range(from, to),
    ),
    supabase.from("monthly_tasks").select("id, title").eq("user_id", userId),
    eachPage<{
      task_id: string;
      month_start: string;
      note: string | null;
      amount: number | null;
      done_at: string | null;
    }>((from, to) =>
      supabase
        .from("monthly_task_completions")
        .select("task_id, month_start, note, amount, done_at")
        .eq("user_id", userId)
        .not("done_at", "is", null)
        .order("month_start", { ascending: true })
        .range(from, to),
    ),
    supabase
      .from("monthly_finance_snapshots")
      .select("month_start, kort, spar, isk, sbab_spar, avanza, krypto, cash, note")
      .eq("user_id", userId)
      .order("month_start", { ascending: true }),
    supabase.from("meal_restaurants").select("id, name").eq("user_id", userId),
    supabase
      .from("coding_projects")
      .select("id, title, description, status")
      .eq("user_id", userId)
      .is("archived_at", null)
      .order("sort_order", { ascending: true }),
    supabase
      .from("coding_project_versions")
      .select("project_id, version_number, completed_on, note")
      .eq("user_id", userId)
      .order("completed_on", { ascending: true }),
    eachPage<{
      local_date: string;
      kind: string;
      other_label: string | null;
      listen_via: string | null;
      note: string;
    }>((from, to) =>
      supabase
        .from("media_other_logs")
        .select("local_date, kind, other_label, listen_via, note")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    eachPage<{ local_date: string; body: string }>((from, to) =>
      supabase
        .from("trip_day_notes")
        .select("local_date, body")
        .eq("user_id", userId)
        .gte("local_date", DIARY_FROM)
        .lte("local_date", today)
        .order("local_date", { ascending: true })
        .range(from, to),
    ),
    supabase
      .from("period_story_additions")
      .select("period_start, body")
      .eq("user_id", userId)
      .order("period_start", { ascending: true }),
  ]);

  const failed = [
    notes,
    moods,
    work,
    live,
    mediaItems,
    mediaLogs,
    gym,
    cardio,
    sport,
    bath,
    meals,
    snacks,
    intake,
    activity,
    weight,
    water,
    habitChecks,
    smoke,
    games,
    weeklyDone,
    monthlyDone,
    otherMedia,
    trips,
  ].find((result) => result.error);
  if (failed?.error) return { ok: false, error: failed.error };
  if (gigsRes.error) return { ok: false, error: gigsRes.error.message };
  if (gymTemplatesRes.error) return { ok: false, error: gymTemplatesRes.error.message };
  if (habitsRes.error) return { ok: false, error: habitsRes.error.message };
  if (weeklyTasksRes.error) return { ok: false, error: weeklyTasksRes.error.message };
  if (monthlyTasksRes.error) return { ok: false, error: monthlyTasksRes.error.message };
  if (financeRes.error) return { ok: false, error: financeRes.error.message };
  if (restaurantsRes.error) return { ok: false, error: restaurantsRes.error.message };
  if (codingRes.error) return { ok: false, error: codingRes.error.message };
  if (codingVersions.error) return { ok: false, error: codingVersions.error.message };
  if (additions.error && !/period_story_additions|schema cache/i.test(additions.error.message)) {
    return { ok: false, error: additions.error.message };
  }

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

  const lastMediaDate = new Map<string, string>();
  for (const row of mediaLogs.rows) {
    const prev = lastMediaDate.get(row.media_item_id);
    if (!prev || row.local_date > prev) lastMediaDate.set(row.media_item_id, row.local_date);
  }

  const media: DiaryAskMedia[] = mediaItems.rows.flatMap((row) => {
    if (!isMediaKind(row.kind)) return [];
    const title = row.title.trim();
    if (!title) return [];
    return [
      {
        date: row.completed_on ?? lastMediaDate.get(row.id) ?? null,
        year: row.year,
        kind: row.kind,
        title,
        season: row.kind === "series" ? row.season : null,
        rating: row.rating,
        note: row.note?.trim() || null,
      },
    ];
  });

  const ratings: DiaryAskRating[] = [];
  const moments: DiaryAskMoment[] = [];
  for (const row of live.rows) {
    if (!isLiveKind(row.kind)) continue;
    const title = row.title.trim();
    if (!title) continue;
    const ratingLabel = liveRatingLabel(row.rating);
    moments.push({
      date: row.event_date,
      label: ratingLabel
        ? `${liveMomentLabel(row.kind, title)} ${ratingLabel}`
        : liveMomentLabel(row.kind, title),
    });
    if (row.rating != null) {
      ratings.push({
        date: row.event_date,
        year: Number(row.event_date.slice(0, 4)),
        kindLabel: LIVE_EVENT_KIND_LABEL[row.kind].toLowerCase(),
        title,
        rating: row.rating,
        media: row.kind === "cinema",
      });
    }
  }
  for (const gig of gigsRes.data ?? []) {
    const ratingLabel = gig.rating != null ? `${gig.rating}/10` : null;
    moments.push({
      date: gig.event_date,
      label: ratingLabel
        ? `${gigLabel(gig.title, gig.band, gig.venue)} ${ratingLabel}`
        : gigLabel(gig.title, gig.band, gig.venue),
    });
    if (gig.rating != null) {
      ratings.push({
        date: gig.event_date,
        year: Number(gig.event_date.slice(0, 4)),
        kindLabel: "spelning",
        title: `${gig.title.trim()} med ${gig.band}`,
        rating: gig.rating,
        media: false,
      });
    }
  }

  const domains = buildDomains({
    today,
    meals: meals.rows,
    snacks: snacks.rows,
    intake: intake.rows,
    activity: activity.rows,
    weight: weight.rows,
    water: water.rows,
    habits: habitsRes.data ?? [],
    habitChecks: habitChecks.rows,
    smoke: smoke.rows,
    games: games.rows,
    weeklyTasks: weeklyTasksRes.data ?? [],
    weeklyDone: weeklyDone.rows,
    monthlyTasks: monthlyTasksRes.data ?? [],
    monthlyDone: monthlyDone.rows,
    finance: financeRes.data ?? [],
    restaurants: restaurantsRes.data ?? [],
    coding: codingRes.data ?? [],
    codingVersions: codingVersions.data ?? [],
    otherMedia: otherMedia.rows,
    trips: trips.rows,
    additions: additions.error ? [] : (additions.data ?? []),
  });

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
    media,
    ratings,
    domains,
    leave,
    olderRowsOmitted: [
      notes,
      moods,
      work,
      live,
      mediaItems,
      mediaLogs,
      gym,
      cardio,
      sport,
      bath,
      meals,
      snacks,
      intake,
      activity,
      weight,
      water,
      habitChecks,
      smoke,
      games,
      weeklyDone,
      monthlyDone,
      otherMedia,
      trips,
    ].some((result) => result.hitCap),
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
  return `Du läser en persons loggar. Föreslå EN fråga personen kan ställa om sitt eget liv.
Frågan ska gå att besvara från underlaget och handla om något som faktiskt syns där: en period, en vana, ett skifte, en resa, ett humör, mat, träning, media, uppgifter eller pengar.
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
  return `Du svarar på en fråga om en persons egna loggar.
Skriv på svenska och tilltala läsaren med du, aldrig ni.
Ton: konkret och varm, som någon som har läst allt som finns sparat. Inte en coach och inte en rapport.

Frågan:
${question}

Svara i två eller tre korta stycken. Nämn veckor eller datum när underlaget stödjer det.
Om frågan handlar om en period personen inte märkte: peka på en sammanhängande tid där humör, händelser eller anteckningar ser starkare ut än veckorna runt omkring, och säg vad som faktiskt står där.

Regler:
- Hitta inte på händelser, känslor, orsaker eller råd som inte står i underlaget.
- Om underlaget inte räcker, säg det i en mening.
- Underlaget är komprimerat. Saknas en detalj är den inte nödvändigtvis osann, men du får bara använda det som står.
- Betyg 1–10 på film, bok, serie, bio, live och spelningar står under Betyg. Använd dem när frågan handlar om betyg eller vad som varit bäst.
- Mat, steg, vikt, vatten, vanor, uppgifter och pengar står i egna avsnitt. Använd dem när frågan handlar om dem.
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

function isMediaKind(value: string): value is MediaKind {
  return value === "book" || value === "series" || value === "movie";
}

function isLiveKind(value: string): value is LiveEventKind {
  return (LIVE_EVENT_KINDS as readonly string[]).includes(value);
}

function buildDomains(input: {
  today: string;
  meals: {
    local_date: string;
    meal: string;
    description: string;
    drink_note: string | null;
    rating: number | null;
    calories: number | null;
    protein_g: number | null;
    restaurant_id: string | null;
  }[];
  snacks: {
    local_date: string;
    description: string;
    rating: number | null;
    calories: number | null;
    protein_g: number | null;
  }[];
  intake: {
    local_date: string;
    kind: string;
    description: string;
    calories: number | null;
    protein_g: number | null;
  }[];
  activity: { local_date: string; steps: number | null; activity_hours: number | null }[];
  weight: { local_date: string; weight_kg: number }[];
  water: { local_date: string; amount_ml: number; note: string | null }[];
  habits: { id: string; label: string }[];
  habitChecks: { habit_id: string; local_date: string; status: string; note: string | null }[];
  smoke: {
    local_date: string;
    nicotine_status: string | null;
    cannabis_status: string | null;
  }[];
  games: {
    local_date: string;
    chess_done: boolean;
    duolingo_done: boolean;
    pokemon_go_done: boolean;
  }[];
  weeklyTasks: { id: string; title: string }[];
  weeklyDone: {
    task_id: string;
    week_start: string;
    weekday: number | null;
    note: string | null;
    shop_location: string | null;
    shop_amount: number | null;
    music_activity: string | null;
    call_person: string | null;
    call_other_name: string | null;
    call_met: boolean;
  }[];
  monthlyTasks: { id: string; title: string }[];
  monthlyDone: {
    task_id: string;
    month_start: string;
    note: string | null;
    amount: number | null;
    done_at: string | null;
  }[];
  finance: {
    month_start: string;
    kort: number | null;
    spar: number | null;
    isk: number | null;
    sbab_spar: number | null;
    avanza: number | null;
    krypto: number | null;
    cash: number | null;
    note: string | null;
  }[];
  restaurants: { id: string; name: string }[];
  coding: { id: string; title: string; description: string | null; status: string }[];
  codingVersions: {
    project_id: string;
    version_number: number;
    completed_on: string;
    note: string | null;
  }[];
  otherMedia: {
    local_date: string;
    kind: string;
    other_label: string | null;
    listen_via: string | null;
    note: string;
  }[];
  trips: { local_date: string; body: string }[];
  additions: { period_start: string; body: string }[];
}): DiaryAskDomains {
  const domains = emptyDiaryAskDomains();
  const restaurants = new Map(input.restaurants.map((row) => [row.id, row.name.trim()]));
  const habitLabels = new Map(input.habits.map((row) => [row.id, row.label.trim() || "vana"]));
  const weeklyTitles = new Map(input.weeklyTasks.map((row) => [row.id, row.title.trim() || "uppgift"]));
  const monthlyTitles = new Map(
    input.monthlyTasks.map((row) => [row.id, row.title.trim() || "månadsuppgift"]),
  );
  const ringLabels = new Map(RING_PERSONS.map((person) => [person.key, person.label]));

  for (const row of input.meals) {
    if (row.meal !== "breakfast" && row.meal !== "lunch" && row.meal !== "dinner") continue;
    domains.meals.push({
      date: row.local_date,
      meal: row.meal,
      description: row.description,
      rating: row.rating,
      calories: numOrNull(row.calories),
      proteinG: numOrNull(row.protein_g),
      restaurant: row.restaurant_id ? restaurants.get(row.restaurant_id) ?? null : null,
      drinkNote: row.drink_note?.trim() || null,
    });
  }
  for (const row of input.snacks) {
    if (!row.description.trim() && row.rating == null && row.calories == null) continue;
    domains.snacks.push({
      date: row.local_date,
      description: row.description,
      rating: row.rating,
      calories: numOrNull(row.calories),
      proteinG: numOrNull(row.protein_g),
    });
  }
  for (const row of input.intake) {
    if (!isIntakeKind(row.kind)) continue;
    domains.intake.push({
      date: row.local_date,
      kind: row.kind,
      description: row.description,
      calories: numOrNull(row.calories),
      proteinG: numOrNull(row.protein_g),
    });
  }
  for (const row of input.activity) {
    if (row.steps == null && row.activity_hours == null) continue;
    domains.activity.push({
      date: row.local_date,
      steps: row.steps,
      activityHours: numOrNull(row.activity_hours),
    });
  }
  for (const row of input.weight) {
    const kg = numOrNull(row.weight_kg);
    if (kg == null) continue;
    domains.weight.push({ date: row.local_date, kg });
  }

  const waterByDate = new Map<string, { ml: number; notes: string[] }>();
  for (const row of input.water) {
    const current = waterByDate.get(row.local_date) ?? { ml: 0, notes: [] };
    current.ml += row.amount_ml;
    const note = row.note?.trim();
    if (note) current.notes.push(note);
    waterByDate.set(row.local_date, current);
  }
  for (const [date, row] of waterByDate) {
    domains.water.push({ date, ml: row.ml, notes: row.notes });
  }

  for (const row of input.habitChecks) {
    if (row.status !== "yes" && row.status !== "half" && row.status !== "no") continue;
    domains.habits.push({
      date: row.local_date,
      label: habitLabels.get(row.habit_id) ?? "vana",
      status: row.status,
      note: row.note?.trim() || null,
    });
  }
  for (const row of input.smoke) {
    domains.smoke.push({
      date: row.local_date,
      nicotine: smokeStatus(row.nicotine_status),
      cannabis: smokeStatus(row.cannabis_status),
    });
  }
  for (const row of input.games) {
    if (!row.chess_done && !row.duolingo_done && !row.pokemon_go_done) continue;
    domains.games.push({
      date: row.local_date,
      chess: row.chess_done,
      duolingo: row.duolingo_done,
      pokemon: row.pokemon_go_done,
    });
  }

  const tasks: DiaryAskTaskDone[] = [];
  for (const row of input.weeklyDone) {
    const date = placementDateISO(row.week_start, row.weekday);
    if (date > input.today) continue;
    const extras = [
      row.shop_location?.trim() || "",
      row.music_activity?.trim() || "",
      callExtra(row.call_person, row.call_other_name, row.call_met, ringLabels),
    ].filter(Boolean);
    tasks.push({
      date,
      title: weeklyTitles.get(row.task_id) ?? "uppgift",
      note: row.note?.trim() || null,
      amountKr: numOrNull(row.shop_amount),
      extra: extras.join(" · ") || null,
    });
  }
  domains.tasks.push(...tasks);

  const bills: DiaryAskBill[] = [];
  for (const row of input.monthlyDone) {
    if (!row.done_at) continue;
    bills.push({
      monthStart: row.month_start,
      title: monthlyTitles.get(row.task_id) ?? "månadsuppgift",
      amountKr: numOrNull(row.amount),
      note: row.note?.trim() || null,
    });
  }
  domains.bills.push(...bills);

  const finance: DiaryAskFinance[] = [];
  for (const row of input.finance) {
    const balances: MonthlyFinanceBalances = {
      kort: numOrNull(row.kort),
      spar: numOrNull(row.spar),
      isk: numOrNull(row.isk),
      sbab_spar: numOrNull(row.sbab_spar),
      avanza: numOrNull(row.avanza),
      krypto: numOrNull(row.krypto),
      cash: numOrNull(row.cash),
    };
    const parts = [
      balances.kort != null ? `kort ${Math.round(balances.kort)}` : "",
      balances.spar != null ? `spar ${Math.round(balances.spar)}` : "",
      balances.isk != null ? `ISK ${Math.round(balances.isk)}` : "",
      balances.sbab_spar != null ? `SBAB ${Math.round(balances.sbab_spar)}` : "",
      balances.avanza != null ? `Avanza ${Math.round(balances.avanza)}` : "",
      balances.krypto != null ? `krypto ${Math.round(balances.krypto)}` : "",
      balances.cash != null ? `cash ${Math.round(balances.cash)}` : "",
    ].filter(Boolean);
    finance.push({
      monthStart: row.month_start,
      totalKr: financeTotal(balances),
      parts: parts.join(", "),
      note: row.note?.trim() || null,
    });
  }
  domains.finance.push(...finance);

  const versionsByProject = new Map<string, string[]>();
  for (const row of input.codingVersions) {
    if (row.completed_on > input.today) continue;
    const list = versionsByProject.get(row.project_id) ?? [];
    list.push(
      `v${row.version_number} ${row.completed_on}` + (row.note?.trim() ? ` ${row.note.trim()}` : ""),
    );
    versionsByProject.set(row.project_id, list);
  }
  for (const row of input.coding) {
    domains.coding.push({
      title: row.title.trim() || "projekt",
      status: row.status === "done" ? "klart" : "pågår",
      description: row.description?.trim() || null,
      versions: versionsByProject.get(row.id) ?? [],
    });
  }

  for (const row of input.otherMedia) {
    if (!isMediaOtherKind(row.kind)) continue;
    domains.otherMedia.push({
      date: row.local_date,
      label: mediaOtherKindLabel({
        kind: row.kind,
        otherLabel: row.other_label,
        listenVia: row.listen_via && isMediaListenVia(row.listen_via) ? row.listen_via : null,
      }),
      note: row.note,
    });
  }
  for (const row of input.trips) {
    const body = row.body.trim();
    if (!body) continue;
    domains.trips.push({ date: row.local_date, body });
  }
  for (const row of input.additions) {
    const body = row.body.trim();
    if (!body) continue;
    domains.additions.push({ date: row.period_start, body });
  }

  return domains;
}

function callExtra(
  person: string | null,
  otherName: string | null,
  met: boolean,
  labels: Map<string, string>,
): string {
  if (!person) return "";
  const who =
    person === "ovrigt" && otherName?.trim()
      ? otherName.trim()
      : (labels.get(person) ?? person);
  return met ? `ringde ${who}, träffades` : `ringde ${who}`;
}

function isIntakeKind(value: string): value is IntakeKind {
  return (INTAKE_ORDER as readonly string[]).includes(value);
}

function smokeStatus(value: string | null): "yes" | "half" | "no" | null {
  if (value === "yes" || value === "half" || value === "no") return value;
  return null;
}

function numOrNull(value: number | string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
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

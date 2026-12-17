"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  MEDIA_RATING_MAX,
  MEDIA_RATING_MIN,
  MEDIA_SEASON_MAX,
  MEDIA_SEASON_MIN,
  isMediaCompleted,
  isMediaListenVia,
  isMediaOtherKind,
  yearFromLocalISO,
  type MediaKind,
  type MediaListenVia,
  type MediaOtherKind,
} from "@/lib/media";

export interface ActionResult {
  ok: boolean;
  error?: string;
}

export interface SaveMediaDailyLogResult extends ActionResult {
  justCompleted?: boolean;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const MEDIA_NOTE_MAX = 280;
const MEDIA_CREDIT_MAX = 120;
const MEDIA_OTHER_LABEL_MAX = 80;

function parseMediaNote(
  value: string | undefined,
): { ok: true; note: string | null } | { ok: false; error: string } {
  const trimmed = value?.trim() ?? "";
  if (trimmed.length > MEDIA_NOTE_MAX) {
    return { ok: false, error: "Håll kommentaren under 280 tecken." };
  }
  return { ok: true, note: trimmed || null };
}

function parseMediaCredit(
  value: string | undefined,
): { ok: true; credit: string | null } | { ok: false; error: string } {
  const trimmed = value?.trim() ?? "";
  if (trimmed.length > MEDIA_CREDIT_MAX) {
    return { ok: false, error: "Håll namnet under 120 tecken." };
  }
  return { ok: true, credit: trimmed || null };
}

function parseMediaRating(
  value: number | null | undefined,
): { ok: true; rating: number | null } | { ok: false; error: string } {
  if (value == null) return { ok: true, rating: null };
  if (
    !Number.isInteger(value) ||
    value < MEDIA_RATING_MIN ||
    value > MEDIA_RATING_MAX
  ) {
    return { ok: false, error: "Betyget måste vara 1–10." };
  }
  return { ok: true, rating: value };
}

function parseMediaSeason(
  kind: MediaKind,
  value: number | null | undefined,
): { ok: true; season: number | null } | { ok: false; error: string } {
  if (kind !== "series") return { ok: true, season: null };
  if (
    value == null ||
    !Number.isInteger(value) ||
    value < MEDIA_SEASON_MIN ||
    value > MEDIA_SEASON_MAX
  ) {
    return { ok: false, error: "Ange vilken säsong du tittar på." };
  }
  return { ok: true, season: value };
}

function parseMediaCompletedOn(
  value: string | null | undefined,
): { ok: true; date: string | null } | { ok: false; error: string } {
  if (value == null || value.trim() === "") return { ok: true, date: null };
  const trimmed = value.trim();
  if (!ISO_DATE_RE.test(trimmed)) {
    return { ok: false, error: "Ange ett giltigt datum." };
  }
  const [y, m, d] = trimmed.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return { ok: false, error: "Ange ett giltigt datum." };
  }
  if (y < 1970 || y > 2100) {
    return { ok: false, error: "Datumet känns orimligt." };
  }
  return { ok: true, date: trimmed };
}

export interface CreateMediaItemResult extends ActionResult {
  id?: string;
}

export async function createMediaItemAction(input: {
  year: number;
  kind: MediaKind;
  title: string;
  author?: string;
  director?: string;
  actors?: string;
  season?: number | null;
  totalLength?: number | null;
}): Promise<CreateMediaItemResult> {
  const title = input.title.trim();
  if (!title) return { ok: false, error: "Skriv en titel." };
  if (!Number.isInteger(input.year) || input.year < 1970 || input.year > 2100) {
    return { ok: false, error: "Ogiltigt år." };
  }

  if (input.kind === "book" || input.kind === "series") {
    const len = input.totalLength;
    if (len == null || !Number.isInteger(len) || len < 1 || len > 50_000) {
      return {
        ok: false,
        error:
          input.kind === "book"
            ? "Ange antal sidor."
            : "Ange antal avsnitt.",
      };
    }
  }

  const authorResult =
    input.kind === "book"
      ? parseMediaCredit(input.author)
      : { ok: true as const, credit: null };
  if (!authorResult.ok) return authorResult;

  const directorResult =
    input.kind === "movie"
      ? parseMediaCredit(input.director)
      : { ok: true as const, credit: null };
  if (!directorResult.ok) return directorResult;

  const actorsResult =
    input.kind === "movie"
      ? parseMediaCredit(input.actors)
      : { ok: true as const, credit: null };
  if (!actorsResult.ok) return actorsResult;

  const seasonResult = parseMediaSeason(input.kind, input.season);
  if (!seasonResult.ok) return seasonResult;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: last } = await supabase
    .from("media_items")
    .select("sort_order")
    .eq("user_id", user.id)
    .eq("year", input.year)
    .is("archived_at", null)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await supabase
    .from("media_items")
    .insert({
      user_id: user.id,
      year: input.year,
      kind: input.kind,
      title,
      author: authorResult.credit,
      director: directorResult.credit,
      actors: actorsResult.credit,
      note: null,
      rating: null,
      season: seasonResult.season,
      total_length:
        input.kind === "movie" ? null : (input.totalLength ?? null),
      sort_order: (last?.sort_order ?? -1) + 1,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  revalidatePath("/year", "page");
  return { ok: true, id: data.id };
}

export async function updateMediaItemAction(input: {
  id: string;
  title: string;
  author?: string;
  director?: string;
  actors?: string;
  note?: string;
  rating?: number | null;
  season?: number | null;
  totalLength?: number | null;
  completedOn?: string | null;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar id." };

  const title = input.title.trim();
  if (!title) return { ok: false, error: "Skriv en titel." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: existing } = await supabase
    .from("media_items")
    .select("id, kind, total_length")
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("archived_at", null)
    .maybeSingle();
  if (!existing) return { ok: false, error: "Hittade inte titeln." };

  const noteResult = parseMediaNote(input.note);
  if (!noteResult.ok) return noteResult;

  const authorResult =
    existing.kind === "book"
      ? parseMediaCredit(input.author)
      : { ok: true as const, credit: null };
  if (!authorResult.ok) return authorResult;

  const directorResult =
    existing.kind === "movie"
      ? parseMediaCredit(input.director)
      : { ok: true as const, credit: null };
  if (!directorResult.ok) return directorResult;

  const actorsResult =
    existing.kind === "movie"
      ? parseMediaCredit(input.actors)
      : { ok: true as const, credit: null };
  if (!actorsResult.ok) return actorsResult;

  const seasonResult = parseMediaSeason(existing.kind as MediaKind, input.season);
  if (!seasonResult.ok) return seasonResult;

  const ratingResult = parseMediaRating(input.rating);
  if (!ratingResult.ok) return ratingResult;

  const completedOnResult =
    input.completedOn === undefined
      ? null
      : parseMediaCompletedOn(input.completedOn);
  if (completedOnResult && !completedOnResult.ok) return completedOnResult;

  let totalLength: number | null = null;
  if (existing.kind === "book" || existing.kind === "series") {
    const len = input.totalLength;
    if (len == null || !Number.isInteger(len) || len < 1 || len > 50_000) {
      return {
        ok: false,
        error:
          existing.kind === "book"
            ? "Ange antal sidor."
            : "Ange antal avsnitt.",
      };
    }
    totalLength = len;

    const { data: maxLog } = await supabase
      .from("media_daily_logs")
      .select("position")
      .eq("user_id", user.id)
      .eq("media_item_id", input.id)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (maxLog && maxLog.position > totalLength) {
      return {
        ok: false,
        error:
          existing.kind === "book"
            ? "Antal sidor kan inte vara lägre än din högsta loggade sida."
            : "Antal avsnitt kan inte vara lägre än ditt högsta loggade avsnitt.",
      };
    }
  }

  const { error } = await supabase
    .from("media_items")
    .update({
      title,
      author: authorResult.credit,
      director: directorResult.credit,
      actors: actorsResult.credit,
      note: noteResult.note,
      rating: ratingResult.rating,
      season: seasonResult.season,
      total_length: totalLength,
      ...(completedOnResult ? { completed_on: completedOnResult.date } : {}),
    })
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("archived_at", null);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  revalidatePath("/year", "page");
  return { ok: true };
}

export async function updateMediaItemReviewAction(input: {
  id: string;
  note?: string;
  rating?: number | null;
  completedOn?: string | null;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar id." };

  const noteResult = parseMediaNote(input.note);
  if (!noteResult.ok) return noteResult;

  const ratingResult = parseMediaRating(input.rating);
  if (!ratingResult.ok) return ratingResult;

  const completedOnResult =
    input.completedOn === undefined
      ? null
      : parseMediaCompletedOn(input.completedOn);
  if (completedOnResult && !completedOnResult.ok) return completedOnResult;
  if (completedOnResult && completedOnResult.date == null) {
    return { ok: false, error: "Ange när det blev klart." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: existing } = await supabase
    .from("media_items")
    .select("id, kind")
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("archived_at", null)
    .maybeSingle();
  if (!existing) return { ok: false, error: "Hittade inte titeln." };

  if (
    (existing.kind === "series" || existing.kind === "movie") &&
    ratingResult.rating == null
  ) {
    return {
      ok: false,
      error: "Välj ett betyg för att markera som klar.",
    };
  }

  const { error } = await supabase
    .from("media_items")
    .update({
      note: noteResult.note,
      rating: ratingResult.rating,
      ...(completedOnResult ? { completed_on: completedOnResult.date } : {}),
    })
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("archived_at", null);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  revalidatePath("/year", "page");
  revalidatePath("/week", "page");
  return { ok: true };
}

export async function updateMediaItemRatingAction(input: {
  id: string;
  rating: number | null;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar id." };

  const ratingResult = parseMediaRating(input.rating);
  if (!ratingResult.ok) return ratingResult;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { error } = await supabase
    .from("media_items")
    .update({ rating: ratingResult.rating })
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("archived_at", null);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  revalidatePath("/year", "page");
  return { ok: true };
}

export async function archiveMediaItemAction(id: string): Promise<ActionResult> {
  if (!id) return { ok: false, error: "Saknar id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { error } = await supabase
    .from("media_items")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  revalidatePath("/year", "page");
  return { ok: true };
}

export async function saveMediaDailyLogAction(input: {
  localDate: string;
  mediaItemId: string;
  position: number;
  didConsume: boolean;
}): Promise<SaveMediaDailyLogResult> {
  if (!ISO_DATE_RE.test(input.localDate)) {
    return { ok: false, error: "Ogiltigt datum." };
  }
  if (!input.mediaItemId) {
    return { ok: false, error: "Välj vad du läser eller tittar på." };
  }
  if (
    !Number.isInteger(input.position) ||
    input.position < 0 ||
    input.position > 50_000
  ) {
    return { ok: false, error: "Ogiltig position." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const year = yearFromLocalISO(input.localDate);
  const { data: item } = await supabase
    .from("media_items")
    .select("id, kind, total_length, rating, completed_on")
    .eq("id", input.mediaItemId)
    .eq("user_id", user.id)
    .eq("year", year)
    .is("archived_at", null)
    .maybeSingle();
  if (!item) {
    return { ok: false, error: "Hittade inte titeln det här året." };
  }

  const { data: prevLogs } = await supabase
    .from("media_daily_logs")
    .select("position")
    .eq("user_id", user.id)
    .eq("media_item_id", input.mediaItemId);

  const prevBestPosition = Math.max(
    0,
    ...(prevLogs ?? []).map((row) => row.position),
  );
  const wasComplete = isMediaCompleted({
    id: item.id,
    year,
    kind: item.kind as MediaKind,
    title: "",
    author: null,
    director: null,
    actors: null,
    note: null,
    rating: item.rating,
    season: null,
    totalLength: item.total_length,
    sortOrder: 0,
    bestPosition: prevBestPosition,
    completed: false,
    lastActivityDate: null,
    completedOn: item.completed_on,
  });

  let position = input.position;
  let didConsume = input.didConsume;

  if (item.kind === "movie") {
    position = didConsume ? 1 : 0;
    didConsume = input.didConsume;
  } else if (
    item.total_length != null &&
    position > item.total_length
  ) {
    return { ok: false, error: "Positionen kan inte överstiga totalen." };
  }

  const { error } = await supabase.from("media_daily_logs").upsert(
    {
      user_id: user.id,
      media_item_id: input.mediaItemId,
      local_date: input.localDate,
      position,
      did_consume: didConsume,
    },
    { onConflict: "user_id,local_date,media_item_id" },
  );
  if (error) return { ok: false, error: error.message };

  const newBestPosition = Math.max(prevBestPosition, position);
  const justCompleted = !wasComplete && isMediaCompleted({
    id: item.id,
    year,
    kind: item.kind as MediaKind,
    title: "",
    author: null,
    director: null,
    actors: null,
    note: null,
    rating: item.rating,
    season: null,
    totalLength: item.total_length,
    sortOrder: 0,
    bestPosition: newBestPosition,
    completed: false,
    lastActivityDate: null,
    completedOn: item.completed_on,
  });

  if (justCompleted) {
    await supabase
      .from("media_items")
      .update({ completed_on: input.localDate })
      .eq("id", input.mediaItemId)
      .eq("user_id", user.id)
      .is("completed_on", null);
  }

  revalidatePath("/", "layout");
  revalidatePath("/year", "page");
  revalidatePath("/week", "page");
  return { ok: true, justCompleted };
}

export async function clearMediaDailyLogAction(
  localDate: string,
  mediaItemId?: string,
): Promise<ActionResult> {
  if (!ISO_DATE_RE.test(localDate)) {
    return { ok: false, error: "Ogiltigt datum." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  let query = supabase
    .from("media_daily_logs")
    .delete()
    .eq("user_id", user.id)
    .eq("local_date", localDate);

  if (mediaItemId) {
    query = query.eq("media_item_id", mediaItemId);
  }

  const { error } = await query;
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  revalidatePath("/year", "page");
  revalidatePath("/month", "page");
  return { ok: true };
}

export async function saveMediaOtherLogAction(input: {
  localDate: string;
  kind: MediaOtherKind;
  otherLabel?: string;
  note: string;
  listenVia?: MediaListenVia;
}): Promise<ActionResult> {
  if (!ISO_DATE_RE.test(input.localDate)) {
    return { ok: false, error: "Ogiltigt datum." };
  }
  if (!isMediaOtherKind(input.kind)) {
    return { ok: false, error: "Välj vad det var." };
  }

  const note = input.note.trim();
  if (!note) {
    return {
      ok: false,
      error:
        input.kind === "music"
          ? "Skriv vad du lyssnade på."
          : "Skriv vad du läste eller tittade på.",
    };
  }
  if (note.length > MEDIA_NOTE_MAX) {
    return { ok: false, error: "Håll kommentaren under 280 tecken." };
  }

  let otherLabel: string | null = null;
  if (input.kind === "other") {
    otherLabel = input.otherLabel?.trim() ?? "";
    if (!otherLabel) return { ok: false, error: "Skriv vad det är." };
    if (otherLabel.length > MEDIA_OTHER_LABEL_MAX) {
      return { ok: false, error: "Håll typen under 80 tecken." };
    }
  }

  let listenVia: MediaListenVia | null = null;
  if (input.kind === "music") {
    if (!input.listenVia || !isMediaListenVia(input.listenVia)) {
      return {
        ok: false,
        error: "Välj om du lyssnade, såg det på TV eller var där live.",
      };
    }
    listenVia = input.listenVia;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  let liveEventId: string | null = null;
  if (listenVia === "live") {
    const year = yearFromLocalISO(input.localDate);
    const { data: last } = await supabase
      .from("live_events")
      .select("sort_order")
      .eq("user_id", user.id)
      .eq("year", year)
      .is("archived_at", null)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data: created, error: liveError } = await supabase
      .from("live_events")
      .insert({
        user_id: user.id,
        year,
        kind: "concert",
        title: note.slice(0, 120),
        event_date: input.localDate,
        attended_at: new Date().toISOString(),
        sort_order: (last?.sort_order ?? -1) + 1,
      })
      .select("id")
      .single();
    if (liveError || !created) {
      return {
        ok: false,
        error: liveError?.message ?? "Kunde inte lägga in konserten i Live.",
      };
    }
    liveEventId = created.id;
  }

  const { error } = await supabase.from("media_other_logs").insert({
    user_id: user.id,
    local_date: input.localDate,
    kind: input.kind,
    other_label: otherLabel,
    listen_via: listenVia,
    live_event_id: liveEventId,
    note,
  });
  if (error) {
    if (liveEventId) {
      await supabase
        .from("live_events")
        .delete()
        .eq("id", liveEventId)
        .eq("user_id", user.id);
    }
    return { ok: false, error: error.message };
  }

  revalidatePath("/", "layout");
  revalidatePath("/week", "page");
  revalidatePath("/month", "page");
  revalidatePath("/year", "page");
  return { ok: true };
}

export async function clearMediaOtherLogAction(id: string): Promise<ActionResult> {
  if (!id) return { ok: false, error: "Saknar id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: existing } = await supabase
    .from("media_other_logs")
    .select("live_event_id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (existing?.live_event_id) {
    const { error } = await supabase
      .from("live_events")
      .delete()
      .eq("id", existing.live_event_id)
      .eq("user_id", user.id);
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase
      .from("media_other_logs")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);
    if (error) return { ok: false, error: error.message };
  }

  revalidatePath("/", "layout");
  revalidatePath("/week", "page");
  revalidatePath("/month", "page");
  revalidatePath("/year", "page");
  return { ok: true };
}

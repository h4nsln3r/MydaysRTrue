"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { addDaysISO, diffDaysISO, isLocalISODate, isoWeekdayFromLocalISO, parseLocalISO, todayLocalISO, weekStartISO } from "@/lib/date";
import { dateInMonth, monthStartFromDate, weeksInMonth } from "@/lib/monthly-bills";
import { shiftMonthStartISO } from "@/lib/month-plan-horizon";
import {
  EDITABLE_FINANCE_KEYS,
  financeTotal,
  lfTotal,
  parseShopAmountExpr,
  type MonthlyFinanceBalances,
} from "@/lib/monthly-finance";
import type { Database } from "@/lib/supabase/database.types";
import {
  isCodingWeeklyTaskKey,
  parseCodingActivity,
  isGameWeeklyTaskKey,
  isHomeProjectWeeklyTaskKey,
  isMusicWeeklyTaskKey,
  isHexColor,
  isKnownMusicBand,
  isMonthlyTaskRepeatable,
  isWeeklyTaskRepeatable,
  parseFestOccasion,
  formatLaundryBookingNote,
  parseLaundryBookTime,
  MUSIC_ACTIVITY_LABEL,
  composeMusicSessionNote,
  musicActivityCreatesGig,
  musicActivityCreatesLiveEvent,
  musicActivityHasTodos,
  musicActivityNeedsBand,
  musicLogKindFromActivity,
  parseMusicActivity,
  parseSpendKindFor,
  isRingWeeklyTaskKey,
  parseRingPerson,
  type CodingActivity,
  type MusicActivity,
  type MusicLogKind,
  type RingPerson,
  type TaskScope,
  type Weekday,
  type WeeklyTaskCompletionKind,
} from "@/lib/tasks";
import { yearFromLocalISO, GIG_RATING_MAX, GIG_RATING_MIN } from "@/lib/gigs";
import { UTGIFTER_CATEGORY_NAME } from "@/lib/expenses";
import {
  nextWeekDaySortOrder,
  prependWeekDaySortOrder,
} from "@/lib/week-plan-order.server";
import { prependDailyPlanItem } from "@/lib/day-plan.server";
import { parseGameLocation } from "@/lib/games";
import { resolveUserGameId } from "@/lib/games.server";

type CategoryUpdate = Database["public"]["Tables"]["task_categories"]["Update"];
type WeeklyTaskUpdate = Database["public"]["Tables"]["weekly_tasks"]["Update"];
type MonthlyTaskUpdate = Database["public"]["Tables"]["monthly_tasks"]["Update"];
type MonthlyFinanceSnapshotInsert =
  Database["public"]["Tables"]["monthly_finance_snapshots"]["Insert"];

export interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

// ----------------------------------------------------------------------------
// Validation helpers
// ----------------------------------------------------------------------------

const VALID_SCOPES: ReadonlySet<TaskScope> = new Set([
  "daily",
  // Shared category set used by both weekly and monthly tasks.
  "task",
]);

/**
 * Verify a category exists, belongs to the user, and has the expected scope.
 * Returns null when valid, or an error message otherwise.
 */
async function validateCategoryScope(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  categoryId: string,
  scope: TaskScope,
): Promise<string | null> {
  const { data: cat } = await supabase
    .from("task_categories")
    .select("scope, user_id")
    .eq("id", categoryId)
    .maybeSingle();
  if (!cat || cat.user_id !== userId || cat.scope !== scope) {
    return "Invalid category.";
  }
  return null;
}

async function weeklyCompletionKindForCategory(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  categoryId: string | null | undefined,
): Promise<WeeklyTaskCompletionKind | undefined> {
  if (!categoryId) return undefined;
  const { data: cat } = await supabase
    .from("task_categories")
    .select("name, user_id")
    .eq("id", categoryId)
    .maybeSingle();
  if (!cat || cat.user_id !== userId) return undefined;
  if (cat.name === UTGIFTER_CATEGORY_NAME) return "expense";
  return undefined;
}

async function monthlyCompletionKindForCategory(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  categoryId: string | null | undefined,
): Promise<"amount" | undefined> {
  if (!categoryId) return undefined;
  const { data: cat } = await supabase
    .from("task_categories")
    .select("name, user_id")
    .eq("id", categoryId)
    .maybeSingle();
  if (!cat || cat.user_id !== userId) return undefined;
  if (cat.name === UTGIFTER_CATEGORY_NAME) return "amount";
  return undefined;
}

function cleanTitle(raw: string, max = 80): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  if (s.length > max) return null;
  return s;
}

function cleanIcon(raw: string | undefined, fallback = "✓"): string {
  return (raw ?? "").trim().slice(0, 4) || fallback;
}

function cleanAccent(raw: string | undefined, fallback = "#ff7a1a"): string {
  return raw && isHexColor(raw) ? raw : fallback;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_START_RE = /^\d{4}-\d{2}-01$/;

function isMonday(localDate: string): boolean {
  if (!ISO_DATE_RE.test(localDate)) return false;
  const [y, m, d] = localDate.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getDay() === 1; // 1 = Monday
}

/**
 * A paused one-off can be planned from a later week. Putting it on a day, or
 * back in that week's backlog, pins it there and clears the earlier pause.
 */
async function adoptOneOffWeek(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  taskId: string,
  weekStart: string,
): Promise<void> {
  const { data: task } = await supabase
    .from("weekly_tasks")
    .select("single_week_start")
    .eq("id", taskId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!task?.single_week_start) return;

  if (task.single_week_start !== weekStart) {
    await supabase
      .from("weekly_tasks")
      .update({ single_week_start: weekStart })
      .eq("id", taskId)
      .eq("user_id", userId)
      .not("single_week_start", "is", null);
  }

  await supabase
    .from("weekly_task_placements")
    .update({ on_hold: false })
    .eq("user_id", userId)
    .eq("task_id", taskId)
    .eq("on_hold", true)
    .neq("week_start", weekStart);
}

/** Keep a finished one-off on the week it was completed, not the week it was created. */
async function keepOneOffOnCompletionWeek(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  taskId: string,
  weekStart: string,
): Promise<void> {
  await supabase
    .from("weekly_tasks")
    .update({ single_week_start: weekStart })
    .eq("id", taskId)
    .eq("user_id", userId)
    .not("single_week_start", "is", null);
}

async function nextWeeklyDaySortOrder(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  weekStart: string,
  weekday: Weekday,
): Promise<number> {
  void supabase;
  return nextWeekDaySortOrder(userId, weekStart, weekday);
}

const LAUNDRY_BOOK_MAX_DAYS = 56;

async function upsertLaundryWashPlacement(input: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  taskId: string;
  bookingPlacementId: string;
  bookDate: string;
  bookTime: string;
}): Promise<ActionResult> {
  const { supabase, userId, taskId, bookingPlacementId, bookDate, bookTime } =
    input;
  const targetWeekStart = weekStartISO(parseLocalISO(bookDate));
  const weekday = isoWeekdayFromLocalISO(bookDate) as Weekday;
  const daySortOrder = await nextWeeklyDaySortOrder(
    supabase,
    userId,
    targetWeekStart,
    weekday,
  );

  const { data: weekRows } = await supabase
    .from("weekly_task_placements")
    .select("id, done_at, laundry_booked_from_id")
    .eq("user_id", userId)
    .eq("task_id", taskId)
    .eq("week_start", targetWeekStart);

  const followUp =
    (weekRows ?? []).find((r) => r.laundry_booked_from_id === bookingPlacementId) ??
    (weekRows ?? []).find(
      (r) =>
        r.id !== bookingPlacementId &&
        !r.done_at &&
        !r.laundry_booked_from_id,
    ) ??
    null;

  if (followUp) {
    const { error } = await supabase
      .from("weekly_task_placements")
      .update({
        weekday,
        day_sort_order: daySortOrder,
        plan_note: bookTime,
        laundry_booked_from_id: bookingPlacementId,
        on_hold: false,
      })
      .eq("id", followUp.id)
      .eq("user_id", userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  const { error } = await supabase.from("weekly_task_placements").insert({
    user_id: userId,
    task_id: taskId,
    week_start: targetWeekStart,
    weekday,
    day_sort_order: daySortOrder,
    plan_note: bookTime,
    laundry_booked_from_id: bookingPlacementId,
    on_hold: false,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

// ============================================================================
// Categories
// ============================================================================

export async function createCategoryAction(input: {
  scope: TaskScope;
  name: string;
  icon?: string;
  accent?: string;
}): Promise<ActionResult> {
  if (!VALID_SCOPES.has(input.scope)) {
    return { ok: false, error: "Invalid scope." };
  }
  const name = cleanTitle(input.name, 32);
  if (!name) return { ok: false, error: "Name is required (max 32 chars)." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: maxRow } = await supabase
    .from("task_categories")
    .select("sort_order")
    .eq("user_id", user.id)
    .eq("scope", input.scope)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextOrder = (maxRow?.sort_order ?? -1) + 1;

  const { error } = await supabase.from("task_categories").insert({
    user_id: user.id,
    scope: input.scope,
    name,
    icon: cleanIcon(input.icon, "📁"),
    accent: cleanAccent(input.accent),
    sort_order: nextOrder,
  });
  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "A category with that name already exists." };
    }
    return { ok: false, error: error.message };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateCategoryAction(input: {
  id: string;
  name?: string;
  icon?: string;
  accent?: string;
  weeklyGoal?: number | null;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Missing category id." };

  const patch: CategoryUpdate = {};
  if (input.name !== undefined) {
    const name = cleanTitle(input.name, 32);
    if (!name) return { ok: false, error: "Name is required (max 32 chars)." };
    patch.name = name;
  }
  if (input.icon !== undefined) patch.icon = cleanIcon(input.icon, "📁");
  if (input.accent !== undefined) patch.accent = cleanAccent(input.accent);
  if (input.weeklyGoal !== undefined) {
    if (input.weeklyGoal === null) {
      patch.weekly_goal = null;
    } else {
      const n = Math.round(Number(input.weeklyGoal));
      if (!Number.isFinite(n) || n < 1 || n > 14) {
        return { ok: false, error: "Kategorimål måste vara 1–14, eller tomt." };
      }
      patch.weekly_goal = n;
    }
  }

  if (Object.keys(patch).length === 0) return { ok: true };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { error } = await supabase
    .from("task_categories")
    .update(patch)
    .eq("id", input.id)
    .eq("user_id", user.id);
  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "A category with that name already exists." };
    }
    return { ok: false, error: error.message };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteCategoryAction(id: string): Promise<ActionResult> {
  if (!id) return { ok: false, error: "Missing category id." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  // Soft-archive instead of hard-delete so any tasks pointing here keep
  // working (the FK is on delete set null, but soft-archive is reversible).
  const { error } = await supabase
    .from("task_categories")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

// ============================================================================
// Weekly tasks
// ============================================================================

export async function createWeeklyTaskAction(input: {
  title: string;
  categoryId?: string | null;
  notes?: string;
  icon?: string;
  accent?: string;
  isRepeatable?: boolean;
  weeklyGoal?: number;
}): Promise<ActionResult> {
  const title = cleanTitle(input.title, 80);
  if (!title) return { ok: false, error: "Title is required." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  // Resolve next sort_order at the end of the user's list.
  const { data: maxRow } = await supabase
    .from("weekly_tasks")
    .select("sort_order")
    .eq("user_id", user.id)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextOrder = (maxRow?.sort_order ?? -1) + 1;

  const completionKind = await weeklyCompletionKindForCategory(
    supabase,
    user.id,
    input.categoryId,
  );

  const isRepeatable = Boolean(input.isRepeatable);
  let weeklyGoal = isRepeatable ? 2 : 1;
  if (input.weeklyGoal != null) {
    const n = Math.round(Number(input.weeklyGoal));
    if (!Number.isFinite(n) || n < 1 || n > 14) {
      return { ok: false, error: "Veckans mål måste vara 1–14." };
    }
    weeklyGoal = n;
  }

  const { error } = await supabase.from("weekly_tasks").insert({
    user_id: user.id,
    category_id: input.categoryId ?? null,
    title,
    notes: input.notes?.trim() || null,
    icon: cleanIcon(input.icon),
    accent: cleanAccent(input.accent),
    sort_order: nextOrder,
    is_repeatable: isRepeatable,
    weekly_goal: weeklyGoal,
    ...(completionKind ? { completion_kind: completionKind } : {}),
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Create a one-off weekly task that exists ONLY for the given week and place it
 * on a weekday (or leave it in the week backlog when weekday is omitted). It
 * does not recur and is hidden from the profile editor / future weeks.
 */
export async function createOneOffWeeklyTaskAction(input: {
  title: string;
  weekStart: string;
  categoryId?: string | null;
  weekday?: Weekday | null;
  icon?: string;
  accent?: string;
}): Promise<ActionResult> {
  const title = cleanTitle(input.title, 80);
  if (!title) return { ok: false, error: "Title is required." };
  if (!isMonday(input.weekStart)) return { ok: false, error: "Invalid week." };
  if (input.weekday != null && (input.weekday < 1 || input.weekday > 7)) {
    return { ok: false, error: "Ogiltig veckodag." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  if (input.categoryId) {
    const err = await validateCategoryScope(
      supabase,
      user.id,
      input.categoryId,
      "task",
    );
    if (err) return { ok: false, error: err };
  }

  const { data: maxRow } = await supabase
    .from("weekly_tasks")
    .select("sort_order")
    .eq("user_id", user.id)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextOrder = (maxRow?.sort_order ?? -1) + 1;

  const completionKind = await weeklyCompletionKindForCategory(
    supabase,
    user.id,
    input.categoryId,
  );

  // completion_kind omitted → DB default 'note' (quick check + optional comment).
  const { data: created, error } = await supabase
    .from("weekly_tasks")
    .insert({
      user_id: user.id,
      category_id: input.categoryId ?? null,
      title,
      icon: cleanIcon(input.icon),
      accent: cleanAccent(input.accent),
      sort_order: nextOrder,
      single_week_start: input.weekStart,
      ...(completionKind ? { completion_kind: completionKind } : {}),
    })
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!created) return { ok: false, error: "Kunde inte skapa uppgiften." };

  const weekday = input.weekday ?? null;
  const daySortOrder =
    weekday != null
      ? await prependWeekDaySortOrder(user.id, input.weekStart, weekday)
      : 0;

  const { data: placement, error: placeError } = await supabase
    .from("weekly_task_placements")
    .insert({
      user_id: user.id,
      task_id: created.id,
      week_start: input.weekStart,
      weekday,
      day_sort_order: daySortOrder,
    })
    .select("id")
    .maybeSingle();
  if (placeError) return { ok: false, error: placeError.message };

  if (weekday != null && placement?.id) {
    const localDate = addDaysISO(input.weekStart, weekday - 1);
    await prependDailyPlanItem(user.id, localDate, `task:${placement.id}`);
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

type ListItemKind = "music" | "home" | "shop" | "dev";

/** Put a line at the top of Bas, Kodning, Handla, Hemmaprojekt, or another inner list. */
export async function prependActivityListItemAction(input: {
  taskId: string;
  text: string;
  musicActivity?: string | null;
}): Promise<ActionResult & { kind?: ListItemKind }> {
  const text = input.text.trim().slice(0, 200);
  if (!text) return { ok: false, error: "Skriv vad du ska göra." };
  if (!input.taskId) return { ok: false, error: "Saknar uppgift." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: task } = await supabase
    .from("weekly_tasks")
    .select("id, key, completion_kind")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .is("archived_at", null)
    .maybeSingle();
  if (!task) return { ok: false, error: "Uppgiften hittades inte." };

  const musicActivity = parseMusicActivity(input.musicActivity ?? null);
  const kind = listKindForTask(task, musicActivity);
  if (!kind) return { ok: false, error: "Den här listan finns inte." };
  if (kind === "music" && !musicActivityHasTodos(musicActivity)) {
    return { ok: false, error: "Den här listan finns inte." };
  }

  const sortOrder = await nextOpenListSortOrder(supabase, user.id, kind, musicActivity);
  const inserted = await insertOpenListItem(supabase, user.id, {
    kind,
    text,
    sortOrder,
    musicActivity,
  });
  if (!inserted.ok) return inserted;
  return { ok: true, id: inserted.id, kind };
}

/** Drop a list line that was added and then could not be placed on the day. */
export async function removeActivityListItemAction(input: {
  id: string;
  kind: ListItemKind;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar uppgifts-id." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };
  await deleteOpenListItem(supabase, user.id, input.kind, input.id);
  return { ok: true };
}

function listKindForTask(
  task: { key: string | null; completion_kind: string },
  musicActivity: ReturnType<typeof parseMusicActivity>,
): ListItemKind | null {
  if (
    (task.completion_kind === "music" || isMusicWeeklyTaskKey(task.key)) &&
    musicActivityHasTodos(musicActivity)
  ) {
    return "music";
  }
  if (isCodingWeeklyTaskKey(task.key)) return "dev";
  if (isHomeProjectWeeklyTaskKey(task.key)) return "home";
  if (task.completion_kind === "shop") return "shop";
  return null;
}

async function nextOpenListSortOrder(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  kind: ListItemKind,
  musicActivity: ReturnType<typeof parseMusicActivity>,
): Promise<number> {
  if (kind === "music" && musicActivityHasTodos(musicActivity)) {
    const { data } = await supabase
      .from("music_activity_todos")
      .select("sort_order")
      .eq("user_id", userId)
      .eq("activity", musicActivity)
      .is("done_at", null)
      .order("sort_order", { ascending: true })
      .limit(1)
      .maybeSingle();
    return (data?.sort_order ?? 0) - 1;
  }
  if (kind === "home") {
    const { data } = await supabase
      .from("home_project_todos")
      .select("sort_order")
      .eq("user_id", userId)
      .is("done_at", null)
      .order("sort_order", { ascending: true })
      .limit(1)
      .maybeSingle();
    return (data?.sort_order ?? 0) - 1;
  }
  if (kind === "shop") {
    const { data } = await supabase
      .from("shop_todos")
      .select("sort_order")
      .eq("user_id", userId)
      .is("done_at", null)
      .order("sort_order", { ascending: true })
      .limit(1)
      .maybeSingle();
    return (data?.sort_order ?? 0) - 1;
  }
  const { data } = await supabase
    .from("coding_todos")
    .select("sort_order")
    .eq("user_id", userId)
    .is("done_at", null)
    .order("sort_order", { ascending: true })
    .limit(1)
    .maybeSingle();
  return (data?.sort_order ?? 0) - 1;
}

async function insertOpenListItem(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  input: {
    kind: ListItemKind;
    text: string;
    sortOrder: number;
    musicActivity: ReturnType<typeof parseMusicActivity>;
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (input.kind === "music" && input.musicActivity && musicActivityHasTodos(input.musicActivity)) {
    const { data, error } = await supabase
      .from("music_activity_todos")
      .insert({
        user_id: userId,
        activity: input.musicActivity,
        text: input.text,
        sort_order: input.sortOrder,
      })
      .select("id")
      .single();
    if (error || !data) {
      return { ok: false, error: error?.message ?? "Kunde inte lägga till." };
    }
    return { ok: true, id: data.id };
  }
  if (input.kind === "home") {
    const { data, error } = await supabase
      .from("home_project_todos")
      .insert({
        user_id: userId,
        text: input.text,
        sort_order: input.sortOrder,
      })
      .select("id")
      .single();
    if (error || !data) {
      return { ok: false, error: error?.message ?? "Kunde inte lägga till." };
    }
    return { ok: true, id: data.id };
  }
  if (input.kind === "shop") {
    const { data, error } = await supabase
      .from("shop_todos")
      .insert({
        user_id: userId,
        text: input.text,
        sort_order: input.sortOrder,
      })
      .select("id")
      .single();
    if (error || !data) {
      return { ok: false, error: error?.message ?? "Kunde inte lägga till." };
    }
    return { ok: true, id: data.id };
  }
  if (input.kind === "dev") {
    const { data, error } = await supabase
      .from("coding_todos")
      .insert({
        user_id: userId,
        text: input.text,
        sort_order: input.sortOrder,
      })
      .select("id")
      .single();
    if (error || !data) {
      return { ok: false, error: error?.message ?? "Kunde inte lägga till." };
    }
    return { ok: true, id: data.id };
  }
  return { ok: false, error: "Den här listan finns inte." };
}

async function deleteOpenListItem(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  kind: ListItemKind,
  id: string,
): Promise<void> {
  if (kind === "music") {
    await supabase.from("music_activity_todos").delete().eq("id", id).eq("user_id", userId);
    return;
  }
  if (kind === "home") {
    await supabase.from("home_project_todos").delete().eq("id", id).eq("user_id", userId);
    return;
  }
  if (kind === "shop") {
    await supabase.from("shop_todos").delete().eq("id", id).eq("user_id", userId);
    return;
  }
  await supabase.from("coding_todos").delete().eq("id", id).eq("user_id", userId);
}

export async function updateWeeklyTaskAction(input: {
  id: string;
  title?: string;
  categoryId?: string | null;
  notes?: string | null;
  icon?: string;
  accent?: string;
  defaultWeekday?: Weekday | null;
  isRepeatable?: boolean;
  weeklyGoal?: number;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Missing task id." };

  const patch: WeeklyTaskUpdate = {};
  if (input.title !== undefined) {
    const title = cleanTitle(input.title, 80);
    if (!title) return { ok: false, error: "Title is required." };
    patch.title = title;
  }
  if (input.categoryId !== undefined) patch.category_id = input.categoryId ?? null;
  if (input.notes !== undefined) {
    patch.notes = input.notes ? input.notes.trim() || null : null;
  }
  if (input.icon !== undefined) patch.icon = cleanIcon(input.icon);
  if (input.accent !== undefined) patch.accent = cleanAccent(input.accent);
  if (input.defaultWeekday !== undefined) {
    if (input.defaultWeekday === null) {
      patch.default_weekday = null;
    } else if (input.defaultWeekday >= 1 && input.defaultWeekday <= 7) {
      patch.default_weekday = input.defaultWeekday;
    } else {
      return { ok: false, error: "Ogiltig standarddag." };
    }
  }
  if (input.isRepeatable !== undefined) {
    patch.is_repeatable = Boolean(input.isRepeatable);
  }
  if (input.weeklyGoal !== undefined) {
    const n = Math.round(Number(input.weeklyGoal));
    if (!Number.isFinite(n) || n < 1 || n > 14) {
      return { ok: false, error: "Veckans mål måste vara 1–14." };
    }
    patch.weekly_goal = n;
  }

  if (Object.keys(patch).length === 0) return { ok: true };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { error } = await supabase
    .from("weekly_tasks")
    .update(patch)
    .eq("id", input.id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setWeeklyTaskEnabledAction(input: {
  taskId: string;
  enabled: boolean;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: task } = await supabase
    .from("weekly_tasks")
    .select("single_week_start")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Task not found." };
  if (task.single_week_start) {
    return { ok: false, error: "Engångsuppgifter tas bort i stället för att stängas av." };
  }

  const { error } = await supabase
    .from("weekly_tasks")
    .update({ enabled: input.enabled })
    .eq("id", input.taskId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function archiveWeeklyTaskAction(id: string): Promise<ActionResult> {
  if (!id) return { ok: false, error: "Missing task id." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { error } = await supabase
    .from("weekly_tasks")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Place (or move) a weekly task onto a specific weekday for the given week.
 * Creates the placement row if it doesn't exist. Resets `done_at` to null
 * when first placed; subsequent moves keep done state intact.
 */
export async function placeWeeklyTaskAction(input: {
  taskId: string;
  weekStart: string;
  weekday: Weekday;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Week must start on a Monday." };
  }
  if (input.weekday < 1 || input.weekday > 7) {
    return { ok: false, error: "Invalid weekday." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: task } = await supabase
    .from("weekly_tasks")
    .select("key, is_repeatable")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .is("archived_at", null)
    .maybeSingle();
  if (!task) return { ok: false, error: "Uppgiften hittades inte." };

  if (isWeeklyTaskRepeatable({ key: task.key, isRepeatable: task.is_repeatable })) {
    return addWeeklyTaskPlacementAction(input);
  }

  // Unique (user, task, week) was dropped for repeatables — non-repeatable
  // tasks can still have duplicate rows; keep one and remove the rest.
  const { data: existingRows } = await supabase
    .from("weekly_task_placements")
    .select("id, done_at, note, weekday, day_sort_order, laundry_booked_from_id")
    .eq("user_id", user.id)
    .eq("task_id", input.taskId)
    .eq("week_start", input.weekStart)
    .order("created_at", { ascending: true });

  const existing = existingRows?.[0] ?? null;
  const duplicateIds = (existingRows ?? [])
    .slice(1)
    .filter((r) => !r.laundry_booked_from_id)
    .map((r) => r.id);

  const movingDay = existing?.weekday !== input.weekday;
  const daySortOrder = movingDay
    ? await nextWeeklyDaySortOrder(
        supabase,
        user.id,
        input.weekStart,
        input.weekday,
      )
    : (existing?.day_sort_order ?? 0);

  if (existing) {
    const { error } = await supabase
      .from("weekly_task_placements")
      .update({
        weekday: input.weekday,
        day_sort_order: daySortOrder,
        on_hold: false,
      })
      .eq("id", existing.id)
      .eq("user_id", user.id);
    if (error) return { ok: false, error: error.message };

    if (duplicateIds.length > 0) {
      await supabase
        .from("weekly_task_placements")
        .delete()
        .eq("user_id", user.id)
        .in("id", duplicateIds);
    }
  } else {
    const { error } = await supabase.from("weekly_task_placements").insert({
      user_id: user.id,
      task_id: input.taskId,
      week_start: input.weekStart,
      weekday: input.weekday,
      day_sort_order: daySortOrder,
      on_hold: false,
    });
    if (error) return { ok: false, error: error.message };
  }

  await adoptOneOffWeek(supabase, user.id, input.taskId, input.weekStart);

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Add a new instance of a repeatable weekly task onto a weekday. */
export async function addWeeklyTaskPlacementAction(input: {
  taskId: string;
  weekStart: string;
  weekday: Weekday;
  /** Set when the day plus-button already picked the variant. */
  musicActivity?: string | null;
  band?: string | null;
  spendKind?: string | null;
  gameId?: string | null;
  gameTitle?: string | null;
  gameKind?: string | null;
  gameLocation?: string | null;
  callPerson?: string | null;
  callOtherName?: string | null;
  callMet?: boolean;
  codingActivity?: string | null;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Week must start on a Monday." };
  }
  if (input.weekday < 1 || input.weekday > 7) {
    return { ok: false, error: "Invalid weekday." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: task } = await supabase
    .from("weekly_tasks")
    .select("id, key, is_repeatable, completion_kind")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .is("archived_at", null)
    .maybeSingle();
  if (!task) return { ok: false, error: "Uppgiften hittades inte." };
  if (!isWeeklyTaskRepeatable({ key: task.key, isRepeatable: task.is_repeatable })) {
    return placeWeeklyTaskAction(input);
  }

  const kind = task.completion_kind as WeeklyTaskCompletionKind;
  const musicActivity =
    kind === "music" ? parseMusicActivity(input.musicActivity ?? null) : null;
  if (kind === "music" && input.musicActivity && !musicActivity) {
    return { ok: false, error: "Välj vad du ska göra." };
  }
  const band =
    musicActivity && musicActivityNeedsBand(musicActivity)
      ? (input.band ?? "").trim().slice(0, 80) || null
      : null;
  const spendKind =
    kind === "shop" || kind === "expense"
      ? parseSpendKindFor(kind, input.spendKind ?? null)
      : null;
  if ((kind === "shop" || kind === "expense") && input.spendKind && !spendKind) {
    return { ok: false, error: "Ogiltig utgiftstyp." };
  }

  let gameId: string | null = null;
  let gameLocation: string | null = null;
  if (isGameWeeklyTaskKey(task.key)) {
    gameLocation = parseGameLocation(input.gameLocation);
    if (input.gameId?.trim() || input.gameTitle?.trim()) {
      const resolved = await resolveUserGameId(user.id, input);
      if (!resolved.ok) return resolved;
      gameId = resolved.id;
    }
  }

  const callPerson = isRingWeeklyTaskKey(task.key)
    ? parseRingPerson(input.callPerson ?? null)
    : null;
  if (isRingWeeklyTaskKey(task.key) && input.callPerson && !callPerson) {
    return { ok: false, error: "Välj vem du ska ringa." };
  }
  const callOtherName =
    callPerson === "ovrigt"
      ? (input.callOtherName ?? "").trim().slice(0, 80) || null
      : null;

  const codingActivity = isCodingWeeklyTaskKey(task.key)
    ? parseCodingActivity(input.codingActivity ?? null)
    : null;
  if (isCodingWeeklyTaskKey(task.key) && input.codingActivity && !codingActivity) {
    return { ok: false, error: "Välj kodning, lära eller friend kod." };
  }

  const daySortOrder = await nextWeeklyDaySortOrder(
    supabase,
    user.id,
    input.weekStart,
    input.weekday,
  );

  const { error } = await supabase.from("weekly_task_placements").insert({
    user_id: user.id,
    task_id: input.taskId,
    week_start: input.weekStart,
    weekday: input.weekday,
    day_sort_order: daySortOrder,
    on_hold: false,
    ...(musicActivity ? { music_activity: musicActivity, band } : {}),
    ...(spendKind ? { spend_kind: spendKind } : {}),
    ...(gameId ? { game_id: gameId } : {}),
    ...(gameLocation ? { game_location: gameLocation } : {}),
    ...(callPerson
      ? {
          call_person: callPerson,
          call_other_name: callOtherName,
          call_met: input.callMet === true,
        }
      : {}),
    ...(codingActivity ? { coding_activity: codingActivity } : {}),
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Move an existing weekly task placement to another weekday. */
export async function moveWeeklyTaskPlacementAction(input: {
  placementId: string;
  weekStart: string;
  weekday: Weekday;
}): Promise<ActionResult> {
  if (!input.placementId) return { ok: false, error: "Saknar placering." };
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Week must start on a Monday." };
  }
  if (input.weekday < 1 || input.weekday > 7) {
    return { ok: false, error: "Invalid weekday." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: existing } = await supabase
    .from("weekly_task_placements")
    .select("id, weekday, day_sort_order")
    .eq("id", input.placementId)
    .eq("user_id", user.id)
    .eq("week_start", input.weekStart)
    .maybeSingle();
  if (!existing) return { ok: false, error: "Placeringen hittades inte." };

  const movingDay = existing.weekday !== input.weekday;
  const daySortOrder = movingDay
    ? await nextWeeklyDaySortOrder(
        supabase,
        user.id,
        input.weekStart,
        input.weekday,
      )
    : (existing.day_sort_order ?? 0);

  const { error } = await supabase
    .from("weekly_task_placements")
    .update({
      weekday: input.weekday,
      day_sort_order: daySortOrder,
      on_hold: false,
    })
    .eq("id", existing.id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Delete a weekly task placement instance (repeatable tasks). */
export async function deleteWeeklyTaskPlacementAction(input: {
  placementId: string;
  weekStart: string;
}): Promise<ActionResult> {
  if (!input.placementId) return { ok: false, error: "Saknar placering." };
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Week must start on a Monday." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { error } = await supabase
    .from("weekly_task_placements")
    .delete()
    .eq("id", input.placementId)
    .eq("user_id", user.id)
    .eq("week_start", input.weekStart);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Reorder weekly tasks on a single weekday in the week plan. */
export async function reorderWeeklyDayTasksAction(input: {
  weekStart: string;
  weekday: Weekday;
  taskIds: string[];
}): Promise<ActionResult> {
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Week must start on a Monday." };
  }
  if (input.weekday < 1 || input.weekday > 7) {
    return { ok: false, error: "Invalid weekday." };
  }
  if (input.taskIds.length === 0) return { ok: true };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: rows } = await supabase
    .from("weekly_task_placements")
    .select("id, task_id")
    .eq("user_id", user.id)
    .eq("week_start", input.weekStart)
    .eq("weekday", input.weekday)
    .in("task_id", input.taskIds);

  const idByTask = new Map((rows ?? []).map((r) => [r.task_id, r.id]));
  for (let i = 0; i < input.taskIds.length; i++) {
    const placementId = idByTask.get(input.taskIds[i]);
    if (!placementId) continue;
    const { error } = await supabase
      .from("weekly_task_placements")
      .update({ day_sort_order: i })
      .eq("id", placementId)
      .eq("user_id", user.id);
    if (error) return { ok: false, error: error.message };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Pause a one-off weekly task for this week — moves it to the on-hold list. */
export async function setWeeklyTaskOnHoldAction(input: {
  taskId: string;
  weekStart: string;
  onHold: boolean;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Saknar uppgifts-id." };
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Veckan måste börja på en måndag." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: task } = await supabase
    .from("weekly_tasks")
    .select("single_week_start, key")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Uppgiften hittades inte." };
  // Historically this was only for one-offs; legacy numbered music reps
  // (music_rep_*) could also be paused. Canonical music_rep is repeatable.
  const isLegacyMusicRepSlot = task.key?.startsWith("music_rep_") ?? false;
  if (!task.single_week_start && !isLegacyMusicRepSlot) {
    return { ok: false, error: "Bara engångsuppgifter kan pausas." };
  }

  const { data: existingRows } = await supabase
    .from("weekly_task_placements")
    .select("id")
    .eq("user_id", user.id)
    .eq("task_id", input.taskId)
    .eq("week_start", input.weekStart)
    .order("created_at", { ascending: true });

  const existing = existingRows?.[0] ?? null;
  const duplicateIds = (existingRows ?? []).slice(1).map((r) => r.id);

  if (input.onHold) {
    if (existing) {
      // Clear every placement for this task/week so a duplicate can't stay on a day.
      const { error } = await supabase
        .from("weekly_task_placements")
        .update({ on_hold: true, weekday: null })
        .eq("user_id", user.id)
        .eq("task_id", input.taskId)
        .eq("week_start", input.weekStart);
      if (error) return { ok: false, error: error.message };

      if (duplicateIds.length > 0) {
        await supabase
          .from("weekly_task_placements")
          .delete()
          .eq("user_id", user.id)
          .in("id", duplicateIds);
      }
    } else {
      const { error } = await supabase.from("weekly_task_placements").insert({
        user_id: user.id,
        task_id: input.taskId,
        week_start: input.weekStart,
        weekday: null,
        day_sort_order: 0,
        on_hold: true,
      });
      if (error) return { ok: false, error: error.message };
    }
  } else if (existing) {
    const { error } = await supabase
      .from("weekly_task_placements")
      .update({ on_hold: false })
      .eq("user_id", user.id)
      .eq("task_id", input.taskId)
      .eq("week_start", input.weekStart);
    if (error) return { ok: false, error: error.message };
    await adoptOneOffWeek(supabase, user.id, input.taskId, input.weekStart);
  } else if (task.single_week_start) {
    const { error } = await supabase.from("weekly_task_placements").insert({
      user_id: user.id,
      task_id: input.taskId,
      week_start: input.weekStart,
      weekday: null,
      day_sort_order: 0,
      on_hold: false,
    });
    if (error) return { ok: false, error: error.message };
    await adoptOneOffWeek(supabase, user.id, input.taskId, input.weekStart);
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Removes the placement for this week — task returns to the backlog. */
export async function unplaceWeeklyTaskAction(input: {
  taskId: string;
  weekStart: string;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Week must start on a Monday." };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  // Update all matching rows — maybeSingle fails when duplicates exist, which
  // previously left the task stuck on its weekday.
  const { error } = await supabase
    .from("weekly_task_placements")
    .update({ weekday: null })
    .eq("user_id", user.id)
    .eq("task_id", input.taskId)
    .eq("week_start", input.weekStart);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Save only the note shown under a weekly task in the day view. */
export async function updateWeeklyPlacementNoteAction(input: {
  placementId: string;
  taskId: string;
  weekStart: string;
  planNote: string;
}): Promise<ActionResult> {
  if (!input.placementId || !input.taskId) {
    return { ok: false, error: "Saknar uppgifts-id." };
  }
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Veckan måste börja på en måndag." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const note = input.planNote.trim().slice(0, 280);
  const { error } = await supabase
    .from("weekly_task_placements")
    .update({ plan_note: note || null })
    .eq("id", input.placementId)
    .eq("task_id", input.taskId)
    .eq("week_start", input.weekStart)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Save planning fields (plan note) without marking the task done. */
export async function updateWeeklyTaskPlanAction(input: {
  taskId: string;
  weekStart: string;
  planNote: string;
  placementId?: string;
  musicActivity?: string | null;
  band?: string | null;
  planTodo?: string | null;
  spendKind?: string | null;
  gameId?: string | null;
  gameTitle?: string | null;
  gameKind?: string | null;
  gameLocation?: string | null;
  callPerson?: string | null;
  callOtherName?: string | null;
  callMet?: boolean;
  codingActivity?: string | null;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Saknar uppgifts-id." };
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Veckan måste börja på en måndag." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: task } = await supabase
    .from("weekly_tasks")
    .select("completion_kind, key")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Uppgiften hittades inte." };

  const kind = task.completion_kind as WeeklyTaskCompletionKind;
  const isGame = isGameWeeklyTaskKey(task.key);
  const isRing = isRingWeeklyTaskKey(task.key);
  const isCoding = isCodingWeeklyTaskKey(task.key);
  const planNote = input.planNote.trim();
  if (kind === "journal" && !isGame && !isRing && !isCoding && !planNote) {
    return { ok: false, error: "Skriv vad du ska jobba med." };
  }
  if (kind === "laundry" && !planNote) {
    return { ok: false, error: "Skriv vilken tid du bokat." };
  }
  if (
    kind !== "journal" &&
    kind !== "laundry" &&
    kind !== "music" &&
    kind !== "shop" &&
    kind !== "expense"
  ) {
    return { ok: false, error: "Uppgiften har inget att planera." };
  }

  let musicActivity: MusicActivity | null = null;
  let band: string | null = null;
  let planTodo: string | null | undefined;
  let spendKind = parseSpendKindFor(kind, input.spendKind ?? null);
  if (kind === "music") {
    musicActivity = parseMusicActivity(input.musicActivity ?? null);
    if (!musicActivity) {
      return { ok: false, error: "Välj vad du ska göra." };
    }
    const rawBand = (input.band ?? "").trim().slice(0, 80);
    if (musicActivityNeedsBand(musicActivity)) {
      band = rawBand || null;
    }
    if (input.planTodo !== undefined) {
      const todo = (input.planTodo ?? "").trim().slice(0, 200);
      planTodo = todo || null;
    }
  }
  if (kind === "shop" || kind === "expense") {
    if (!spendKind) {
      return {
        ok: false,
        error:
          kind === "shop"
            ? "Välj om det är mat, privat eller delat."
            : "Välj om utgiften är privat eller delad.",
      };
    }
  }

  let gameId: string | null = null;
  let gameLocation: string | null = null;
  if (isGame) {
    const resolved = await resolveUserGameId(user.id, input);
    if (!resolved.ok) return resolved;
    gameId = resolved.id;
    gameLocation = parseGameLocation(input.gameLocation);
  }

  let callPerson: RingPerson | null = null;
  let callOtherName: string | null = null;
  if (isRing) {
    callPerson = parseRingPerson(input.callPerson ?? null);
    if (!callPerson) {
      return { ok: false, error: "Välj vem du ska ringa." };
    }
    const other = (input.callOtherName ?? "").trim().slice(0, 80);
    callOtherName = callPerson === "ovrigt" && other ? other : null;
  }

  let codingActivity: CodingActivity | null = null;
  if (isCoding) {
    codingActivity = parseCodingActivity(input.codingActivity ?? null);
    if (!codingActivity) {
      return { ok: false, error: "Välj kodning, lära eller friend kod." };
    }
  }

  let existing: { id: string } | null = null;
  if (input.placementId) {
    const { data } = await supabase
      .from("weekly_task_placements")
      .select("id")
      .eq("id", input.placementId)
      .eq("user_id", user.id)
      .eq("task_id", input.taskId)
      .eq("week_start", input.weekStart)
      .maybeSingle();
    existing = data;
  } else {
    const { data } = await supabase
      .from("weekly_task_placements")
      .select("id")
      .eq("user_id", user.id)
      .eq("task_id", input.taskId)
      .eq("week_start", input.weekStart)
      .maybeSingle();
    existing = data;
  }
  if (!existing) {
    return { ok: false, error: "Placera uppgiften på en dag först." };
  }

  const { error } = await supabase
    .from("weekly_task_placements")
    .update({
      plan_note: planNote || null,
      ...(kind === "music"
        ? {
            music_activity: musicActivity,
            band,
            ...(planTodo !== undefined ? { plan_todo: planTodo } : {}),
          }
        : {}),
      ...(kind === "shop" || kind === "expense"
        ? { spend_kind: spendKind }
        : {}),
      ...(isGame ? { game_id: gameId, game_location: gameLocation } : {}),
      ...(isRing
        ? {
            call_person: callPerson,
            call_other_name: callOtherName,
            ...(input.callMet !== undefined ? { call_met: input.callMet } : {}),
          }
        : {}),
      ...(isCoding ? { coding_activity: codingActivity } : {}),
    })
    .eq("id", existing.id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

type AppSupabase = Awaited<ReturnType<typeof createClient>>;

async function syncMusicActivityTodos(
  supabase: AppSupabase,
  userId: string,
  placementId: string,
  activity: MusicActivity,
  completedIds: readonly string[],
): Promise<
  | {
      ok: true;
      texts: string[];
      previous: {
        id: string;
        done_at: string | null;
        done_placement_id: string | null;
      }[];
    }
  | { ok: false; error: string }
> {
  if (!musicActivityHasTodos(activity)) {
    return { ok: true, texts: [], previous: [] };
  }

  const unique = [...new Set(completedIds)];
  const { data: rows, error } = await supabase
    .from("music_activity_todos")
    .select("id, text, sort_order, done_at, done_placement_id")
    .eq("user_id", userId)
    .eq("activity", activity)
    .or(`done_at.is.null,done_placement_id.eq.${placementId}`)
    .order("sort_order", { ascending: true });
  if (error) return { ok: false, error: error.message };

  const byId = new Map((rows ?? []).map((row) => [row.id, row]));
  for (const id of unique) {
    if (!byId.has(id)) {
      return { ok: false, error: "En av uppgifterna finns inte längre." };
    }
  }

  const previous = (rows ?? []).map((row) => ({
    id: row.id,
    done_at: row.done_at,
    done_placement_id: row.done_placement_id,
  }));
  const now = new Date().toISOString();

  for (const row of rows ?? []) {
    const want = unique.includes(row.id);
    const onThis = row.done_placement_id === placementId;
    if (want && !onThis) {
      const { error: updateError } = await supabase
        .from("music_activity_todos")
        .update({ done_at: now, done_placement_id: placementId })
        .eq("id", row.id)
        .eq("user_id", userId)
        .is("done_at", null);
      if (updateError) return { ok: false, error: updateError.message };
    } else if (!want && onThis) {
      const { error: updateError } = await supabase
        .from("music_activity_todos")
        .update({ done_at: null, done_placement_id: null })
        .eq("id", row.id)
        .eq("user_id", userId);
      if (updateError) return { ok: false, error: updateError.message };
    }
  }

  const { data: doneRows, error: doneError } = await supabase
    .from("music_activity_todos")
    .select("text, sort_order")
    .eq("user_id", userId)
    .eq("done_placement_id", placementId)
    .order("sort_order", { ascending: true });
  if (doneError) return { ok: false, error: doneError.message };

  return {
    ok: true,
    texts: (doneRows ?? []).map((row) => row.text),
    previous,
  };
}

/** Add an inner task that follows this music activity until it is finished. */
export async function addMusicActivityTodoAction(input: {
  activity: string;
  text: string;
}): Promise<ActionResult> {
  const activity = parseMusicActivity(input.activity);
  if (!musicActivityHasTodos(activity)) {
    return { ok: false, error: "Den här typen av pass har inga inre uppgifter." };
  }
  const text = input.text.trim().slice(0, 200);
  if (!text) return { ok: false, error: "Skriv uppgiften." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { count } = await supabase
    .from("music_activity_todos")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("activity", activity)
    .is("done_at", null);

  const { data, error } = await supabase
    .from("music_activity_todos")
    .insert({
      user_id: user.id,
      activity,
      text,
      sort_order: count ?? 0,
    })
    .select("id")
    .single();
  if (error || !data) {
    return { ok: false, error: error?.message ?? "Kunde inte lägga till." };
  }

  revalidatePath("/", "layout");
  return { ok: true, id: data.id };
}

/** Remove an inner music task that is no longer relevant. */
export async function deleteMusicActivityTodoAction(input: {
  id: string;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar uppgifts-id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { error } = await supabase
    .from("music_activity_todos")
    .delete()
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("done_at", null);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Rename an inner music task that is still open. */
export async function updateMusicActivityTodoAction(input: {
  id: string;
  text: string;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar uppgifts-id." };
  const text = input.text.trim().slice(0, 200);
  if (!text) return { ok: false, error: "Skriv uppgiften." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data, error } = await supabase
    .from("music_activity_todos")
    .update({ text })
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("done_at", null)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Uppgiften kan inte ändras." };

  revalidatePath("/", "layout");
  return { ok: true };
}

async function revertMusicActivityTodos(
  supabase: AppSupabase,
  userId: string,
  previous: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[],
): Promise<void> {
  for (const row of previous) {
    await supabase
      .from("music_activity_todos")
      .update({
        done_at: row.done_at,
        done_placement_id: row.done_placement_id,
      })
      .eq("id", row.id)
      .eq("user_id", userId);
  }
}

async function syncHomeProjectTodos(
  supabase: AppSupabase,
  userId: string,
  placementId: string,
  completedIds: readonly string[],
): Promise<
  | {
      ok: true;
      texts: string[];
      previous: {
        id: string;
        done_at: string | null;
        done_placement_id: string | null;
      }[];
    }
  | { ok: false; error: string }
> {
  const unique = [...new Set(completedIds)];
  const { data: rows, error } = await supabase
    .from("home_project_todos")
    .select("id, text, sort_order, done_at, done_placement_id")
    .eq("user_id", userId)
    .or(`done_at.is.null,done_placement_id.eq.${placementId}`)
    .order("sort_order", { ascending: true });
  if (error) return { ok: false, error: error.message };

  const byId = new Map((rows ?? []).map((row) => [row.id, row]));
  for (const id of unique) {
    if (!byId.has(id)) {
      return { ok: false, error: "En av uppgifterna finns inte längre." };
    }
  }

  const previous = (rows ?? []).map((row) => ({
    id: row.id,
    done_at: row.done_at,
    done_placement_id: row.done_placement_id,
  }));
  const now = new Date().toISOString();

  for (const row of rows ?? []) {
    const want = unique.includes(row.id);
    const onThis = row.done_placement_id === placementId;
    if (want && !onThis) {
      const { error: updateError } = await supabase
        .from("home_project_todos")
        .update({ done_at: now, done_placement_id: placementId })
        .eq("id", row.id)
        .eq("user_id", userId)
        .is("done_at", null);
      if (updateError) return { ok: false, error: updateError.message };
    } else if (!want && onThis) {
      const { error: updateError } = await supabase
        .from("home_project_todos")
        .update({ done_at: null, done_placement_id: null })
        .eq("id", row.id)
        .eq("user_id", userId);
      if (updateError) return { ok: false, error: updateError.message };
    }
  }

  const { data: doneRows, error: doneError } = await supabase
    .from("home_project_todos")
    .select("text, sort_order")
    .eq("user_id", userId)
    .eq("done_placement_id", placementId)
    .order("sort_order", { ascending: true });
  if (doneError) return { ok: false, error: doneError.message };

  return {
    ok: true,
    texts: (doneRows ?? []).map((row) => row.text),
    previous,
  };
}

async function revertHomeProjectTodos(
  supabase: AppSupabase,
  userId: string,
  previous: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[],
): Promise<void> {
  for (const row of previous) {
    await supabase
      .from("home_project_todos")
      .update({
        done_at: row.done_at,
        done_placement_id: row.done_placement_id,
      })
      .eq("id", row.id)
      .eq("user_id", userId);
  }
}

/** Add an inner task that follows Hemmaprojekt until it is finished. */
export async function addHomeProjectTodoAction(input: {
  text: string;
}): Promise<ActionResult> {
  const text = input.text.trim().slice(0, 200);
  if (!text) return { ok: false, error: "Skriv uppgiften." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { count } = await supabase
    .from("home_project_todos")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .is("done_at", null);

  const { data, error } = await supabase
    .from("home_project_todos")
    .insert({
      user_id: user.id,
      text,
      sort_order: count ?? 0,
    })
    .select("id")
    .single();
  if (error || !data) {
    return { ok: false, error: error?.message ?? "Kunde inte lägga till." };
  }

  revalidatePath("/", "layout");
  return { ok: true, id: data.id };
}

/** Remove an inner Hemmaprojekt task that is no longer relevant. */
export async function deleteHomeProjectTodoAction(input: {
  id: string;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar uppgifts-id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { error } = await supabase
    .from("home_project_todos")
    .delete()
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("done_at", null);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Rename an inner Hemmaprojekt task that is still open. */
export async function updateHomeProjectTodoAction(input: {
  id: string;
  text: string;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar uppgifts-id." };
  const text = input.text.trim().slice(0, 200);
  if (!text) return { ok: false, error: "Skriv uppgiften." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data, error } = await supabase
    .from("home_project_todos")
    .update({ text })
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("done_at", null)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Uppgiften kan inte ändras." };

  revalidatePath("/", "layout");
  return { ok: true };
}

async function syncShopTodos(
  supabase: AppSupabase,
  userId: string,
  placementId: string,
  completedIds: readonly string[],
): Promise<
  | {
      ok: true;
      texts: string[];
      previous: {
        id: string;
        done_at: string | null;
        done_placement_id: string | null;
      }[];
    }
  | { ok: false; error: string }
> {
  const unique = [...new Set(completedIds)];
  const { data: rows, error } = await supabase
    .from("shop_todos")
    .select("id, text, sort_order, done_at, done_placement_id")
    .eq("user_id", userId)
    .or(`done_at.is.null,done_placement_id.eq.${placementId}`)
    .order("sort_order", { ascending: true });
  if (error) return { ok: false, error: error.message };

  const byId = new Map((rows ?? []).map((row) => [row.id, row]));
  for (const id of unique) {
    if (!byId.has(id)) {
      return { ok: false, error: "En av sakerna finns inte längre." };
    }
  }

  const previous = (rows ?? []).map((row) => ({
    id: row.id,
    done_at: row.done_at,
    done_placement_id: row.done_placement_id,
  }));
  const now = new Date().toISOString();

  for (const row of rows ?? []) {
    const want = unique.includes(row.id);
    const onThis = row.done_placement_id === placementId;
    if (want && !onThis) {
      const { error: updateError } = await supabase
        .from("shop_todos")
        .update({ done_at: now, done_placement_id: placementId })
        .eq("id", row.id)
        .eq("user_id", userId)
        .is("done_at", null);
      if (updateError) return { ok: false, error: updateError.message };
    } else if (!want && onThis) {
      const { error: updateError } = await supabase
        .from("shop_todos")
        .update({ done_at: null, done_placement_id: null })
        .eq("id", row.id)
        .eq("user_id", userId);
      if (updateError) return { ok: false, error: updateError.message };
    }
  }

  const { data: doneRows, error: doneError } = await supabase
    .from("shop_todos")
    .select("text, sort_order")
    .eq("user_id", userId)
    .eq("done_placement_id", placementId)
    .order("sort_order", { ascending: true });
  if (doneError) return { ok: false, error: doneError.message };

  return {
    ok: true,
    texts: (doneRows ?? []).map((row) => row.text),
    previous,
  };
}

async function revertShopTodos(
  supabase: AppSupabase,
  userId: string,
  previous: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[],
): Promise<void> {
  for (const row of previous) {
    await supabase
      .from("shop_todos")
      .update({
        done_at: row.done_at,
        done_placement_id: row.done_placement_id,
      })
      .eq("id", row.id)
      .eq("user_id", userId);
  }
}

/** Add an item that follows Handla until it is bought or removed. */
export async function addShopTodoAction(input: {
  text: string;
}): Promise<ActionResult> {
  const text = input.text.trim().slice(0, 200);
  if (!text) return { ok: false, error: "Skriv vad du ska handla." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { count } = await supabase
    .from("shop_todos")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .is("done_at", null);

  const { data, error } = await supabase
    .from("shop_todos")
    .insert({
      user_id: user.id,
      text,
      sort_order: count ?? 0,
    })
    .select("id")
    .single();
  if (error || !data) {
    return { ok: false, error: error?.message ?? "Kunde inte lägga till." };
  }

  revalidatePath("/", "layout");
  return { ok: true, id: data.id };
}

/** Remove a shopping-list item that is no longer needed. */
export async function deleteShopTodoAction(input: {
  id: string;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar uppgifts-id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { error } = await supabase
    .from("shop_todos")
    .delete()
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("done_at", null);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Rename a shopping-list item that is still open. */
export async function updateShopTodoAction(input: {
  id: string;
  text: string;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar uppgifts-id." };
  const text = input.text.trim().slice(0, 200);
  if (!text) return { ok: false, error: "Skriv vad du ska handla." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data, error } = await supabase
    .from("shop_todos")
    .update({ text })
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("done_at", null)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Saken kan inte ändras." };

  revalidatePath("/", "layout");
  return { ok: true };
}

async function syncCodingTodos(
  supabase: AppSupabase,
  userId: string,
  placementId: string,
  completedIds: readonly string[],
): Promise<
  | {
      ok: true;
      texts: string[];
      previous: {
        id: string;
        done_at: string | null;
        done_placement_id: string | null;
      }[];
    }
  | { ok: false; error: string }
> {
  const unique = [...new Set(completedIds)];
  const { data: rows, error } = await supabase
    .from("coding_todos")
    .select("id, text, sort_order, done_at, done_placement_id")
    .eq("user_id", userId)
    .or(`done_at.is.null,done_placement_id.eq.${placementId}`)
    .order("sort_order", { ascending: true });
  if (error) return { ok: false, error: error.message };

  const byId = new Map((rows ?? []).map((row) => [row.id, row]));
  for (const id of unique) {
    if (!byId.has(id)) {
      return { ok: false, error: "En av uppgifterna finns inte längre." };
    }
  }

  const previous = (rows ?? []).map((row) => ({
    id: row.id,
    done_at: row.done_at,
    done_placement_id: row.done_placement_id,
  }));
  const now = new Date().toISOString();

  for (const row of rows ?? []) {
    const want = unique.includes(row.id);
    const onThis = row.done_placement_id === placementId;
    if (want && !onThis) {
      const { error: updateError } = await supabase
        .from("coding_todos")
        .update({ done_at: now, done_placement_id: placementId })
        .eq("id", row.id)
        .eq("user_id", userId)
        .is("done_at", null);
      if (updateError) return { ok: false, error: updateError.message };
    } else if (!want && onThis) {
      const { error: updateError } = await supabase
        .from("coding_todos")
        .update({ done_at: null, done_placement_id: null })
        .eq("id", row.id)
        .eq("user_id", userId);
      if (updateError) return { ok: false, error: updateError.message };
    }
  }

  const { data: doneRows, error: doneError } = await supabase
    .from("coding_todos")
    .select("text, sort_order")
    .eq("user_id", userId)
    .eq("done_placement_id", placementId)
    .order("sort_order", { ascending: true });
  if (doneError) return { ok: false, error: doneError.message };

  return {
    ok: true,
    texts: (doneRows ?? []).map((row) => row.text),
    previous,
  };
}

async function revertCodingTodos(
  supabase: AppSupabase,
  userId: string,
  previous: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[],
): Promise<void> {
  for (const row of previous) {
    await supabase
      .from("coding_todos")
      .update({
        done_at: row.done_at,
        done_placement_id: row.done_placement_id,
      })
      .eq("id", row.id)
      .eq("user_id", userId);
  }
}

/** Add an inner task that follows Dev until it is finished. */
export async function addCodingTodoAction(input: {
  text: string;
}): Promise<ActionResult> {
  const text = input.text.trim().slice(0, 200);
  if (!text) return { ok: false, error: "Skriv uppgiften." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { count } = await supabase
    .from("coding_todos")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .is("done_at", null);

  const { data, error } = await supabase
    .from("coding_todos")
    .insert({
      user_id: user.id,
      text,
      sort_order: count ?? 0,
    })
    .select("id")
    .single();
  if (error || !data) {
    return { ok: false, error: error?.message ?? "Kunde inte lägga till." };
  }

  revalidatePath("/", "layout");
  return { ok: true, id: data.id };
}

/** Remove an inner Dev task that is no longer relevant. */
export async function deleteCodingTodoAction(input: {
  id: string;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar uppgifts-id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { error } = await supabase
    .from("coding_todos")
    .delete()
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("done_at", null);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Rename an inner Dev task that is still open. */
export async function updateCodingTodoAction(input: {
  id: string;
  text: string;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Saknar uppgifts-id." };
  const text = input.text.trim().slice(0, 200);
  if (!text) return { ok: false, error: "Skriv uppgiften." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data, error } = await supabase
    .from("coding_todos")
    .update({ text })
    .eq("id", input.id)
    .eq("user_id", user.id)
    .is("done_at", null)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Uppgiften kan inte ändras." };

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Complete a weekly task with kind-specific fields. */
export async function completeWeeklyTaskAction(input: {
  taskId: string;
  weekStart: string;
  /** Required when the task is repeatable (multiple placements per week). */
  placementId?: string;
  planNote?: string;
  note?: string;
  shopLocation?: string;
  /** Typed sum, e.g. "450" or "45+120+8,50". Preferred over shopAmount. */
  shopAmountExpr?: string;
  /** @deprecated Prefer shopAmountExpr; kept for older clients. */
  shopAmount?: number;
  /** food / private / shared — required for shop and expense. */
  spendKind?: string | null;
  laundryLoads?: number;
  /** Laundry: book a slot vs actually washing. Default wash. */
  laundryMode?: "wash" | "book";
  laundryBookDate?: string;
  laundryBookTime?: string;
  band?: string;
  /** Planned / completed music session type. */
  musicActivity?: string | null;
  /** Music only: register as own-band gig or attended live concert. */
  musicLogKind?: MusicLogKind | null;
  /** Required when musicLogKind is gig or live. */
  musicTitle?: string;
  /** Venue (gig) or location (live). */
  musicPlace?: string;
  musicRating?: number | null;
  /** Inner music tasks finished on this session. Omit to leave them unchanged. */
  completedMusicTodoIds?: string[];
  /** Inner Hemmaprojekt tasks finished on this session. Omit to leave them unchanged. */
  completedHomeTodoIds?: string[];
  /** Shopping-list items bought on this trip. Omit to leave them unchanged. */
  completedShopTodoIds?: string[];
  /** Inner Dev tasks finished on this session. Omit to leave them unchanged. */
  completedCodingTodoIds?: string[];
  /** Optional coding session project. */
  codingProjectId?: string | null;
  /** Kodning, Lära or Friend kod. */
  codingActivity?: string | null;
  /** Chosen game from the catalog (SPEL). */
  gameId?: string | null;
  gameTitle?: string | null;
  gameKind?: string | null;
  gameLocation?: string | null;
  /** Who the call is with (unified Ring task). */
  callPerson?: string | null;
  callOtherName?: string | null;
  /** True when you met in person instead of calling. */
  callMet?: boolean;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Saknar uppgifts-id." };
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Veckan måste börja på en måndag." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: task } = await supabase
    .from("weekly_tasks")
    .select("completion_kind, key")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Uppgiften hittades inte." };

  const kind = task.completion_kind as WeeklyTaskCompletionKind;
  const note = (input.note ?? "").trim();
  const shopLocation = (input.shopLocation ?? "").trim();
  const bandInput = (input.band ?? "").trim();
  const musicLogKind = input.musicLogKind ?? null;
  const musicTitle = (input.musicTitle ?? "").trim();
  const musicPlace = (input.musicPlace ?? "").trim().slice(0, 120) || null;
  const eventNote = note.slice(0, 280);

  let existing: {
    id: string;
    plan_note: string | null;
    weekday: number | null;
    music_activity: string | null;
    band: string | null;
    plan_todo: string | null;
    spend_kind: string | null;
    game_id: string | null;
    game_location: string | null;
    call_person: string | null;
    call_other_name: string | null;
    coding_activity: string | null;
  } | null = null;

  if (input.placementId) {
    const { data } = await supabase
      .from("weekly_task_placements")
      .select("id, plan_note, weekday, music_activity, band, plan_todo, spend_kind, game_id, game_location, call_person, call_other_name, coding_activity")
      .eq("id", input.placementId)
      .eq("user_id", user.id)
      .eq("task_id", input.taskId)
      .eq("week_start", input.weekStart)
      .maybeSingle();
    existing = data;
  } else {
    const { data } = await supabase
      .from("weekly_task_placements")
      .select("id, plan_note, weekday, music_activity, band, plan_todo, spend_kind, game_id, game_location, call_person, call_other_name, coding_activity")
      .eq("user_id", user.id)
      .eq("task_id", input.taskId)
      .eq("week_start", input.weekStart)
      .maybeSingle();
    existing = data;
  }

  if (!existing) {
    return { ok: false, error: "Placera uppgiften på en dag först." };
  }
  if (existing.weekday == null) {
    return { ok: false, error: "Dra uppgiften till en dag i veckovyn först." };
  }

  let codingProjectId: string | null = null;
  let completedCodingActivity: CodingActivity | null = null;
  if (isCodingWeeklyTaskKey(task.key)) {
    completedCodingActivity =
      parseCodingActivity(input.codingActivity ?? null) ??
      parseCodingActivity(existing.coding_activity);
    if (!completedCodingActivity) {
      return { ok: false, error: "Välj kodning, lära eller friend kod." };
    }
    codingProjectId = input.codingProjectId?.trim() || null;
    if (codingProjectId) {
      const { data: project } = await supabase
        .from("coding_projects")
        .select("id")
        .eq("id", codingProjectId)
        .eq("user_id", user.id)
        .is("archived_at", null)
        .maybeSingle();
      if (!project) {
        return { ok: false, error: "Projektet hittades inte." };
      }
    }
  }

  let gameId: string | null = existing.game_id;
  let gameLocation: string | null = existing.game_location;
  if (isGameWeeklyTaskKey(task.key)) {
    const resolved = await resolveUserGameId(user.id, {
      gameId: input.gameId?.trim() || existing.game_id,
      gameTitle: input.gameTitle,
      gameKind: input.gameKind,
    });
    if (!resolved.ok) {
      return {
        ok: false,
        error:
          resolved.error === "Skriv vad ni ska spela."
            ? "Skriv vilket spel det blev."
            : resolved.error,
      };
    }
    gameId = resolved.id;
    if (input.gameLocation !== undefined) {
      gameLocation = parseGameLocation(input.gameLocation);
    }
  }

  let callPerson: RingPerson | null = parseRingPerson(existing.call_person);
  let callOtherName: string | null =
    existing.call_other_name?.trim() || null;
  if (isRingWeeklyTaskKey(task.key)) {
    callPerson =
      parseRingPerson(input.callPerson ?? null) ?? callPerson;
    if (!callPerson) {
      return { ok: false, error: "Välj vem du ringde." };
    }
    const other = (input.callOtherName ?? "").trim().slice(0, 80);
    callOtherName = callPerson === "ovrigt" && other ? other : null;
  }

  const planNote =
    (input.planNote ?? "").trim() || (existing.plan_note ?? "").trim();

  let shopAmount: number | null = null;
  let shopAmountExpr: string | null = null;
  let spendKind: ReturnType<typeof parseSpendKindFor> = null;
  let completionNote: string | null = null;
  let laundryLoads: number | null = null;
  let band: string | null = null;
  let musicActivity: MusicActivity | null = null;
  let resolvedMusicLogKind: MusicLogKind | null = null;
  let gigId: string | null = null;
  let liveEventId: string | null = null;
  let musicTodoPrevious: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[] | null = null;
  let homeTodoPrevious: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[] | null = null;
  let shopTodoPrevious: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[] | null = null;
  let codingTodoPrevious: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[] | null = null;

  if (kind === "shop" || kind === "expense") {
    if (!shopLocation) {
      return {
        ok: false,
        error:
          kind === "expense"
            ? "Ange vad utgiften gällde."
            : "Ange var du handlade.",
      };
    }
    const rawExpr = (input.shopAmountExpr ?? "").trim();
    if (rawExpr) {
      const parsed = parseShopAmountExpr(rawExpr);
      if (!parsed) {
        return {
          ok: false,
          error:
            kind === "expense"
              ? "Ange beloppet (t.ex. 450 eller 45+120)."
              : "Ange hur mycket du handlade för (t.ex. 450 eller 45+120).",
        };
      }
      shopAmount = parsed.total;
      shopAmountExpr = parsed.expression;
    } else {
      const amount = input.shopAmount;
      if (amount == null || !Number.isFinite(amount) || amount < 0) {
        return {
          ok: false,
          error:
            kind === "expense"
              ? "Ange beloppet."
              : "Ange hur mycket du handlade för.",
        };
      }
      shopAmount = Math.round(amount * 100) / 100;
      shopAmountExpr = String(shopAmount);
    }
    spendKind =
      parseSpendKindFor(kind, input.spendKind ?? null) ??
      parseSpendKindFor(kind, existing.spend_kind);
    if (!spendKind) {
      return {
        ok: false,
        error:
          kind === "shop"
            ? "Välj om det är mat, privat eller delat."
            : "Välj om utgiften är privat eller delad.",
      };
    }
    if (kind === "shop" && input.completedShopTodoIds != null) {
      const sync = await syncShopTodos(
        supabase,
        user.id,
        existing.id,
        input.completedShopTodoIds,
      );
      if (!sync.ok) return sync;
      shopTodoPrevious = sync.previous;
      const composed = composeMusicSessionNote(note, sync.texts);
      if (composed && composed.length > 500) {
        await revertShopTodos(supabase, user.id, sync.previous);
        shopTodoPrevious = null;
        return {
          ok: false,
          error:
            "Kommentaren och inköpen får tillsammans vara högst 500 tecken.",
        };
      }
      completionNote = composed;
    }
  } else if (kind === "journal") {
    if (note.length > 500) {
      return { ok: false, error: "Håll anteckningen under 500 tecken." };
    }
    if (isRingWeeklyTaskKey(task.key)) {
      completionNote = note || null;
    } else if (
      isCodingWeeklyTaskKey(task.key) &&
      input.completedCodingTodoIds != null
    ) {
      const sync = await syncCodingTodos(
        supabase,
        user.id,
        existing.id,
        input.completedCodingTodoIds,
      );
      if (!sync.ok) return sync;
      codingTodoPrevious = sync.previous;
      const composed = composeMusicSessionNote(note, sync.texts);
      if (!composed) {
        await revertCodingTodos(supabase, user.id, sync.previous);
        codingTodoPrevious = null;
        return { ok: false, error: "Anteckna vad du gjorde." };
      }
      if (composed.length > 500) {
        await revertCodingTodos(supabase, user.id, sync.previous);
        codingTodoPrevious = null;
        return { ok: false, error: "Håll anteckningen under 500 tecken." };
      }
      completionNote = composed;
    } else if (
      isHomeProjectWeeklyTaskKey(task.key) &&
      input.completedHomeTodoIds != null
    ) {
      const sync = await syncHomeProjectTodos(
        supabase,
        user.id,
        existing.id,
        input.completedHomeTodoIds,
      );
      if (!sync.ok) return sync;
      homeTodoPrevious = sync.previous;
      const composed = composeMusicSessionNote(note, sync.texts);
      if (!composed) {
        await revertHomeProjectTodos(supabase, user.id, sync.previous);
        homeTodoPrevious = null;
        return { ok: false, error: "Anteckna vad du gjorde." };
      }
      if (composed.length > 500) {
        await revertHomeProjectTodos(supabase, user.id, sync.previous);
        homeTodoPrevious = null;
        return { ok: false, error: "Håll anteckningen under 500 tecken." };
      }
      completionNote = composed;
    } else {
      if (!note) {
        return { ok: false, error: "Anteckna vad du gjorde." };
      }
      completionNote = note;
    }
  } else if (kind === "laundry") {
    if (input.laundryMode === "book") {
      const bookDate = (input.laundryBookDate ?? "").trim();
      const bookTime = parseLaundryBookTime(input.laundryBookTime ?? "");
      if (!isLocalISODate(bookDate)) {
        return { ok: false, error: "Välj vilken dag du har bokat." };
      }
      const today = todayLocalISO();
      if (bookDate < today) {
        return { ok: false, error: "Bokningen måste vara idag eller senare." };
      }
      if (diffDaysISO(today, bookDate) > LAUNDRY_BOOK_MAX_DAYS) {
        return { ok: false, error: "Bokningen ligger för långt fram." };
      }
      if (!bookTime) {
        return { ok: false, error: "Välj vilken tid du har bokat." };
      }
      laundryLoads = null;
      const bookingNote = formatLaundryBookingNote(bookDate, bookTime);
      const washRes = await upsertLaundryWashPlacement({
        supabase,
        userId: user.id,
        taskId: input.taskId,
        bookingPlacementId: existing.id,
        bookDate,
        bookTime,
      });
      if (!washRes.ok) return washRes;
      // Complete the weekly laundry as a booking (no loads). The wash
      // placement on the booked day is where loads are logged later.
      const { error } = await supabase
        .from("weekly_task_placements")
        .update({
          done_at: new Date().toISOString(),
          plan_note: bookingNote,
          note: (input.note ?? "").trim().slice(0, 500) || null,
          laundry_loads: null,
        })
        .eq("id", existing.id)
        .eq("user_id", user.id);
      if (error) return { ok: false, error: error.message };
      await keepOneOffOnCompletionWeek(supabase, user.id, input.taskId, input.weekStart);
      revalidatePath("/", "layout");
      revalidatePath("/year", "page");
      revalidatePath("/month", "page");
      return { ok: true };
    }
    const loads = input.laundryLoads;
    if (loads == null || !Number.isInteger(loads) || loads < 1 || loads > 30) {
      return { ok: false, error: "Ange antal tvättar (1–30)." };
    }
    laundryLoads = loads;
  } else if (kind === "music") {
    musicActivity =
      parseMusicActivity(input.musicActivity ?? null) ??
      parseMusicActivity(existing.music_activity);
    if (!musicActivity) {
      return { ok: false, error: "Välj vad du gjorde." };
    }

    const rawBand = (bandInput || existing.band || "").trim().slice(0, 80);
    if (musicActivityNeedsBand(musicActivity)) {
      band = rawBand || null;
    }

    resolvedMusicLogKind =
      musicLogKindFromActivity(musicActivity) ??
      (musicLogKind === "gig" || musicLogKind === "live" ? musicLogKind : null);

    if (musicActivityCreatesGig(musicActivity) || musicActivityCreatesLiveEvent(musicActivity)) {
      if (!musicTitle) {
        return { ok: false, error: "Skriv en titel." };
      }
      if (musicTitle.length > 120) {
        return { ok: false, error: "Håll titeln under 120 tecken." };
      }
      if (note.length > 280) {
        return { ok: false, error: "Håll kommentaren under 280 tecken." };
      }

      const rating = input.musicRating;
      if (
        rating != null &&
        (!Number.isInteger(rating) ||
          rating < GIG_RATING_MIN ||
          rating > GIG_RATING_MAX)
      ) {
        return { ok: false, error: "Betyget måste vara 1–10." };
      }

      const eventDate = addDaysISO(input.weekStart, existing.weekday - 1);
      const year = yearFromLocalISO(eventDate);
      const nowIso = new Date().toISOString();

      if (musicActivityCreatesGig(musicActivity)) {
        if (!band) {
          return { ok: false, error: "Välj band eller annan konstellation." };
        }

        if (isKnownMusicBand(band)) {
          const { data: last } = await supabase
            .from("gigs")
            .select("sort_order")
            .eq("user_id", user.id)
            .eq("year", year)
            .is("archived_at", null)
            .order("sort_order", { ascending: false })
            .limit(1)
            .maybeSingle();

          const { data: gig, error: gigError } = await supabase
            .from("gigs")
            .insert({
              user_id: user.id,
              year,
              band,
              title: musicTitle,
              event_date: eventDate,
              venue: musicPlace,
              note: eventNote || null,
              rating: rating ?? null,
              played_at: nowIso,
              sort_order: (last?.sort_order ?? -1) + 1,
            })
            .select("id")
            .single();
          if (gigError || !gig) {
            return {
              ok: false,
              error: gigError?.message ?? "Kunde inte spara spelningen.",
            };
          }
          gigId = gig.id;
        }
      } else {
        const { data: last } = await supabase
          .from("live_events")
          .select("sort_order")
          .eq("user_id", user.id)
          .eq("year", year)
          .is("archived_at", null)
          .order("sort_order", { ascending: false })
          .limit(1)
          .maybeSingle();

        const { data: liveEvent, error: liveError } = await supabase
          .from("live_events")
          .insert({
            user_id: user.id,
            year,
            kind: "concert",
            title: musicTitle,
            event_date: eventDate,
            location: musicPlace,
            note: eventNote || null,
            rating: rating ?? null,
            attended_at: nowIso,
            sort_order: (last?.sort_order ?? -1) + 1,
          })
          .select("id")
          .single();
        if (liveError || !liveEvent) {
          return {
            ok: false,
            error: liveError?.message ?? "Kunde inte spara live-spelningen.",
          };
        }
        liveEventId = liveEvent.id;
      }

      completionNote = musicTitle;
    } else {
      if (note.length > 500) {
        return { ok: false, error: "Håll kommentaren under 500 tecken." };
      }
      if (
        input.completedMusicTodoIds != null &&
        musicActivityHasTodos(musicActivity)
      ) {
        const sync = await syncMusicActivityTodos(
          supabase,
          user.id,
          existing.id,
          musicActivity,
          input.completedMusicTodoIds,
        );
        if (!sync.ok) return sync;
        musicTodoPrevious = sync.previous;
        const composed = composeMusicSessionNote(note, sync.texts);
        if (composed && composed.length > 500) {
          await revertMusicActivityTodos(supabase, user.id, sync.previous);
          return {
            ok: false,
            error:
              "Kommentaren och uppgifterna får tillsammans vara högst 500 tecken.",
          };
        }
        completionNote =
          composed ??
          existing.plan_note ??
          MUSIC_ACTIVITY_LABEL[musicActivity];
      } else {
        completionNote =
          note ||
          existing.plan_todo ||
          existing.plan_note ||
          MUSIC_ACTIVITY_LABEL[musicActivity];
      }
    }
  }

  // Any kind without a dedicated required text field may still carry an
  // optional free-text comment (simple, note, shop, laundry).
  if (completionNote == null && note) {
    completionNote = note.slice(0, 500);
  }

  const { error } = await supabase
    .from("weekly_task_placements")
    .update({
      done_at: new Date().toISOString(),
      plan_note: planNote || null,
      note: completionNote,
      shop_location:
        kind === "shop" || kind === "expense" ? shopLocation : null,
      shop_amount:
        kind === "shop" || kind === "expense" ? shopAmount : null,
      shop_amount_expr:
        kind === "shop" || kind === "expense" ? shopAmountExpr : null,
      spend_kind: kind === "shop" || kind === "expense" ? spendKind : null,
      laundry_loads: laundryLoads,
      band: kind === "music" ? band : null,
      music_activity: kind === "music" ? musicActivity : null,
      music_log_kind: kind === "music" ? resolvedMusicLogKind : null,
      gig_id: kind === "music" ? gigId : null,
      live_event_id: kind === "music" ? liveEventId : null,
      coding_project_id: isCodingWeeklyTaskKey(task.key)
        ? codingProjectId
        : null,
      ...(isCodingWeeklyTaskKey(task.key)
        ? { coding_activity: completedCodingActivity }
        : {}),
      game_id: isGameWeeklyTaskKey(task.key) ? gameId : null,
      game_location: isGameWeeklyTaskKey(task.key) ? gameLocation : null,
      ...(isRingWeeklyTaskKey(task.key)
        ? {
            call_person: callPerson,
            call_other_name: callOtherName,
            ...(input.callMet !== undefined ? { call_met: input.callMet } : {}),
          }
        : {}),
    })
    .eq("id", existing.id)
    .eq("user_id", user.id);
  if (error) {
    if (gigId) {
      await supabase.from("gigs").delete().eq("id", gigId).eq("user_id", user.id);
    }
    if (liveEventId) {
      await supabase
        .from("live_events")
        .delete()
        .eq("id", liveEventId)
        .eq("user_id", user.id);
    }
    if (musicTodoPrevious) {
      await revertMusicActivityTodos(supabase, user.id, musicTodoPrevious);
    }
    if (homeTodoPrevious) {
      await revertHomeProjectTodos(supabase, user.id, homeTodoPrevious);
    }
    if (shopTodoPrevious) {
      await revertShopTodos(supabase, user.id, shopTodoPrevious);
    }
    if (codingTodoPrevious) {
      await revertCodingTodos(supabase, user.id, codingTodoPrevious);
    }
    return { ok: false, error: error.message };
  }

  await keepOneOffOnCompletionWeek(supabase, user.id, input.taskId, input.weekStart);

  revalidatePath("/", "layout");
  revalidatePath("/year", "page");
  revalidatePath("/month", "page");
  return { ok: true };
}

/** Update the written completion text without changing done_at. */
export async function updateWeeklyTaskCompletionAction(input: {
  taskId: string;
  weekStart: string;
  placementId?: string;
  note?: string;
  shopLocation?: string;
  shopAmountExpr?: string;
  spendKind?: string | null;
  laundryLoads?: number;
  musicTitle?: string;
  /** Inner music tasks finished on this session. Omit to leave them unchanged. */
  completedMusicTodoIds?: string[];
  /** Inner Hemmaprojekt tasks finished on this session. Omit to leave them unchanged. */
  completedHomeTodoIds?: string[];
  /** Shopping-list items bought on this trip. Omit to leave them unchanged. */
  completedShopTodoIds?: string[];
  /** Inner Dev tasks finished on this session. Omit to leave them unchanged. */
  completedCodingTodoIds?: string[];
  callPerson?: string | null;
  callOtherName?: string | null;
  callMet?: boolean;
  codingActivity?: string | null;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Saknar uppgifts-id." };
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Veckan måste börja på en måndag." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: task } = await supabase
    .from("weekly_tasks")
    .select("completion_kind, key")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Uppgiften hittades inte." };

  let existing: {
    id: string;
    done_at: string | null;
    gig_id: string | null;
    live_event_id: string | null;
    music_log_kind: string | null;
    music_activity: string | null;
  } | null = null;

  if (input.placementId) {
    const { data } = await supabase
      .from("weekly_task_placements")
      .select("id, done_at, gig_id, live_event_id, music_log_kind, music_activity")
      .eq("id", input.placementId)
      .eq("user_id", user.id)
      .eq("task_id", input.taskId)
      .eq("week_start", input.weekStart)
      .maybeSingle();
    existing = data;
  } else {
    const { data } = await supabase
      .from("weekly_task_placements")
      .select("id, done_at, gig_id, live_event_id, music_log_kind, music_activity")
      .eq("user_id", user.id)
      .eq("task_id", input.taskId)
      .eq("week_start", input.weekStart)
      .maybeSingle();
    existing = data;
  }

  if (!existing) return { ok: false, error: "Placeringen hittades inte." };
  if (!existing.done_at) {
    return { ok: false, error: "Markera uppgiften klar först." };
  }

  const kind = task.completion_kind as WeeklyTaskCompletionKind;
  const note = (input.note ?? "").trim();
  const musicTitle = (input.musicTitle ?? "").trim();
  let musicTodoPrevious: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[] | null = null;
  let homeTodoPrevious: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[] | null = null;
  let shopTodoPrevious: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[] | null = null;
  let codingTodoPrevious: {
    id: string;
    done_at: string | null;
    done_placement_id: string | null;
  }[] | null = null;
  const patch: {
    note?: string | null;
    shop_location?: string | null;
    shop_amount?: number | null;
    shop_amount_expr?: string | null;
    spend_kind?: "food" | "private" | "shared" | null;
    laundry_loads?: number | null;
    call_person?: "mamma" | "sanna" | "farmor" | "ovrigt" | null;
    call_other_name?: string | null;
    call_met?: boolean;
    coding_activity?: "code" | "learn" | "friend" | null;
  } = {};

  if (kind === "shop" || kind === "expense") {
    const shopLocation = (input.shopLocation ?? "").trim();
    if (!shopLocation) {
      return {
        ok: false,
        error:
          kind === "expense"
            ? "Ange vad utgiften gällde."
            : "Ange var du handlade.",
      };
    }
    const rawExpr = (input.shopAmountExpr ?? "").trim();
    if (!rawExpr) {
      return {
        ok: false,
        error:
          kind === "expense"
            ? "Ange beloppet."
            : "Ange hur mycket du handlade för.",
      };
    }
    const parsed = parseShopAmountExpr(rawExpr);
    if (!parsed) {
      return {
        ok: false,
        error: "Ange beloppet (t.ex. 450 eller 45+120).",
      };
    }
    if (note.length > 500) {
      return { ok: false, error: "Håll kommentaren under 500 tecken." };
    }
    const spendKind = parseSpendKindFor(kind, input.spendKind ?? null);
    if (!spendKind) {
      return {
        ok: false,
        error:
          kind === "shop"
            ? "Välj om det är mat, privat eller delat."
            : "Välj om utgiften är privat eller delad.",
      };
    }
    patch.shop_location = shopLocation;
    patch.shop_amount = parsed.total;
    patch.shop_amount_expr = parsed.expression;
    patch.spend_kind = spendKind;
    patch.note = note || null;
    if (kind === "shop" && input.completedShopTodoIds != null) {
      const sync = await syncShopTodos(
        supabase,
        user.id,
        existing.id,
        input.completedShopTodoIds,
      );
      if (!sync.ok) return sync;
      shopTodoPrevious = sync.previous;
      const composed = composeMusicSessionNote(note, sync.texts);
      if (composed && composed.length > 500) {
        await revertShopTodos(supabase, user.id, sync.previous);
        shopTodoPrevious = null;
        return {
          ok: false,
          error:
            "Kommentaren och inköpen får tillsammans vara högst 500 tecken.",
        };
      }
      patch.note = composed;
    }
  } else if (kind === "journal") {
    if (note.length > 500) {
      return { ok: false, error: "Håll anteckningen under 500 tecken." };
    }
    if (isRingWeeklyTaskKey(task.key)) {
      const callPerson = parseRingPerson(input.callPerson ?? null);
      if (!callPerson) {
        return { ok: false, error: "Välj vem du ringde." };
      }
      const other = (input.callOtherName ?? "").trim().slice(0, 80);
      patch.call_person = callPerson;
      patch.call_other_name =
        callPerson === "ovrigt" && other ? other : null;
      if (input.callMet !== undefined) patch.call_met = input.callMet;
      patch.note = note || null;
    } else if (isCodingWeeklyTaskKey(task.key)) {
      const codingActivity = parseCodingActivity(input.codingActivity ?? null);
      if (!codingActivity) {
        return { ok: false, error: "Välj kodning, lära eller friend kod." };
      }
      patch.coding_activity = codingActivity;
      if (input.completedCodingTodoIds != null) {
        const sync = await syncCodingTodos(
          supabase,
          user.id,
          existing.id,
          input.completedCodingTodoIds,
        );
        if (!sync.ok) return sync;
        codingTodoPrevious = sync.previous;
        const composed = composeMusicSessionNote(note, sync.texts);
        if (!composed) {
          await revertCodingTodos(supabase, user.id, sync.previous);
          codingTodoPrevious = null;
          return { ok: false, error: "Anteckna vad du gjorde." };
        }
        if (composed.length > 500) {
          await revertCodingTodos(supabase, user.id, sync.previous);
          codingTodoPrevious = null;
          return { ok: false, error: "Håll anteckningen under 500 tecken." };
        }
        patch.note = composed;
      } else {
        if (!note) return { ok: false, error: "Anteckna vad du gjorde." };
        patch.note = note;
      }
    } else if (
      isHomeProjectWeeklyTaskKey(task.key) &&
      input.completedHomeTodoIds != null
    ) {
      const sync = await syncHomeProjectTodos(
        supabase,
        user.id,
        existing.id,
        input.completedHomeTodoIds,
      );
      if (!sync.ok) return sync;
      homeTodoPrevious = sync.previous;
      const composed = composeMusicSessionNote(note, sync.texts);
      if (!composed) {
        await revertHomeProjectTodos(supabase, user.id, sync.previous);
        homeTodoPrevious = null;
        return { ok: false, error: "Anteckna vad du gjorde." };
      }
      if (composed.length > 500) {
        await revertHomeProjectTodos(supabase, user.id, sync.previous);
        homeTodoPrevious = null;
        return { ok: false, error: "Håll anteckningen under 500 tecken." };
      }
      patch.note = composed;
    } else {
      if (!note) return { ok: false, error: "Anteckna vad du gjorde." };
      patch.note = note;
    }
  } else if (kind === "laundry") {
    const loads = input.laundryLoads;
    if (note.length > 500) {
      return { ok: false, error: "Håll kommentaren under 500 tecken." };
    }
    if (loads != null) {
      if (!Number.isInteger(loads) || loads < 1 || loads > 30) {
        return { ok: false, error: "Ange antal tvättar (1–30)." };
      }
      patch.laundry_loads = loads;
    }
    patch.note = note || null;
  } else if (kind === "music") {
    const isLoggedEvent =
      existing.music_log_kind === "gig" || existing.music_log_kind === "live";
    if (isLoggedEvent) {
      if (!musicTitle) return { ok: false, error: "Skriv en titel." };
      if (musicTitle.length > 120) {
        return { ok: false, error: "Håll titeln under 120 tecken." };
      }
      if (note.length > 280) {
        return { ok: false, error: "Håll kommentaren under 280 tecken." };
      }
      patch.note = musicTitle;
      if (existing.gig_id) {
        const { error: gigError } = await supabase
          .from("gigs")
          .update({
            title: musicTitle,
            ...(input.note !== undefined ? { note: note.slice(0, 280) || null } : {}),
          })
          .eq("id", existing.gig_id)
          .eq("user_id", user.id);
        if (gigError) return { ok: false, error: gigError.message };
      }
      if (existing.live_event_id) {
        const { error: liveError } = await supabase
          .from("live_events")
          .update({
            title: musicTitle,
            ...(input.note !== undefined ? { note: note.slice(0, 280) || null } : {}),
          })
          .eq("id", existing.live_event_id)
          .eq("user_id", user.id);
        if (liveError) return { ok: false, error: liveError.message };
      }
    } else {
      if (note.length > 500) {
        return { ok: false, error: "Håll kommentaren under 500 tecken." };
      }
      const activity = parseMusicActivity(existing.music_activity);
      if (
        input.completedMusicTodoIds != null &&
        musicActivityHasTodos(activity)
      ) {
        const sync = await syncMusicActivityTodos(
          supabase,
          user.id,
          existing.id,
          activity,
          input.completedMusicTodoIds,
        );
        if (!sync.ok) return sync;
        musicTodoPrevious = sync.previous;
        const composed = composeMusicSessionNote(note, sync.texts);
        if (composed && composed.length > 500) {
          await revertMusicActivityTodos(supabase, user.id, sync.previous);
          return {
            ok: false,
            error:
              "Kommentaren och uppgifterna får tillsammans vara högst 500 tecken.",
          };
        }
        patch.note = composed;
      } else {
        patch.note = note || null;
      }
    }
  } else {
    if (note.length > 500) {
      return { ok: false, error: "Håll kommentaren under 500 tecken." };
    }
    patch.note = note || null;
  }

  const { error } = await supabase
    .from("weekly_task_placements")
    .update(patch)
    .eq("id", existing.id)
    .eq("user_id", user.id)
    .not("done_at", "is", null);
  if (error) {
    if (musicTodoPrevious) {
      await revertMusicActivityTodos(supabase, user.id, musicTodoPrevious);
    }
    if (homeTodoPrevious) {
      await revertHomeProjectTodos(supabase, user.id, homeTodoPrevious);
    }
    if (shopTodoPrevious) {
      await revertShopTodos(supabase, user.id, shopTodoPrevious);
    }
    if (codingTodoPrevious) {
      await revertCodingTodos(supabase, user.id, codingTodoPrevious);
    }
    return { ok: false, error: error.message };
  }

  revalidatePath("/", "layout");
  revalidatePath("/year", "page");
  revalidatePath("/month", "page");
  return { ok: true };
}

export async function uncompleteWeeklyTaskAction(input: {
  taskId: string;
  weekStart: string;
  placementId?: string;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Saknar uppgifts-id." };
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Veckan måste börja på en måndag." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  let existing: {
    id: string;
    gig_id: string | null;
    live_event_id: string | null;
  } | null = null;

  if (input.placementId) {
    const { data } = await supabase
      .from("weekly_task_placements")
      .select("id, gig_id, live_event_id")
      .eq("id", input.placementId)
      .eq("user_id", user.id)
      .eq("task_id", input.taskId)
      .eq("week_start", input.weekStart)
      .maybeSingle();
    existing = data;
  } else {
    const { data } = await supabase
      .from("weekly_task_placements")
      .select("id, gig_id, live_event_id")
      .eq("user_id", user.id)
      .eq("task_id", input.taskId)
      .eq("week_start", input.weekStart)
      .maybeSingle();
    existing = data;
  }
  if (!existing) return { ok: false, error: "Uppgiften hittades inte." };

  const { error } = await supabase
    .from("weekly_task_placements")
    .update({
      done_at: null,
      note: null,
      shop_location: null,
      shop_amount: null,
      shop_amount_expr: null,
      laundry_loads: null,
      music_log_kind: null,
      gig_id: null,
      live_event_id: null,
      coding_project_id: null,
    })
    .eq("id", existing.id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  await supabase
    .from("music_activity_todos")
    .update({ done_at: null, done_placement_id: null })
    .eq("user_id", user.id)
    .eq("done_placement_id", existing.id);

  await supabase
    .from("home_project_todos")
    .update({ done_at: null, done_placement_id: null })
    .eq("user_id", user.id)
    .eq("done_placement_id", existing.id);

  await supabase
    .from("shop_todos")
    .update({ done_at: null, done_placement_id: null })
    .eq("user_id", user.id)
    .eq("done_placement_id", existing.id);

  await supabase
    .from("coding_todos")
    .update({ done_at: null, done_placement_id: null })
    .eq("user_id", user.id)
    .eq("done_placement_id", existing.id);

  await supabase
    .from("weekly_task_placements")
    .delete()
    .eq("user_id", user.id)
    .eq("laundry_booked_from_id", existing.id)
    .is("done_at", null);

  if (existing.gig_id) {
    await supabase
      .from("gigs")
      .delete()
      .eq("id", existing.gig_id)
      .eq("user_id", user.id);
  }
  if (existing.live_event_id) {
    await supabase
      .from("live_events")
      .delete()
      .eq("id", existing.live_event_id)
      .eq("user_id", user.id);
  }

  revalidatePath("/", "layout");
  revalidatePath("/year", "page");
  revalidatePath("/month", "page");
  return { ok: true };
}

/** Toggle the done state for a weekly task placement on a given week. */
export async function toggleWeeklyTaskDoneAction(input: {
  taskId: string;
  weekStart: string;
  done: boolean;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Week must start on a Monday." };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  // Must be placed first.
  const { data: existing } = await supabase
    .from("weekly_task_placements")
    .select("id")
    .eq("user_id", user.id)
    .eq("task_id", input.taskId)
    .eq("week_start", input.weekStart)
    .maybeSingle();
  if (!existing) {
    return { ok: false, error: "Place the task on a day first." };
  }

  const { error } = await supabase
    .from("weekly_task_placements")
    .update(
      input.done
        ? { done_at: new Date().toISOString() }
        : {
            done_at: null,
            plan_note: null,
            note: null,
            shop_location: null,
            shop_amount: null,
            shop_amount_expr: null,
            laundry_loads: null,
            band: null,
          },
    )
    .eq("id", existing.id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  if (input.done) {
    const { data: task } = await supabase
      .from("weekly_tasks")
      .select("single_week_start, key")
      .eq("id", input.taskId)
      .eq("user_id", user.id)
      .maybeSingle();
    // Recurring user-created tasks (no system key, not a one-off) are archived
    // once done. One-offs (single_week_start set) are kept so they stay in
    // "Dagens plan" as a checked-off row and are recorded in the diary.
    if (task?.key == null && !task?.single_week_start) {
      await supabase
        .from("weekly_tasks")
        .update({ archived_at: new Date().toISOString() })
        .eq("id", input.taskId)
        .eq("user_id", user.id);
    } else if (task?.single_week_start) {
      await keepOneOffOnCompletionWeek(
        supabase,
        user.id,
        input.taskId,
        input.weekStart,
      );
    }
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

// ============================================================================
// Weekly task checklist (music tasks)
// ============================================================================

export async function addWeeklyTaskChecklistItemAction(input: {
  taskId: string;
  text: string;
}): Promise<ActionResult> {
  const text = (input.text ?? "").trim();
  if (!text) return { ok: false, error: "Skriv en uppgift." };
  if (text.length > 200) return { ok: false, error: "Max 200 tecken." };
  if (!input.taskId) return { ok: false, error: "Saknar uppgifts-id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: task } = await supabase
    .from("weekly_tasks")
    .select("id")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Uppgiften hittades inte." };

  const { data: maxRow } = await supabase
    .from("weekly_task_checklist_items")
    .select("sort_order")
    .eq("task_id", input.taskId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextOrder = (maxRow?.sort_order ?? -1) + 1;

  const { error } = await supabase.from("weekly_task_checklist_items").insert({
    user_id: user.id,
    task_id: input.taskId,
    text,
    sort_order: nextOrder,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateWeeklyTaskChecklistItemAction(input: {
  itemId: string;
  text: string;
}): Promise<ActionResult> {
  const text = (input.text ?? "").trim();
  if (!text) return { ok: false, error: "Skriv en uppgift." };
  if (text.length > 200) return { ok: false, error: "Max 200 tecken." };
  if (!input.itemId) return { ok: false, error: "Saknar id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { error } = await supabase
    .from("weekly_task_checklist_items")
    .update({ text })
    .eq("id", input.itemId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function toggleWeeklyTaskChecklistItemAction(input: {
  itemId: string;
  localDate: string;
  done: boolean;
  note?: string | null;
}): Promise<ActionResult> {
  if (!input.itemId) return { ok: false, error: "Saknar id." };
  if (!ISO_DATE_RE.test(input.localDate)) {
    return { ok: false, error: "Ogiltigt datum." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: item } = await supabase
    .from("weekly_task_checklist_items")
    .select("id")
    .eq("id", input.itemId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!item) return { ok: false, error: "Uppgiften hittades inte." };

  if (!input.done) {
    const { error } = await supabase
      .from("weekly_task_checklist_completions")
      .delete()
      .eq("checklist_item_id", input.itemId)
      .eq("local_date", input.localDate)
      .eq("user_id", user.id);
    if (error) return { ok: false, error: error.message };
  } else {
    const note = (input.note ?? "").trim() || null;
    if (note && note.length > 500) {
      return { ok: false, error: "Håll kommentaren under 500 tecken." };
    }
    const { data: existing } = await supabase
      .from("weekly_task_checklist_completions")
      .select("done_at")
      .eq("checklist_item_id", input.itemId)
      .eq("local_date", input.localDate)
      .eq("user_id", user.id)
      .maybeSingle();
    const { error } = await supabase.from("weekly_task_checklist_completions").upsert(
      {
        user_id: user.id,
        checklist_item_id: input.itemId,
        local_date: input.localDate,
        note,
        done_at: existing?.done_at ?? new Date().toISOString(),
      },
      { onConflict: "checklist_item_id,local_date" },
    );
    if (error) return { ok: false, error: error.message };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteWeeklyTaskChecklistItemAction(
  itemId: string,
): Promise<ActionResult> {
  if (!itemId) return { ok: false, error: "Saknar id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { error } = await supabase
    .from("weekly_task_checklist_items")
    .delete()
    .eq("id", itemId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

// ============================================================================
// Monthly tasks
// ============================================================================

export async function createMonthlyTaskAction(input: {
  title: string;
  categoryId?: string | null;
  dayOfMonth?: number | null;
  notes?: string;
  icon?: string;
  accent?: string;
}): Promise<ActionResult> {
  const title = cleanTitle(input.title, 80);
  if (!title) return { ok: false, error: "Title is required." };

  let dayOfMonth: number | null = null;
  if (input.dayOfMonth !== null && input.dayOfMonth !== undefined) {
    const n = Math.round(Number(input.dayOfMonth));
    if (!Number.isFinite(n) || n < 1 || n > 31) {
      return { ok: false, error: "Day of month must be 1–31." };
    }
    dayOfMonth = n;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: maxRow } = await supabase
    .from("monthly_tasks")
    .select("sort_order")
    .eq("user_id", user.id)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextOrder = (maxRow?.sort_order ?? -1) + 1;

  const completionKind = await monthlyCompletionKindForCategory(
    supabase,
    user.id,
    input.categoryId,
  );

  const { error } = await supabase.from("monthly_tasks").insert({
    user_id: user.id,
    category_id: input.categoryId ?? null,
    title,
    notes: input.notes?.trim() || null,
    day_of_month: dayOfMonth,
    icon: cleanIcon(input.icon),
    accent: cleanAccent(input.accent),
    sort_order: nextOrder,
    ...(completionKind ? { completion_kind: completionKind } : {}),
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function createOneOffMonthlyTaskAction(input: {
  title: string;
  monthStart: string;
  categoryId?: string | null;
  dayOfMonth?: number | null;
  notes?: string;
  icon?: string;
  accent?: string;
}): Promise<ActionResult> {
  const title = cleanTitle(input.title, 80);
  if (!title) return { ok: false, error: "Title is required." };
  if (!MONTH_START_RE.test(input.monthStart)) {
    return { ok: false, error: "Invalid month." };
  }

  let dayOfMonth: number | null = null;
  if (input.dayOfMonth !== null && input.dayOfMonth !== undefined) {
    const n = Math.round(Number(input.dayOfMonth));
    if (!Number.isFinite(n) || n < 1 || n > 31) {
      return { ok: false, error: "Day of month must be 1–31." };
    }
    dayOfMonth = n;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  if (input.categoryId) {
    const err = await validateCategoryScope(
      supabase,
      user.id,
      input.categoryId,
      "task",
    );
    if (err) return { ok: false, error: err };
  }

  const { data: maxRow } = await supabase
    .from("monthly_tasks")
    .select("sort_order")
    .eq("user_id", user.id)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextOrder = (maxRow?.sort_order ?? -1) + 1;

  const completionKind =
    (await monthlyCompletionKindForCategory(
      supabase,
      user.id,
      input.categoryId,
    )) ?? "simple";

  const { error } = await supabase.from("monthly_tasks").insert({
    user_id: user.id,
    category_id: input.categoryId ?? null,
    title,
    notes: input.notes?.trim() || null,
    day_of_month: dayOfMonth,
    icon: cleanIcon(input.icon),
    accent: cleanAccent(input.accent),
    sort_order: nextOrder,
    single_month_start: input.monthStart,
    completion_kind: completionKind,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateMonthlyTaskAction(input: {
  id: string;
  title?: string;
  categoryId?: string | null;
  dayOfMonth?: number | null;
  notes?: string | null;
  icon?: string;
  accent?: string;
  defaultAmountKr?: number | null;
}): Promise<ActionResult> {
  if (!input.id) return { ok: false, error: "Missing task id." };

  const patch: MonthlyTaskUpdate = {};
  if (input.title !== undefined) {
    const title = cleanTitle(input.title, 80);
    if (!title) return { ok: false, error: "Title is required." };
    patch.title = title;
  }
  if (input.categoryId !== undefined) patch.category_id = input.categoryId ?? null;
  if (input.dayOfMonth !== undefined) {
    if (input.dayOfMonth === null) {
      patch.day_of_month = null;
    } else {
      const n = Math.round(Number(input.dayOfMonth));
      if (!Number.isFinite(n) || n < 1 || n > 31) {
        return { ok: false, error: "Day of month must be 1–31." };
      }
      patch.day_of_month = n;
    }
  }
  if (input.notes !== undefined) {
    patch.notes = input.notes ? input.notes.trim() || null : null;
  }
  if (input.icon !== undefined) patch.icon = cleanIcon(input.icon);
  if (input.accent !== undefined) patch.accent = cleanAccent(input.accent);
  if (input.defaultAmountKr !== undefined) {
    if (input.defaultAmountKr === null) {
      patch.default_amount_kr = null;
    } else if (!Number.isFinite(input.defaultAmountKr) || input.defaultAmountKr < 0) {
      return { ok: false, error: "Kostnaden måste vara 0 eller mer." };
    } else {
      patch.default_amount_kr = Math.round(input.defaultAmountKr * 100) / 100;
    }
  }

  if (Object.keys(patch).length === 0) return { ok: true };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { error } = await supabase
    .from("monthly_tasks")
    .update(patch)
    .eq("id", input.id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setMonthlyTaskEnabledAction(input: {
  taskId: string;
  enabled: boolean;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: task } = await supabase
    .from("monthly_tasks")
    .select("single_month_start")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Task not found." };
  if (task.single_month_start) {
    return { ok: false, error: "Engångsuppgifter tas bort i stället för att stängas av." };
  }

  const { error } = await supabase
    .from("monthly_tasks")
    .update({ enabled: input.enabled })
    .eq("id", input.taskId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function archiveMonthlyTaskAction(id: string): Promise<ActionResult> {
  if (!id) return { ok: false, error: "Missing task id." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { error } = await supabase
    .from("monthly_tasks")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

async function upsertMonthlyBillSchedule(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  taskId: string,
  monthStart: string,
  scheduledDayOfMonth: number | null,
  scheduledWeekStart: string | null,
  isUnscheduled: boolean,
): Promise<ActionResult> {
  const { data: existing } = await supabase
    .from("monthly_task_completions")
    .select("id")
    .eq("user_id", userId)
    .eq("task_id", taskId)
    .eq("month_start", monthStart)
    .eq("is_instance", false)
    .maybeSingle();

  const payload = {
    scheduled_day_of_month: scheduledDayOfMonth,
    scheduled_week_start: scheduledWeekStart,
    is_unscheduled: isUnscheduled,
  };

  if (existing) {
    const { error } = await supabase
      .from("monthly_task_completions")
      .update(payload)
      .eq("id", existing.id)
      .eq("user_id", userId);
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase.from("monthly_task_completions").insert({
      user_id: userId,
      task_id: taskId,
      month_start: monthStart,
      done_at: null,
      ...payload,
    });
    if (error) return { ok: false, error: error.message };
  }

  if (scheduledDayOfMonth != null) {
    const { data: task } = await supabase
      .from("monthly_tasks")
      .select("paid_alone")
      .eq("id", taskId)
      .eq("user_id", userId)
      .maybeSingle();
    if (task?.paid_alone) {
      const { error } = await supabase
        .from("monthly_tasks")
        .update({ day_of_month: scheduledDayOfMonth })
        .eq("id", taskId)
        .eq("user_id", userId);
      if (error) return { ok: false, error: error.message };
    }
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Set this month's cost for a bill without marking it done. */
export async function setMonthlyBillAmountAction(input: {
  taskId: string;
  monthStart: string;
  amountKr: number | null;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };
  if (!MONTH_START_RE.test(input.monthStart)) {
    return { ok: false, error: "Invalid month." };
  }
  if (
    input.amountKr != null &&
    (!Number.isFinite(input.amountKr) || input.amountKr < 0)
  ) {
    return { ok: false, error: "Kostnaden måste vara 0 eller mer." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: task } = await supabase
    .from("monthly_tasks")
    .select("completion_kind")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Task not found." };

  const amount =
    input.amountKr != null ? Math.round(input.amountKr * 100) / 100 : null;

  if (task.completion_kind === "amount") {
    if (amount == null) {
      return toggleMonthlyTaskDoneAction({
        taskId: input.taskId,
        monthStart: input.monthStart,
        done: false,
      });
    }
    return toggleMonthlyTaskDoneAction({
      taskId: input.taskId,
      monthStart: input.monthStart,
      done: true,
      amount,
    });
  }

  const { data: existing } = await supabase
    .from("monthly_task_completions")
    .select("id")
    .eq("user_id", user.id)
    .eq("task_id", input.taskId)
    .eq("month_start", input.monthStart)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from("monthly_task_completions")
      .update({ amount })
      .eq("id", existing.id)
      .eq("user_id", user.id);
    if (error) return { ok: false, error: error.message };
  } else if (amount != null) {
    const { error } = await supabase.from("monthly_task_completions").insert({
      user_id: user.id,
      task_id: input.taskId,
      month_start: input.monthStart,
      done_at: null,
      amount,
    });
    if (error) return { ok: false, error: error.message };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Set which day of the month a bill is due (month plan). */
export async function scheduleMonthlyBillDayAction(input: {
  taskId: string;
  monthStart: string;
  dayOfMonth: number | null;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };
  if (!MONTH_START_RE.test(input.monthStart)) {
    return { ok: false, error: "Invalid month." };
  }
  if (
    input.dayOfMonth != null &&
    (input.dayOfMonth < 1 || input.dayOfMonth > 31)
  ) {
    return { ok: false, error: "Invalid day." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  if (input.dayOfMonth == null) {
    return upsertMonthlyBillSchedule(
      supabase,
      user.id,
      input.taskId,
      input.monthStart,
      null,
      null,
      true,
    );
  }

  const weekStart = weekStartISO(
    parseLocalISO(dateInMonth(input.monthStart, input.dayOfMonth)),
  );

  return upsertMonthlyBillSchedule(
    supabase,
    user.id,
    input.taskId,
    input.monthStart,
    input.dayOfMonth,
    weekStart,
    false,
  );
}

/** Plan a monthly task on a week and/or day from the month board. */
export async function scheduleMonthlyTaskPlanAction(input: {
  taskId: string;
  monthStart: string;
  weekStart: string | null;
  dayOfMonth: number | null;
  occasion?: string;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };
  if (!MONTH_START_RE.test(input.monthStart)) {
    return { ok: false, error: "Invalid month." };
  }
  if (
    input.dayOfMonth != null &&
    (input.dayOfMonth < 1 || input.dayOfMonth > 31)
  ) {
    return { ok: false, error: "Ogiltig dag." };
  }
  if (input.weekStart != null && !ISO_DATE_RE.test(input.weekStart)) {
    return { ok: false, error: "Ogiltig vecka." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: monthlyTask } = await supabase
    .from("monthly_tasks")
    .select("is_repeatable, key")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (
    monthlyTask &&
    isMonthlyTaskRepeatable({
      isRepeatable: monthlyTask.is_repeatable,
      key: monthlyTask.key,
    })
  ) {
    if (input.dayOfMonth == null) return { ok: true };
    return addMonthlyTaskInstanceAction({
      taskId: input.taskId,
      monthStart: input.monthStart,
      dayOfMonth: input.dayOfMonth,
      occasion: input.occasion ?? "",
    });
  }

  if (input.weekStart == null && input.dayOfMonth == null) {
    return upsertMonthlyBillSchedule(
      supabase,
      user.id,
      input.taskId,
      input.monthStart,
      null,
      null,
      true,
    );
  }

  if (input.dayOfMonth != null) {
    const weekStart = weekStartISO(
      parseLocalISO(dateInMonth(input.monthStart, input.dayOfMonth)),
    );
    return upsertMonthlyBillSchedule(
      supabase,
      user.id,
      input.taskId,
      input.monthStart,
      input.dayOfMonth,
      weekStart,
      false,
    );
  }

  return upsertMonthlyBillSchedule(
    supabase,
    user.id,
    input.taskId,
    input.monthStart,
    null,
    input.weekStart,
    false,
  );
}

/** Copy last month's schedule (and bill amounts) into a future month plan. */
export async function copyMonthPlanFromPreviousAction(input: {
  monthStart: string;
}): Promise<ActionResult> {
  if (!MONTH_START_RE.test(input.monthStart)) {
    return { ok: false, error: "Invalid month." };
  }

  const prevMonthStart = shiftMonthStartISO(input.monthStart, -1);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const [tasksRes, targetCompletionsRes, prevCompletionsRes] =
    await Promise.all([
      supabase
        .from("monthly_tasks")
        .select("id, day_of_month, single_month_start, is_repeatable")
        .eq("user_id", user.id)
        .is("archived_at", null),
      supabase
        .from("monthly_task_completions")
        .select(
          "id, task_id, scheduled_day_of_month, scheduled_week_start, is_unscheduled, done_at",
        )
        .eq("user_id", user.id)
        .eq("month_start", input.monthStart),
      supabase
        .from("monthly_task_completions")
        .select(
          "id, task_id, scheduled_day_of_month, scheduled_week_start, is_unscheduled, amount",
        )
        .eq("user_id", user.id)
        .eq("month_start", prevMonthStart),
    ]);

  const targetByTask = new Map(
    (targetCompletionsRes.data ?? []).map((r) => [r.task_id, r]),
  );
  const prevByTask = new Map(
    (prevCompletionsRes.data ?? []).map((r) => [r.task_id, r]),
  );

  let copied = 0;

  for (const task of tasksRes.data ?? []) {
    if (task.single_month_start && task.single_month_start !== input.monthStart) {
      continue;
    }
    if (task.is_repeatable) continue;
    if (task.day_of_month != null) continue;

    const target = targetByTask.get(task.id);
    if (target?.done_at) continue;
    if (
      target?.scheduled_day_of_month != null ||
      target?.scheduled_week_start != null
    ) {
      continue;
    }
    if (target?.is_unscheduled) continue;

    const prev = prevByTask.get(task.id);
    if (!prev || prev.is_unscheduled) continue;
    if (prev.scheduled_day_of_month == null && !prev.scheduled_week_start) {
      continue;
    }

    let scheduledDay: number | null = prev.scheduled_day_of_month;
    let scheduledWeek: string | null = null;

    if (scheduledDay != null) {
      scheduledWeek = weekStartISO(
        parseLocalISO(dateInMonth(input.monthStart, scheduledDay)),
      );
    } else if (prev.scheduled_week_start) {
      const prevWeeks = weeksInMonth(prevMonthStart);
      const targetWeeks = weeksInMonth(input.monthStart);
      const idx = prevWeeks.indexOf(prev.scheduled_week_start);
      scheduledWeek =
        idx >= 0
          ? targetWeeks[Math.min(idx, targetWeeks.length - 1)]
          : targetWeeks[0];
    }

    const payload = {
      scheduled_day_of_month: scheduledDay,
      scheduled_week_start: scheduledWeek,
      is_unscheduled: false,
      ...(prev.amount != null ? { amount: Number(prev.amount) } : {}),
    };

    if (target) {
      const { error } = await supabase
        .from("monthly_task_completions")
        .update(payload)
        .eq("id", target.id)
        .eq("user_id", user.id);
      if (error) return { ok: false, error: error.message };
    } else {
      const { error } = await supabase.from("monthly_task_completions").insert({
        user_id: user.id,
        task_id: task.id,
        month_start: input.monthStart,
        done_at: null,
        ...payload,
      });
      if (error) return { ok: false, error: error.message };
    }
    copied += 1;
  }

  if (copied === 0) {
    return {
      ok: false,
      error: "Inget att kopiera — förra månaden saknar plan eller den här månaden är redan planerad.",
    };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Place a monthly bill on a weekday in the unified week board. */
export async function placeMonthlyBillFromWeekAction(input: {
  taskId: string;
  weekStart: string;
  weekday: Weekday;
  occasion?: string;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };
  if (!ISO_DATE_RE.test(input.weekStart)) {
    return { ok: false, error: "Invalid week." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const localDate = addDaysISO(input.weekStart, input.weekday - 1);
  const monthStart = monthStartFromDate(localDate);
  const dayOfMonth = Number(localDate.split("-")[2]);

  const daySortOrder = await nextWeekDaySortOrder(
    user.id,
    input.weekStart,
    input.weekday,
  );

  const { data: task } = await supabase
    .from("monthly_tasks")
    .select("is_repeatable, key")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Uppgiften hittades inte." };

  if (isMonthlyTaskRepeatable({ isRepeatable: task.is_repeatable, key: task.key })) {
    const occasionRaw = (input.occasion ?? "").trim();
    if (occasionRaw.length > 80) {
      return { ok: false, error: "Håll festnamnet under 80 tecken." };
    }
    const { error } = await supabase.from("monthly_task_completions").insert({
      user_id: user.id,
      task_id: input.taskId,
      month_start: monthStart,
      done_at: null,
      scheduled_day_of_month: dayOfMonth,
      scheduled_week_start: input.weekStart,
      is_unscheduled: false,
      is_instance: true,
      day_sort_order: daySortOrder,
      occasion: occasionRaw || null,
    });
    if (error) return { ok: false, error: error.message };
    revalidatePath("/", "layout");
    return { ok: true };
  }

  const scheduleRes = await upsertMonthlyBillSchedule(
    supabase,
    user.id,
    input.taskId,
    monthStart,
    dayOfMonth,
    input.weekStart,
    false,
  );
  if (!scheduleRes.ok) return scheduleRes;

  const { error } = await supabase
    .from("monthly_task_completions")
    .update({ day_sort_order: daySortOrder })
    .eq("user_id", user.id)
    .eq("task_id", input.taskId)
    .eq("month_start", monthStart)
    .eq("is_instance", false);

  if (error) return { ok: false, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Move a monthly task from a weekday back to the week backlog. */
export async function unplaceMonthlyBillFromWeekAction(input: {
  taskId: string;
  monthStart: string;
  weekStart: string;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };
  if (!MONTH_START_RE.test(input.monthStart)) {
    return { ok: false, error: "Invalid month." };
  }
  if (!ISO_DATE_RE.test(input.weekStart)) {
    return { ok: false, error: "Invalid week." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  return upsertMonthlyBillSchedule(
    supabase,
    user.id,
    input.taskId,
    input.monthStart,
    null,
    input.weekStart,
    false,
  );
}

export async function moveMonthlyTaskInstanceAction(input: {
  completionId: string;
  weekStart: string;
  weekday: Weekday;
}): Promise<ActionResult> {
  if (!input.completionId) return { ok: false, error: "Saknar tillfälle." };
  if (!ISO_DATE_RE.test(input.weekStart)) {
    return { ok: false, error: "Invalid week." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const localDate = addDaysISO(input.weekStart, input.weekday - 1);
  const monthStart = monthStartFromDate(localDate);
  const dayOfMonth = Number(localDate.split("-")[2]);
  const daySortOrder = await nextWeekDaySortOrder(
    user.id,
    input.weekStart,
    input.weekday,
  );

  const { error } = await supabase
    .from("monthly_task_completions")
    .update({
      month_start: monthStart,
      scheduled_day_of_month: dayOfMonth,
      scheduled_week_start: input.weekStart,
      is_unscheduled: false,
      day_sort_order: daySortOrder,
    })
    .eq("id", input.completionId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function scheduleMonthlyTaskInstanceDayAction(input: {
  completionId: string;
  monthStart: string;
  dayOfMonth: number;
}): Promise<ActionResult> {
  if (!input.completionId) return { ok: false, error: "Saknar tillfälle." };
  if (!MONTH_START_RE.test(input.monthStart)) {
    return { ok: false, error: "Invalid month." };
  }
  if (input.dayOfMonth < 1 || input.dayOfMonth > 31) {
    return { ok: false, error: "Ogiltig dag." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const localDate = dateInMonth(input.monthStart, input.dayOfMonth);
  const weekStart = weekStartISO(parseLocalISO(localDate));
  const weekday = isoWeekdayFromLocalISO(localDate) as Weekday;
  const daySortOrder = await nextWeekDaySortOrder(
    user.id,
    weekStart,
    weekday,
  );

  const { error } = await supabase
    .from("monthly_task_completions")
    .update({
      month_start: input.monthStart,
      scheduled_day_of_month: input.dayOfMonth,
      scheduled_week_start: weekStart,
      is_unscheduled: false,
      day_sort_order: daySortOrder,
    })
    .eq("id", input.completionId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteMonthlyTaskInstanceAction(input: {
  completionId: string;
}): Promise<ActionResult> {
  if (!input.completionId) return { ok: false, error: "Saknar tillfälle." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: row } = await supabase
    .from("monthly_task_completions")
    .select("id, task_id")
    .eq("id", input.completionId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!row) return { ok: false, error: "Tillfället hittades inte." };

  const { data: task } = await supabase
    .from("monthly_tasks")
    .select("is_repeatable, key")
    .eq("id", row.task_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (
    !task ||
    !isMonthlyTaskRepeatable({
      isRepeatable: task.is_repeatable,
      key: task.key,
    })
  ) {
    return { ok: false, error: "Bara festtillfällen kan avplaneras så." };
  }

  const { error } = await supabase
    .from("monthly_task_completions")
    .delete()
    .eq("id", input.completionId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function addMonthlyTaskInstanceAction(input: {
  taskId: string;
  monthStart: string;
  dayOfMonth: number;
  occasion: string;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Saknar uppgift." };
  if (!MONTH_START_RE.test(input.monthStart)) {
    return { ok: false, error: "Invalid month." };
  }
  if (input.dayOfMonth < 1 || input.dayOfMonth > 31) {
    return { ok: false, error: "Ogiltig dag." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: task } = await supabase
    .from("monthly_tasks")
    .select("is_repeatable, key")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Uppgiften hittades inte." };
  if (!isMonthlyTaskRepeatable({ isRepeatable: task.is_repeatable, key: task.key })) {
    return { ok: false, error: "Den här uppgiften kan bara placeras en gång." };
  }

  const parsed = parseFestOccasion(input.occasion);
  if (!parsed.ok) return parsed;

  const localDate = dateInMonth(input.monthStart, input.dayOfMonth);
  const weekStart = weekStartISO(parseLocalISO(localDate));

  const { error } = await supabase.from("monthly_task_completions").insert({
    user_id: user.id,
    task_id: input.taskId,
    month_start: input.monthStart,
    done_at: null,
    scheduled_day_of_month: input.dayOfMonth,
    scheduled_week_start: weekStart,
    is_unscheduled: false,
    is_instance: true,
    occasion: parsed.occasion,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateMonthlyTaskInstanceAction(input: {
  completionId: string;
  occasion: string;
}): Promise<ActionResult> {
  if (!input.completionId) return { ok: false, error: "Saknar tillfälle." };
  const parsed = parseFestOccasion(input.occasion);
  if (!parsed.ok) return parsed;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { error } = await supabase
    .from("monthly_task_completions")
    .update({ occasion: parsed.occasion })
    .eq("id", input.completionId)
    .eq("user_id", user.id)
    .eq("is_instance", true);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Toggle the done state for a monthly task on a given month. Optionally stores
 * a free-text comment. When `note` is omitted on completion any existing
 * comment is preserved; uncompleting always clears it.
 */
export async function toggleMonthlyTaskDoneAction(input: {
  taskId: string;
  monthStart: string;
  done: boolean;
  note?: string;
  amount?: number;
  completionId?: string;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };
  if (!MONTH_START_RE.test(input.monthStart)) {
    return { ok: false, error: "Invalid month." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: task } = await supabase
    .from("monthly_tasks")
    .select("completion_kind, key, day_of_month, single_month_start, is_repeatable")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Task not found." };

  let existingQuery = supabase
    .from("monthly_task_completions")
    .select(
      "id, amount, done_at, scheduled_day_of_month, scheduled_week_start, is_unscheduled",
    )
    .eq("user_id", user.id)
    .eq("task_id", input.taskId)
    .eq("month_start", input.monthStart);
  if (input.completionId) {
    existingQuery = existingQuery.eq("id", input.completionId);
  } else {
    existingQuery = existingQuery.eq("is_instance", false);
  }
  const { data: existing } = await existingQuery.maybeSingle();

  const autoScheduleOnDone = (): {
    scheduled_day_of_month: number;
    scheduled_week_start: string;
    is_unscheduled: boolean;
  } | null => {
    if (!input.done) return null;
    if (task.day_of_month != null) return null;
    if (existing?.scheduled_day_of_month != null) return null;
    if (existing?.is_unscheduled) return null;

    const today = todayLocalISO();
    if (monthStartFromDate(today) !== input.monthStart) return null;

    const dayOfMonth = Number(today.slice(8, 10));
    return {
      scheduled_day_of_month: dayOfMonth,
      scheduled_week_start: weekStartISO(parseLocalISO(today)),
      is_unscheduled: false,
    };
  };

  const schedulePatch = autoScheduleOnDone();

  let amountValue: number | null = null;
  if (task.completion_kind === "amount" && input.done) {
    if (input.amount == null || !Number.isFinite(input.amount)) {
      return { ok: false, error: "Ange ett belopp." };
    }
    amountValue = Math.round(input.amount * 100) / 100;
  } else if (
    input.done &&
    input.amount != null &&
    Number.isFinite(input.amount)
  ) {
    amountValue = Math.round(input.amount * 100) / 100;
  }

  if (task.key === "bill_klarna" && input.done) {
    if (amountValue == null || amountValue < 0) {
      return {
        ok: false,
        error: "Ange Klarna-beloppet, eller 0 om du inte handlat.",
      };
    }
  }

  const doneAt = input.done
    ? (existing?.done_at ?? new Date().toISOString())
    : null;
  const noteLimit = task.key === "bill_klarna" ? 2000 : 500;
  let trimmedNote = (input.note ?? "").trim().slice(0, noteLimit);
  if (
    task.key === "bill_klarna" &&
    input.done &&
    amountValue === 0 &&
    !trimmedNote
  ) {
    trimmedNote = "Inget handlat";
  }
  const noteValue = input.done ? trimmedNote || null : null;
  const synthesizedNothingBought =
    task.key === "bill_klarna" &&
    input.done &&
    amountValue === 0 &&
    !(input.note ?? "").trim();
  const setNote = input.done
    ? input.note !== undefined || synthesizedNothingBought
    : true;

  if (existing) {
    const patch: {
      done_at: string | null;
      note?: string | null;
      amount?: number | null;
      scheduled_day_of_month?: number;
      scheduled_week_start?: string;
      is_unscheduled?: boolean;
    } = {
      done_at: doneAt,
    };
    if (setNote) patch.note = noteValue;
    if (task.completion_kind === "amount") {
      patch.amount = input.done ? amountValue : null;
    } else if (amountValue != null) {
      patch.amount = amountValue;
    }
    if (schedulePatch) {
      patch.scheduled_day_of_month = schedulePatch.scheduled_day_of_month;
      patch.scheduled_week_start = schedulePatch.scheduled_week_start;
      patch.is_unscheduled = schedulePatch.is_unscheduled;
    }
    const { error } = await supabase
      .from("monthly_task_completions")
      .update(patch)
      .eq("id", existing.id)
      .eq("user_id", user.id);
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabase.from("monthly_task_completions").insert({
      user_id: user.id,
      task_id: input.taskId,
      month_start: input.monthStart,
      done_at: doneAt,
      note: noteValue,
      amount:
        task.completion_kind === "amount"
          ? amountValue
          : amountValue ?? null,
      ...(schedulePatch ?? {}),
    });
    if (error) return { ok: false, error: error.message };
  }

  // One-off monthly tasks (single_month_start set) are kept once done so they
  // stay in the plan as a checked-off row and are recorded in the diary.

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function saveMonthlyFinanceAction(input: {
  taskId: string;
  monthStart: string;
  balances: MonthlyFinanceBalances;
  note?: string;
  done: boolean;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };
  if (!MONTH_START_RE.test(input.monthStart)) {
    return { ok: false, error: "Invalid month." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: task } = await supabase
    .from("monthly_tasks")
    .select("completion_kind")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!task || task.completion_kind !== "finance") {
    return { ok: false, error: "Invalid finance task." };
  }

  const snapshotPayload: MonthlyFinanceSnapshotInsert = {
    user_id: user.id,
    month_start: input.monthStart,
    note: input.note?.trim().slice(0, 500) || null,
    done_at: input.done ? new Date().toISOString() : null,
    langforsakringar: lfTotal(input.balances),
  };

  for (const key of EDITABLE_FINANCE_KEYS) {
    const raw = input.balances[key];
    snapshotPayload[key] =
      raw != null && Number.isFinite(raw) ? Math.round(raw * 100) / 100 : null;
  }

  const { error: snapError } = await supabase
    .from("monthly_finance_snapshots")
    .upsert(snapshotPayload, { onConflict: "user_id,month_start" });
  if (snapError) return { ok: false, error: snapError.message };

  if (input.done) {
    const total = financeTotal(input.balances);
    const toggleRes = await toggleMonthlyTaskDoneAction({
      taskId: input.taskId,
      monthStart: input.monthStart,
      done: true,
      note: `Totalt ${total.toLocaleString("sv-SE")} kr`,
    });
    if (!toggleRes.ok) return toggleRes;
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Backfill: amount-tasks with a saved amount should count as done. */
export async function repairAmountCompletionsMissingDone(
  userId: string,
): Promise<void> {
  const supabase = await createClient();

  const { data: amountTasks } = await supabase
    .from("monthly_tasks")
    .select("id, key")
    .eq("user_id", userId)
    .eq("completion_kind", "amount")
    .is("archived_at", null);

  const amountTaskIds = (amountTasks ?? []).map((t) => t.id);
  if (amountTaskIds.length === 0) return;

  const { data: rows } = await supabase
    .from("monthly_task_completions")
    .select("id, task_id, month_start, amount")
    .eq("user_id", userId)
    .is("done_at", null)
    .not("amount", "is", null)
    .in("task_id", amountTaskIds);

  for (const row of rows ?? []) {
    if (row.amount == null || !Number.isFinite(Number(row.amount))) continue;
    await toggleMonthlyTaskDoneAction({
      taskId: row.task_id,
      monthStart: row.month_start,
      done: true,
      amount: Number(row.amount),
    });
  }
}

// ============================================================================
// Daily habits ↔ category (lightweight)
// ============================================================================

/**
 * Attach (or detach) a category to an existing daily habit. The category must
 * be a 'daily' scope category belonging to the same user.
 */
export async function setHabitCategoryAction(input: {
  habitId: string;
  categoryId: string | null;
}): Promise<ActionResult> {
  if (!input.habitId) return { ok: false, error: "Missing habit id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  if (input.categoryId) {
    const { data: cat } = await supabase
      .from("task_categories")
      .select("scope, user_id")
      .eq("id", input.categoryId)
      .maybeSingle();
    if (!cat || cat.user_id !== user.id || cat.scope !== "daily") {
      return { ok: false, error: "Invalid category." };
    }
  }

  const { error } = await supabase
    .from("habits")
    .update({ category_id: input.categoryId })
    .eq("id", input.habitId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Attach (or detach) a shared 'task' category to an existing weekly task.
 */
export async function setWeeklyTaskCategoryAction(input: {
  taskId: string;
  categoryId: string | null;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  if (input.categoryId) {
    const err = await validateCategoryScope(
      supabase,
      user.id,
      input.categoryId,
      "task",
    );
    if (err) return { ok: false, error: err };
  }

  const { error } = await supabase
    .from("weekly_tasks")
    .update({ category_id: input.categoryId })
    .eq("id", input.taskId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Attach (or detach) a shared 'task' category to an existing monthly task.
 */
export async function setMonthlyTaskCategoryAction(input: {
  taskId: string;
  categoryId: string | null;
}): Promise<ActionResult> {
  if (!input.taskId) return { ok: false, error: "Missing task id." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  if (input.categoryId) {
    const err = await validateCategoryScope(
      supabase,
      user.id,
      input.categoryId,
      "task",
    );
    if (err) return { ok: false, error: err };
  }

  const { error } = await supabase
    .from("monthly_tasks")
    .update({ category_id: input.categoryId })
    .eq("id", input.taskId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

"use server";

import { addBathingPlacementAction } from "@/app/(app)/bathing-actions";
import { addCardioPlacementAction } from "@/app/(app)/cardio-actions";
import { moveGymSessionAction } from "@/app/(app)/gym-actions";
import { createLiveEventAction } from "@/app/(app)/live-events-actions";
import { addSportPlacementAction } from "@/app/(app)/sport-actions";
import {
  addWeeklyTaskPlacementAction,
  placeWeeklyTaskAction,
  prependActivityListItemAction,
  removeActivityListItemAction,
} from "@/app/(app)/tasks-actions";
import type { DayQuickAddPayload } from "@/lib/day-quick-add";
import { prependDailyPlanItem } from "@/lib/day-plan.server";
import { addDaysISO } from "@/lib/date";
import { LIVE_EVENT_KINDS, type LiveEventKind } from "@/lib/live-events";
import {
  isCodingWeeklyTaskKey,
  isGameWeeklyTaskKey,
  isRingWeeklyTaskKey,
  isWeeklyTaskRepeatable,
  parseCodingActivity,
  parseMusicActivity,
  parseRingPerson,
  parseSpendKindFor,
  type Weekday,
  type WeeklyTaskCompletionKind,
} from "@/lib/tasks";
import { createClient } from "@/lib/supabase/server";
import { prependWeekDaySortOrder } from "@/lib/week-plan-order.server";
import { revalidatePath } from "next/cache";

export interface ActionResult {
  ok: boolean;
  error?: string;
}

function isMonday(localDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) return false;
  const [y, m, d] = localDate.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getDay() === 1;
}

/** After a day + add, pin the new row at the top of the day list. */
async function bringQuickAddedToFrontOfDay(input: {
  weekStart: string;
  weekday: Weekday;
  payload: DayQuickAddPayload;
}): Promise<void> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const localDate = addDaysISO(input.weekStart, input.weekday - 1);
  const { payload } = input;

  if (payload.kind === "shake") {
    await prependDailyPlanItem(user.id, localDate, `habit:${payload.habitId}`);
    return;
  }

  const daySortOrder = await prependWeekDaySortOrder(
    user.id,
    input.weekStart,
    input.weekday,
  );

  switch (payload.kind) {
    case "task": {
      const { data } = await supabase
        .from("weekly_task_placements")
        .select("id")
        .eq("user_id", user.id)
        .eq("task_id", payload.taskId)
        .eq("week_start", input.weekStart)
        .eq("weekday", input.weekday)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!data) return;
      await supabase
        .from("weekly_task_placements")
        .update({ day_sort_order: daySortOrder })
        .eq("id", data.id)
        .eq("user_id", user.id);
      await prependDailyPlanItem(user.id, localDate, `task:${data.id}`);
      return;
    }
    case "gym": {
      await supabase
        .from("gym_week_placements")
        .update({ day_sort_order: daySortOrder })
        .eq("user_id", user.id)
        .eq("template_id", payload.templateId)
        .eq("week_start", input.weekStart);
      await prependDailyPlanItem(
        user.id,
        localDate,
        `gym:${payload.templateId}`,
      );
      return;
    }
    case "cardio": {
      const { data } = await supabase
        .from("cardio_week_placements")
        .select("id")
        .eq("user_id", user.id)
        .eq("template_id", payload.templateId)
        .eq("week_start", input.weekStart)
        .eq("weekday", input.weekday)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!data) return;
      await supabase
        .from("cardio_week_placements")
        .update({ day_sort_order: daySortOrder })
        .eq("id", data.id)
        .eq("user_id", user.id);
      await prependDailyPlanItem(user.id, localDate, `cardio:${data.id}`);
      return;
    }
    case "sport": {
      const { data } = await supabase
        .from("sport_week_placements")
        .select("id")
        .eq("user_id", user.id)
        .eq("template_id", payload.templateId)
        .eq("week_start", input.weekStart)
        .eq("weekday", input.weekday)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!data) return;
      await supabase
        .from("sport_week_placements")
        .update({ day_sort_order: daySortOrder })
        .eq("id", data.id)
        .eq("user_id", user.id);
      await prependDailyPlanItem(user.id, localDate, `sport:${data.id}`);
      return;
    }
    case "live":
      return;
    case "bathing": {
      const { data } = await supabase
        .from("bathing_week_placements")
        .select("id")
        .eq("user_id", user.id)
        .eq("template_id", payload.templateId)
        .eq("week_start", input.weekStart)
        .eq("weekday", input.weekday)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!data) return;
      await supabase
        .from("bathing_week_placements")
        .update({ day_sort_order: daySortOrder })
        .eq("id", data.id)
        .eq("user_id", user.id);
      await prependDailyPlanItem(user.id, localDate, `bathing:${data.id}`);
      return;
    }
    default:
      return;
  }
}

async function placeShake(input: {
  habitId: string;
  weekStart: string;
  weekday: Weekday;
}): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: habit } = await supabase
    .from("habits")
    .select("id, key, shake_reset_on")
    .eq("id", input.habitId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!habit || habit.key !== "gor_shake") {
    return { ok: false, error: "Hittade inte Gör shake." };
  }

  const localDate = addDaysISO(input.weekStart, input.weekday - 1);
  const { error } = await supabase
    .from("habits")
    .update({
      shake_placed_on: localDate,
      shake_skipped_on: null,
      // A same-day restart drops earlier batches. The plus button only
      // pins the task; stock keeps counting after it is logged.
      ...(habit.shake_reset_on === localDate ? { shake_reset_on: null } : {}),
    })
    .eq("id", habit.id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Drop a week-plan standard onto the day, including the chosen variant. */
export async function quickAddDayActivityAction(input: {
  weekStart: string;
  weekday: Weekday;
  payload: DayQuickAddPayload;
  /** When set, the line is added at the top of that activity's list. */
  listText?: string | null;
}): Promise<ActionResult> {
  if (!isMonday(input.weekStart)) {
    return { ok: false, error: "Veckan måste börja på en måndag." };
  }
  if (input.weekday < 1 || input.weekday > 7) {
    return { ok: false, error: "Ogiltig veckodag." };
  }

  const { payload } = input;

  let result: ActionResult;
  switch (payload.kind) {
    case "gym":
      result = await moveGymSessionAction({
        templateId: payload.templateId,
        weekStart: input.weekStart,
        weekday: input.weekday,
      });
      break;
    case "cardio":
      result = await addCardioPlacementAction({
        templateId: payload.templateId,
        weekStart: input.weekStart,
        weekday: input.weekday,
        planKind: payload.planKind,
      });
      break;
    case "sport":
      result = await addSportPlacementAction({
        templateId: payload.templateId,
        weekStart: input.weekStart,
        weekday: input.weekday,
        sportId: payload.sportId,
      });
      break;
    case "bathing":
      result = await addBathingPlacementAction({
        templateId: payload.templateId,
        weekStart: input.weekStart,
        weekday: input.weekday,
      });
      break;
    case "shake":
      result = await placeShake({
        habitId: payload.habitId,
        weekStart: input.weekStart,
        weekday: input.weekday,
      });
      break;
    case "live":
      result = await addLiveOnDay({
        weekStart: input.weekStart,
        weekday: input.weekday,
        liveKind: payload.liveKind,
        title: payload.title,
        location: payload.location,
      });
      break;
    case "task":
      result = await addPlannedWeeklyTask({
        taskId: payload.taskId,
        weekStart: input.weekStart,
        weekday: input.weekday,
        musicActivity: payload.musicActivity,
        band: payload.band,
        spendKind: payload.spendKind,
        gameId: payload.gameId,
        gameTitle: payload.gameTitle,
        gameKind: payload.gameKind,
        gameLocation: payload.gameLocation,
        callPerson: payload.callPerson,
        callOtherName: payload.callOtherName,
        callMet: payload.callMet,
        codingActivity: payload.codingActivity,
        listText: input.listText,
      });
      break;
    default:
      return { ok: false, error: "Okänd aktivitet." };
  }

  if (result.ok && payload.kind !== "live") {
    await bringQuickAddedToFrontOfDay({
      weekStart: input.weekStart,
      weekday: input.weekday,
      payload,
    });
  }
  return result;
}

async function addLiveOnDay(input: {
  weekStart: string;
  weekday: Weekday;
  liveKind: LiveEventKind;
  title: string;
  location?: string | null;
}): Promise<ActionResult> {
  if (!(LIVE_EVENT_KINDS as readonly string[]).includes(input.liveKind)) {
    return { ok: false, error: "Välj en typ." };
  }
  const title = input.title.trim();
  if (!title) return { ok: false, error: "Skriv en titel." };

  const localDate = addDaysISO(input.weekStart, input.weekday - 1);
  const created = await createLiveEventAction({
    year: Number(localDate.slice(0, 4)),
    kind: input.liveKind,
    title,
    eventDate: localDate,
    location: input.location?.trim() || undefined,
  });
  if (!created.ok || !created.id) return created;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    await prependDailyPlanItem(user.id, localDate, `live_event:${created.id}`);
  }
  return { ok: true };
}

async function addPlannedWeeklyTask(input: {
  taskId: string;
  weekStart: string;
  weekday: Weekday;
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
  listText?: string | null;
}): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { data: task } = await supabase
    .from("weekly_tasks")
    .select("id, key, completion_kind, is_repeatable")
    .eq("id", input.taskId)
    .eq("user_id", user.id)
    .is("archived_at", null)
    .maybeSingle();
  if (!task) return { ok: false, error: "Uppgiften hittades inte." };
  if (
    !isWeeklyTaskRepeatable({
      key: task.key,
      isRepeatable: task.is_repeatable,
    })
  ) {
    return placeWeeklyTaskAction({
      taskId: input.taskId,
      weekStart: input.weekStart,
      weekday: input.weekday,
    });
  }

  const kind = task.completion_kind as WeeklyTaskCompletionKind;
  const isGame = isGameWeeklyTaskKey(task.key);
  const isRing = isRingWeeklyTaskKey(task.key);
  const isCoding = isCodingWeeklyTaskKey(task.key);

  if (kind === "music" && !parseMusicActivity(input.musicActivity ?? null)) {
    return { ok: false, error: "Välj vad du ska göra." };
  }
  if (
    (kind === "shop" || kind === "expense") &&
    !parseSpendKindFor(kind, input.spendKind ?? null)
  ) {
    return {
      ok: false,
      error:
        kind === "shop"
          ? "Välj om det är mat, privat eller delat."
          : "Välj om utgiften är privat eller delad.",
    };
  }
  if (isGame && !input.gameId?.trim() && !input.gameTitle?.trim()) {
    return { ok: false, error: "Skriv vad ni ska spela." };
  }
  if (isRing && !parseRingPerson(input.callPerson ?? null)) {
    return { ok: false, error: "Välj vem du ska ringa." };
  }
  if (isCoding && !parseCodingActivity(input.codingActivity ?? null)) {
    return { ok: false, error: "Välj kodning, lära eller friend kod." };
  }

  const listText = input.listText?.trim() ?? "";
  const inserted = listText
    ? await prependActivityListItemAction({
        taskId: input.taskId,
        text: listText,
        musicActivity: input.musicActivity,
      })
    : null;
  if (inserted && (!inserted.ok || !inserted.id || !inserted.kind)) {
    return inserted.ok
      ? { ok: false, error: "Kunde inte lägga till i listan." }
      : inserted;
  }

  const placed = await addWeeklyTaskPlacementAction({
    taskId: input.taskId,
    weekStart: input.weekStart,
    weekday: input.weekday,
    musicActivity: input.musicActivity,
    band: input.band,
    spendKind: input.spendKind,
    gameId: input.gameId,
    gameTitle: input.gameTitle,
    gameKind: input.gameKind,
    gameLocation: input.gameLocation,
    callPerson: input.callPerson,
    callOtherName: input.callOtherName,
    callMet: input.callMet,
    codingActivity: input.codingActivity,
  });
  if (!placed.ok && inserted?.ok && inserted.id && inserted.kind) {
    await removeActivityListItemAction({ id: inserted.id, kind: inserted.kind });
  }
  return placed;
}

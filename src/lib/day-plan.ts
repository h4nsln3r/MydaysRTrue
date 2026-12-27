import type { BathingSessionForWeek } from "@/lib/bathing";
import {
  cardioSessionDisplay,
  type CardioSessionForWeek,
} from "@/lib/cardio";
import {
  MEAL_ICON,
  MEAL_LABEL,
  SNACK_ICON,
  SNACK_LABEL,
  habitDayContext,
  habitOccursOnDate,
  habitVisibleOnDay,
  type DailyHabit,
  type DailySnacks,
  type HabitKind,
  type HabitStatus,
  type MealEntry,
  type MealKey,
  type MealPlan,
  type SnackSlot,
} from "@/lib/habits";
import type { DailyActivityLog, DailyTrackerGoals } from "@/lib/habits.server";
import type { LeaveKind } from "@/lib/leave";
import { habitPartShown } from "@/lib/habit-parts";
import {
  INTAKE_ICON,
  INTAKE_LABEL,
  applicableIntakeKinds,
  type IntakeEntry,
  type IntakeKind,
} from "@/lib/intake";
import type { GymSessionForWeek } from "@/lib/gym";
import type { SportSessionForWeek } from "@/lib/sport";
import type {
  MonthlyTaskForMonth,
  WeeklyTaskChecklistItem,
  WeeklyTaskForWeek,
  Weekday,
} from "@/lib/tasks";
import { musicSessionIcon, musicSessionTitle } from "@/lib/tasks";
import type { ShakeBatch } from "@/lib/shake-schedule";
import {
  shouldShowWork,
  workNeedsEnd,
  WORK_KIND_FULL_LABEL,
  WORK_KIND_ICON,
  type WorkDailyLog,
} from "@/lib/work";
import type { WeightDayContext } from "@/lib/weight";
import {
  hasMediaDayActivity,
  type DailyMediaContext,
} from "@/lib/media";
import type { DailyLiveEventsContext, LiveEvent } from "@/lib/live-events";
import {
  formatTripDayTitle,
  type TripDayContext,
} from "@/lib/leave";

export type DayPlanKind =
  | "task"
  | "task_checklist"
  | "monthly_task"
  | "gym"
  | "cardio"
  | "sport"
  | "bathing"
  | "weight"
  | "meal"
  | "snack"
  | "intake"
  | "habit"
  | "work_start"
  | "work_end"
  | "steps"
  | "activity_hours"
  | "media"
  | "live_event"
  | "trip_day";

/** Kinds shown in Dagens plan (excludes water, mood, mobile_games, etc.). */
export const DAY_PLAN_HABIT_KINDS = new Set<HabitKind>([
  "meal",
  "snack",
  "intake",
  "steps",
  "activity_hours",
  "media",
  "live",
]);

/** Tri-state habits that only appear in Dagens plan — not in Dagen trackers. */
export const DAY_PLAN_ONLY_HABIT_KEYS = new Set(["lite_stad", "gor_shake"]);

export function isDayPlanOnlyHabit(habit: { key: string }): boolean {
  return DAY_PLAN_ONLY_HABIT_KEYS.has(habit.key);
}

const MEAL_SUB_ORDER: Record<MealKey, number> = {
  breakfast: 0,
  lunch: 2,
  dinner: 4,
};

const SNACK_SUB_ORDER: Record<SnackSlot, number> = {
  1: 1,
  2: 5,
};

const INTAKE_SUB_ORDER: Record<IntakeKind, number> = {
  fruit: 0,
  creatine: 1,
  vitamin: 2,
  shake: 3,
};

/** Steps & activity default to the end of the day. */
const END_OF_DAY_BASE = 900_000;

type DayPlanItemCore =
  | {
      kind: "task";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      task: WeeklyTaskForWeek;
    }
  | {
      kind: "task_checklist";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      task: WeeklyTaskForWeek;
      checklistItem: WeeklyTaskChecklistItem;
    }
  | {
      kind: "monthly_task";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      monthStart: string;
      task: MonthlyTaskForMonth;
    }
  | {
      kind: "gym";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      session: GymSessionForWeek;
    }
  | {
      kind: "cardio";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      session: CardioSessionForWeek;
    }
  | {
      kind: "sport";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      session: SportSessionForWeek;
    }
  | {
      kind: "bathing";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      session: BathingSessionForWeek;
    }
  | {
      kind: "weight";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      weight: WeightDayContext;
    }
  | {
      kind: "meal";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      meal: MealKey;
      entry: MealEntry | null;
      plan: MealPlan | null;
    }
  | {
      kind: "snack";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      slot: SnackSlot;
      entry: DailySnacks[SnackSlot];
    }
  | {
      kind: "intake";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      intakeKind: IntakeKind;
      entry: IntakeEntry | null;
    }
  | {
      kind: "habit";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      habitKey: string;
      label: string;
      icon: string;
      accent: string;
      status: HabitStatus | null;
      note: string | null;
      intervalDays: number;
      weekdays: Weekday[];
      quantity: number | null;
      shakeBatches: ShakeBatch[];
      shakeResetOn: string | null;
    }
  | {
      kind: "work_start";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      work: WorkDailyLog;
    }
  | {
      kind: "work_end";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      work: WorkDailyLog;
    }
  | {
      kind: "steps";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      steps: number | null;
      stepsGoal: number;
    }
  | {
      kind: "activity_hours";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      activityHours: number | null;
      activityHoursGoal: number;
    }
  | {
      kind: "media";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      habitId: string;
      label: string;
      icon: string;
      accent: string;
      media: DailyMediaContext;
    }
  | {
      kind: "live_event";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      event: LiveEvent;
    }
  | {
      kind: "trip_day";
      id: string;
      itemKey: string;
      sortOrder: number;
      doneAt: string | null;
      trip: TripDayContext;
    };

export type DayPlanItem = DayPlanItemCore & { skipped: boolean };

export interface DayPlanInput {
  date: string;
  tasks: WeeklyTaskForWeek[];
  monthlyTasks?: MonthlyTaskForMonth[];
  monthStart?: string;
  gymSessions: GymSessionForWeek[];
  cardioSessions: CardioSessionForWeek[];
  sportSessions: SportSessionForWeek[];
  bathingSessions: BathingSessionForWeek[];
  weight: WeightDayContext;
  habits: DailyHabit[];
  meals: Record<MealKey, MealEntry | null>;
  mealPlans?: Record<MealKey, MealPlan | null>;
  snacks: DailySnacks;
  intake: Record<IntakeKind, IntakeEntry | null>;
  work: WorkDailyLog;
  /** When true, Jobb start/slut are omitted from the day plan. */
  onLeave?: boolean;
  /** Semester, ledig or resa. Resa follows the semester visibility flag. */
  leaveKind?: LeaveKind | null;
  activityLog: DailyActivityLog;
  goals: DailyTrackerGoals;
  media?: DailyMediaContext;
  liveEvents?: DailyLiveEventsContext;
  tripDay?: TripDayContext | null;
  savedOrder?: Map<string, number>;
  skippedKeys?: ReadonlySet<string>;
}

interface HabitSortSlots {
  meal?: number;
  snack?: number;
  intake?: number;
  steps?: number;
  activity_hours?: number;
  media?: number;
}

function habitSortSlots(habits: DailyHabit[]): HabitSortSlots {
  const slots: HabitSortSlots = {};
  for (const h of habits) {
    if (h.kind in slots || !DAY_PLAN_HABIT_KINDS.has(h.kind)) continue;
    slots[h.kind as keyof HabitSortSlots] = h.sortOrder;
  }
  return slots;
}

function weekDefaultRank(daySortOrder: number): number {
  return daySortOrder * 1000 + 500;
}

function mealDefaultRank(slots: HabitSortSlots, meal: MealKey): number {
  const base = (slots.meal ?? 50) * 1000;
  return base + MEAL_SUB_ORDER[meal];
}

function snackDefaultRank(slots: HabitSortSlots, slot: SnackSlot): number {
  const base = (slots.snack ?? slots.meal ?? 50) * 1000;
  return base + SNACK_SUB_ORDER[slot];
}

function intakeDefaultRank(slots: HabitSortSlots, kind: IntakeKind): number {
  const base = (slots.intake ?? 60) * 1000;
  return base + INTAKE_SUB_ORDER[kind];
}

function workStartDefaultRank(slots: HabitSortSlots): number {
  const base = (slots.meal ?? 10) * 1000;
  return base + 3;
}

function workEndDefaultRank(slots: HabitSortSlots): number {
  const base = (slots.meal ?? 10) * 1000;
  return base + 25;
}

function stepsDefaultRank(slots: HabitSortSlots): number {
  return END_OF_DAY_BASE + (slots.steps ?? 0) * 10;
}

function activityDefaultRank(slots: HabitSortSlots): number {
  return END_OF_DAY_BASE + (slots.activity_hours ?? 1) * 10 + 1;
}

function mediaDefaultRank(slots: HabitSortSlots): number {
  return END_OF_DAY_BASE + (slots.media ?? 2) * 10;
}

function liveEventDefaultRank(eventDate: string): number {
  const compact = Number(eventDate.replace(/-/g, ""));
  return 400_000 + compact;
}

function habitPlanDefaultRank(slots: HabitSortSlots, habitKey: string): number {
  if (habitKey === "lite_stad") {
    return intakeDefaultRank(slots, "fruit") + 1;
  }
  if (habitKey === "gor_shake") {
    return intakeDefaultRank(slots, "shake") + 1;
  }
  const base = (slots.intake ?? 60) * 1000;
  return base + 50;
}

export function dayPlanItemKey(item: Pick<DayPlanItem, "kind" | "id">): string {
  return `${item.kind}:${item.id}`;
}

function assignDefaultSortOrders(
  items: DayPlanItemCore[],
  slots: HabitSortSlots,
): void {
  for (const item of items) {
    switch (item.kind) {
      case "task":
        item.sortOrder = weekDefaultRank(
          item.task.placement?.daySortOrder ?? item.task.sortOrder,
        );
        break;
      case "task_checklist":
        item.sortOrder =
          weekDefaultRank(
            item.task.placement?.daySortOrder ?? item.task.sortOrder,
          ) +
          1 +
          item.checklistItem.sortOrder / 1000;
        break;
      case "monthly_task":
        item.sortOrder = weekDefaultRank(
          item.task.completion?.daySortOrder ?? item.task.sortOrder,
        );
        break;
      case "gym":
        item.sortOrder = weekDefaultRank(item.session.placement.daySortOrder);
        break;
      case "cardio":
        item.sortOrder = weekDefaultRank(item.session.placement.daySortOrder);
        break;
      case "sport":
        item.sortOrder = weekDefaultRank(item.session.placement.daySortOrder);
        break;
      case "bathing":
        item.sortOrder = weekDefaultRank(item.session.placement.daySortOrder);
        break;
      case "weight":
        item.sortOrder = weekDefaultRank(item.weight.daySortOrder);
        break;
      case "meal":
        item.sortOrder = mealDefaultRank(slots, item.meal);
        break;
      case "snack":
        item.sortOrder = snackDefaultRank(slots, item.slot);
        break;
      case "intake":
        item.sortOrder = intakeDefaultRank(slots, item.intakeKind);
        break;
      case "habit":
        item.sortOrder = habitPlanDefaultRank(slots, item.habitKey);
        break;
      case "work_start":
        item.sortOrder = workStartDefaultRank(slots);
        break;
      case "work_end":
        item.sortOrder = workEndDefaultRank(slots);
        break;
      case "steps":
        item.sortOrder = stepsDefaultRank(slots);
        break;
      case "activity_hours":
        item.sortOrder = activityDefaultRank(slots);
        break;
      case "media":
        item.sortOrder = mediaDefaultRank(slots);
        break;
      case "live_event":
        item.sortOrder = liveEventDefaultRank(item.event.eventDate);
        break;
      case "trip_day":
        item.sortOrder = 80;
        break;
    }
  }
}

function applySavedOrder(
  items: DayPlanItemCore[],
  savedOrder: Map<string, number>,
): void {
  const maxSaved = savedOrder.size
    ? Math.max(...savedOrder.values())
    : -1;
  let fallback = maxSaved + 1;

  for (const item of items) {
    const saved = savedOrder.get(item.itemKey);
    item.sortOrder = saved ?? fallback++;
  }
}

function withSkipFlags(
  items: DayPlanItemCore[],
  skippedKeys: ReadonlySet<string> | undefined,
): DayPlanItem[] {
  return items.map((item) => ({
    ...item,
    skipped: Boolean(skippedKeys?.has(item.itemKey) && !item.doneAt),
  }));
}

/** Build all Dagens plan rows for one day. */
export function buildDayPlanItems(input: DayPlanInput): DayPlanItem[] {
  const items: DayPlanItemCore[] = [];
  const onLeave = input.onLeave === true;
  const skippedKeys = input.skippedKeys;
  const visibility = habitDayContext({
    localDate: input.date,
    leaveKind: input.leaveKind ?? null,
    workKind: input.work.kind,
  });
  const planHabits = input.habits.filter((h) => {
    const occurs = habitOccursOnDate(h, input.date, {
      shakeCompleted: h.status != null,
      shakeBatches: h.shakeBatches,
    });
    const skippedHabit = skippedKeys?.has(`habit:${h.id}`) === true;
    if (!occurs && !skippedHabit) return false;
    if (habitVisibleOnDay(h, visibility)) return true;
    if (skippedHabit) return true;
    return h.key === "gor_shake" && h.shakePlacedOn === input.date;
  });
  const enabledKinds = new Set(planHabits.map((h) => h.kind));
  const slots = habitSortSlots(planHabits);

  for (const task of input.tasks) {
    items.push({
      kind: "task",
      id: task.id,
      itemKey: `task:${task.placement?.id ?? task.id}`,
      sortOrder: 0,
      doneAt: task.placement?.doneAt ?? null,
      task,
    });
  }

  const monthStart = input.monthStart ?? `${input.date.slice(0, 7)}-01`;
  for (const task of input.monthlyTasks ?? []) {
    items.push({
      kind: "monthly_task",
      id: task.id,
      itemKey: `monthly_task:${task.completion?.id ?? task.id}`,
      sortOrder: 0,
      doneAt: task.completion?.doneAt ?? null,
      monthStart,
      task,
    });
  }

  for (const session of input.gymSessions) {
    items.push({
      kind: "gym",
      id: session.id,
      itemKey: `gym:${session.id}`,
      sortOrder: 0,
      doneAt: session.placement.doneAt,
      session,
    });
  }

  for (const session of input.cardioSessions) {
    items.push({
      kind: "cardio",
      id: session.placement.id,
      itemKey: `cardio:${session.placement.id}`,
      sortOrder: 0,
      doneAt: session.placement.doneAt,
      session,
    });
  }

  for (const session of input.sportSessions) {
    items.push({
      kind: "sport",
      id: session.placement.id,
      itemKey: `sport:${session.placement.id}`,
      sortOrder: 0,
      doneAt: session.placement.doneAt,
      session,
    });
  }

  for (const session of input.bathingSessions) {
    items.push({
      kind: "bathing",
      id: session.placement.id,
      itemKey: `bathing:${session.placement.id}`,
      sortOrder: 0,
      doneAt: session.placement.doneAt,
      session,
    });
  }

  if (input.weight.scheduled) {
    items.push({
      kind: "weight",
      id: "weight",
      itemKey: "weight:weight",
      sortOrder: 0,
      doneAt: input.weight.log?.loggedAt ?? null,
      weight: input.weight,
    });
  }

  const mealHabit = planHabits.find((h) => h.kind === "meal");
  if (mealHabit) {
    for (const meal of ["breakfast", "lunch", "dinner"] as MealKey[]) {
      if (!habitPartShown(mealHabit, meal, visibility)) continue;
      const entry = input.meals[meal];
      items.push({
        kind: "meal",
        id: meal,
        itemKey: `meal:${meal}`,
        sortOrder: 0,
        doneAt: entry ? `${input.date}T12:00:00.000Z` : null,
        meal,
        entry,
        plan: input.mealPlans?.[meal] ?? null,
      });
    }
  }

  const snackHabit = planHabits.find((h) => h.kind === "snack");
  if (snackHabit) {
    for (const slot of [1, 2] as SnackSlot[]) {
      if (!habitPartShown(snackHabit, String(slot), visibility)) continue;
      const entry = input.snacks[slot];
      items.push({
        kind: "snack",
        id: String(slot),
        itemKey: `snack:${slot}`,
        sortOrder: 0,
        doneAt: entry ? `${input.date}T12:00:00.000Z` : null,
        slot,
        entry,
      });
    }
  }

  const intakeHabit = planHabits.find((h) => h.kind === "intake");
  if (intakeHabit) {
    for (const kind of applicableIntakeKinds(input.date)) {
      if (!habitPartShown(intakeHabit, kind, visibility)) continue;
      const entry = input.intake[kind];
      items.push({
        kind: "intake",
        id: kind,
        itemKey: `intake:${kind}`,
        sortOrder: 0,
        doneAt: entry ? `${input.date}T12:00:00.000Z` : null,
        intakeKind: kind,
        entry,
      });
    }
  }

  for (const habit of planHabits) {
    if (!DAY_PLAN_ONLY_HABIT_KEYS.has(habit.key)) continue;
    items.push({
      kind: "habit",
      id: habit.id,
      itemKey: `habit:${habit.id}`,
      sortOrder: 0,
      doneAt:
        habit.status === "yes" ? `${input.date}T12:00:00.000Z` : null,
      habitKey: habit.key,
      label: habit.label,
      icon: habit.icon,
      accent: habit.accent,
      status: habit.status,
      note: habit.note,
      intervalDays: habit.intervalDays,
      weekdays: habit.weekdays,
      quantity: habit.quantity ?? null,
      shakeBatches: habit.shakeBatches ?? [],
      shakeResetOn: habit.shakeResetOn,
    });
  }

  if (shouldShowWork(input.date, onLeave)) {
    items.push({
      kind: "work_start",
      id: "start",
      itemKey: "work_start:start",
      sortOrder: 0,
      doneAt: input.work.startedAt,
      work: input.work,
    });
    if (workNeedsEnd(input.work)) {
      items.push({
        kind: "work_end",
        id: "end",
        itemKey: "work_end:end",
        sortOrder: 0,
        doneAt: input.work.endedAt,
        work: input.work,
      });
    }
  }

  if (enabledKinds.has("steps")) {
    items.push({
      kind: "steps",
      id: "steps",
      itemKey: "steps:steps",
      sortOrder: 0,
      doneAt:
        input.activityLog.steps != null ? `${input.date}T23:00:00.000Z` : null,
      steps: input.activityLog.steps,
      stepsGoal: input.goals.stepsGoal,
    });
  }

  if (enabledKinds.has("activity_hours")) {
    items.push({
      kind: "activity_hours",
      id: "activity_hours",
      itemKey: "activity_hours:activity_hours",
      sortOrder: 0,
      doneAt:
        input.activityLog.activityHours != null
          ? `${input.date}T23:30:00.000Z`
          : null,
      activityHours: input.activityLog.activityHours,
      activityHoursGoal: input.goals.activityHoursGoal,
    });
  }

  if (enabledKinds.has("media") && input.media) {
    const mediaHabit = planHabits.find((h) => h.kind === "media");
    const hasLog = hasMediaDayActivity(
      input.media.dayLogs,
      input.media.otherLogs,
      input.media.cinemaVisits,
    );
    items.push({
      kind: "media",
      id: "media",
      itemKey: "media:media",
      sortOrder: 0,
      doneAt: hasLog ? `${input.date}T20:00:00.000Z` : null,
      habitId: mediaHabit?.id ?? "",
      label: mediaHabit?.label ?? "Läsa, titta & lyssna",
      icon: mediaHabit?.icon ?? "📺",
      accent: mediaHabit?.accent ?? "#a78bfa",
      media: input.media,
    });
  }

  if (input.liveEvents) {
    for (const event of input.liveEvents.dueEvents) {
      items.push({
        kind: "live_event",
        id: event.id,
        itemKey: `live_event:${event.id}`,
        sortOrder: 0,
        doneAt: event.attendedAt ? `${input.date}T21:00:00.000Z` : null,
        event,
      });
    }
  }

  if (input.tripDay) {
    items.push({
      kind: "trip_day",
      id: input.tripDay.periodId,
      itemKey: `trip_day:${input.tripDay.periodId}`,
      sortOrder: 0,
      doneAt: input.tripDay.doneAt,
      trip: input.tripDay,
    });
  }

  assignDefaultSortOrders(items, slots);

  if (input.savedOrder && input.savedOrder.size > 0) {
    applySavedOrder(items, input.savedOrder);
  } else {
    items.sort((a, b) => a.sortOrder - b.sortOrder);
    items.forEach((item, i) => {
      item.sortOrder = i;
    });
  }

  return sortDayPlanItems(withSkipFlags(items, skippedKeys));
}

/** Pending items keep plan order; completed sink to the bottom in check-off order. */
export function sortDayPlanItems(items: DayPlanItem[]): DayPlanItem[] {
  return [...items].sort((a, b) => {
    const aDone = Boolean(a.doneAt);
    const bDone = Boolean(b.doneAt);
    if (aDone !== bDone) return aDone ? 1 : -1;
    if (!aDone) return a.sortOrder - b.sortOrder;
    return (a.doneAt ?? "").localeCompare(b.doneAt ?? "");
  });
}

export function dayPlanItemLabel(item: DayPlanItem): string {
  switch (item.kind) {
    case "task":
      return musicSessionTitle(item.task, item.task.placement);
    case "task_checklist":
      return item.checklistItem.text;
    case "monthly_task":
      return item.task.title;
    case "gym":
      return item.session.label;
    case "cardio":
      return cardioSessionDisplay(item.session).label;
    case "sport":
      return item.session.label;
    case "bathing":
      return item.session.label;
    case "weight":
      return "Vikt";
    case "meal":
      return MEAL_LABEL[item.meal];
    case "snack":
      return SNACK_LABEL[item.slot];
    case "intake":
      return INTAKE_LABEL[item.intakeKind];
    case "habit":
      return item.label;
    case "work_start":
      return item.work.kind
        ? WORK_KIND_FULL_LABEL[item.work.kind]
        : "Jobb start";
    case "work_end":
      return "Jobb slut";
    case "steps":
      return "Steg";
    case "activity_hours":
      return "Aktivitet";
    case "media":
      return item.label;
    case "live_event":
      return item.event.title;
    case "trip_day":
      return formatTripDayTitle(
        item.trip.title,
        item.trip.dayIndex,
        item.trip.dayCount,
      );
  }
}

export function dayPlanItemIcon(item: DayPlanItem): string {
  switch (item.kind) {
    case "task":
      return musicSessionIcon(item.task, item.task.placement);
    case "task_checklist":
      return musicSessionIcon(item.task, item.task.placement);
    case "monthly_task":
      return item.task.icon;
    case "gym":
      return item.session.icon;
    case "cardio":
      return cardioSessionDisplay(item.session).icon;
    case "sport":
      return item.session.icon;
    case "bathing":
      return item.session.icon;
    case "weight":
      return "⚖️";
    case "meal":
      return MEAL_ICON[item.meal];
    case "snack":
      return SNACK_ICON[item.slot];
    case "intake":
      return INTAKE_ICON[item.intakeKind];
    case "habit":
      return item.icon;
    case "work_start":
      return item.work.kind ? WORK_KIND_ICON[item.work.kind] : "💼";
    case "work_end":
      return "💼";
    case "steps":
      return "👟";
    case "activity_hours":
      return "⏱";
    case "media":
      return item.icon;
    case "live_event":
      return "🎫";
    case "trip_day":
      return "✈️";
  }
}

export function dayPlanItemAccent(item: DayPlanItem): string {
  switch (item.kind) {
    case "task":
      return item.task.accent;
    case "task_checklist":
      return item.task.accent;
    case "monthly_task":
      return item.task.accent;
    case "gym":
      return item.session.accent;
    case "cardio":
      return cardioSessionDisplay(item.session).accent;
    case "sport":
      return item.session.accent;
    case "bathing":
      return item.session.accent;
    case "weight":
      return "#c084fc";
    case "meal":
      return "#ff9a3c";
    case "snack":
      return "#ffcf3a";
    case "intake":
      return "#6ee7a3";
    case "habit":
      return item.accent;
    case "work_start":
    case "work_end":
      return "#94a3b8";
    case "steps":
      return "#5fb6ff";
    case "activity_hours":
      return "#c084fc";
    case "media":
      return item.accent;
    case "live_event":
      return "#f472b6";
    case "trip_day":
      return "#f472b6";
  }
}

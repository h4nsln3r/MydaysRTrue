import "server-only";
import { getBathingWeekSummary } from "@/lib/bathing.server";
import { getCardioWeekSummary } from "@/lib/cardio.server";
import { getSportWeekSummary } from "@/lib/sport.server";
import { cardioSessionDisplay, formatCardioDetail } from "@/lib/cardio";
import { formatSportDetail } from "@/lib/sport";
import { getGymWeekSummary } from "@/lib/gym.server";
import { formatWeeklyTaskDetail, formatFestOccasionWhen, formatMonthlyTaskDetail, isCodingWeeklyTaskKey, isGameWeeklyTaskKey, isMonthlyTaskRepeatable, isRingWeeklyTaskKey, isWeeklyTaskRepeatable, musicSessionIcon, musicSessionTitle, type MonthlyCompletion, type MonthlyTaskForMonth, type Weekday, type WeeklyTaskCompletionKind } from "@/lib/tasks";
import { getWeekSummary, getMonthlyBillsForWeek } from "@/lib/tasks.server";
import { getWeightWeekPlan } from "@/lib/weight.server";
import { getGorShakeWeekPlan } from "@/lib/habits.server";
import { todayLocalISO } from "@/lib/date";
import { formatBillAmountKr, formatBillSubtitle, resolveMonthlyBillsForWeek, isMonthlyTaskComplete } from "@/lib/monthly-bills";
import {
  CARPAY_TASK_KEY,
  SALARY_TASK_KEY,
  carpayAmountFromSalary,
  carpayUsesSalaryShare,
  monthlyTaskDisplayTitle,
} from "@/lib/monthly-finance";
import {
  weekPlanBathingPlacementDragId,
  weekPlanBathingSourceDragId,
  weekPlanCardioPlacementDragId,
  weekPlanCardioSourceDragId,
  weekPlanDragId,
  weekPlanMonthlyBillDragId,
  weekPlanMonthlyInstanceDragId,
  weekPlanMonthlySourceDragId,
  weekPlanShakeSourceDragId,
  weekPlanSportPlacementDragId,
  weekPlanSportSourceDragId,
  weekPlanTaskPlacementDragId,
  weekPlanTaskSourceDragId,
  type UnifiedWeekPlan,
  type WeekPlanItem,
} from "@/lib/week-plan";
import { WEIGHT_ITEM_ID } from "@/lib/weight";

function amountForMonthTask(
  tasks: MonthlyTaskForMonth[],
  completionsByTaskMonth: Map<string, MonthlyCompletion[]>,
  monthStart: string,
  taskKey: string,
): number | null {
  const task = tasks.find((entry) => entry.key === taskKey);
  if (!task) return null;
  const comps = completionsByTaskMonth.get(`${task.id}|${monthStart}`);
  const primary = comps?.find((completion) => !completion.isInstance) ?? comps?.[0];
  const amount = primary?.amount;
  return amount != null && Number.isFinite(amount) ? amount : null;
}

function plannedAmountKr(
  task: MonthlyTaskForMonth,
  monthStart: string,
  tasks: MonthlyTaskForMonth[],
  completionsByTaskMonth: Map<string, MonthlyCompletion[]>,
): number | null {
  if (task.key !== CARPAY_TASK_KEY || !carpayUsesSalaryShare(monthStart)) {
    return task.defaultAmountKr;
  }
  return (
    carpayAmountFromSalary(
      amountForMonthTask(tasks, completionsByTaskMonth, monthStart, SALARY_TASK_KEY),
      monthStart,
    ) ?? task.defaultAmountKr
  );
}

const KIND_SORT: Record<WeekPlanItem["kind"], number> = {
  gym: 0,
  cardio: 1,
  sport: 2,
  bathing: 3,
  task: 4,
  monthly_bill: 5,
  weight: 6,
  shake: 7,
};

function dayPlanSortOrder(
  weekday: Weekday | null,
  daySortOrder: number,
  backlogOrder: number,
): number {
  return weekday != null ? daySortOrder : backlogOrder;
}

function weekTaskSubtitle(
  task: {
    notes: string | null;
    completionKind: WeeklyTaskCompletionKind;
    key?: string | null;
  },
  placement: Parameters<typeof formatWeeklyTaskDetail>[0] | null | undefined,
): string | null {
  if (isGameWeeklyTaskKey(task.key) && !placement?.gameId) {
    return "Skriv vad ni ska spela";
  }
  if (isCodingWeeklyTaskKey(task.key) && !placement?.codingActivity) {
    return "Välj kodning, lära eller friend kod";
  }
  if (isCodingWeeklyTaskKey(task.key) && placement?.codingActivity) {
    return placement
      ? formatWeeklyTaskDetail(placement, task.completionKind)
      : null;
  }
  if (isRingWeeklyTaskKey(task.key) && !placement?.callPerson) {
    return "Välj vem du ska ringa";
  }
  if (isRingWeeklyTaskKey(task.key) && placement?.callPerson) {
    return placement
      ? formatWeeklyTaskDetail(placement, task.completionKind)
      : null;
  }
  if (placement) {
    const detail = formatWeeklyTaskDetail(placement, task.completionKind);
    if (detail) return detail;
  }
  if (task.completionKind === "music") {
    return placement?.musicActivity ? null : "Välj vad du ska göra";
  }
  if (task.completionKind === "shop") {
    return placement?.spendKind ? null : "Välj mat, privat eller delat";
  }
  if (task.completionKind === "expense") {
    return placement?.spendKind ? null : "Välj privat eller delat";
  }
  return task.notes;
}

function sortItems(items: WeekPlanItem[]): WeekPlanItem[] {
  return [...items].sort((a, b) => {
    const kd = KIND_SORT[a.kind] - KIND_SORT[b.kind];
    if (kd !== 0) return kd;
    return a.sortOrder - b.sortOrder;
  });
}

/** Prefer a placed monthly row over the same dragId sitting in backlog. */
function dedupeMonthlyWeekPlanItems(items: WeekPlanItem[]): WeekPlanItem[] {
  const monthlyByDragId = new Map<string, WeekPlanItem>();
  const rest: WeekPlanItem[] = [];

  for (const item of items) {
    if (item.kind !== "monthly_bill") {
      rest.push(item);
      continue;
    }
    const existing = monthlyByDragId.get(item.dragId);
    if (!existing) {
      monthlyByDragId.set(item.dragId, item);
      continue;
    }
    if (existing.weekday == null && item.weekday != null) {
      monthlyByDragId.set(item.dragId, item);
    }
  }

  return [...rest, ...monthlyByDragId.values()];
}

/** All weekly activities merged for the unified plan board. */
export async function getUnifiedWeekPlan(
  userId: string,
  weekStart: string,
): Promise<UnifiedWeekPlan> {
  const [gymWeek, cardioWeek, sportWeek, bathingWeek, taskWeek, weightPlan, billsWeek, shakePlan] =
    await Promise.all([
      getGymWeekSummary(userId, weekStart),
      getCardioWeekSummary(userId, weekStart),
      getSportWeekSummary(userId, weekStart),
      getBathingWeekSummary(userId, weekStart),
      getWeekSummary(userId, weekStart),
      getWeightWeekPlan(userId, weekStart),
      getMonthlyBillsForWeek(userId, weekStart),
      getGorShakeWeekPlan(userId, weekStart),
    ]);

  const items: WeekPlanItem[] = [];

  for (const s of gymWeek.sessions) {
    items.push({
      dragId: weekPlanDragId("gym", s.id),
      kind: "gym",
      templateId: s.id,
      label: s.label,
      subtitle: s.description,
      icon: s.icon,
      accent: s.accent,
      defaultWeekday: s.defaultWeekday,
      weekday: s.placement.weekday,
      done: Boolean(s.placement.doneAt),
      sortOrder: dayPlanSortOrder(
        s.placement.weekday,
        s.placement.daySortOrder,
        s.sortOrder,
      ),
      warmup: s.placement.warmup,
      session: s,
    });
  }

  for (const t of cardioWeek.templates) {
    items.push({
      dragId: weekPlanCardioSourceDragId(t.id),
      kind: "cardio",
      cardioRole: "source",
      templateId: t.id,
      placementId: null,
      label: t.label,
      subtitle: t.description,
      icon: t.icon,
      accent: t.accent,
      defaultWeekday: t.defaultWeekday,
      weekday: null,
      done: false,
      sortOrder: t.sortOrder,
      session: {
        ...t,
        placement: {
          id: "",
          templateId: t.id,
          weekStart,
          weekday: null,
          daySortOrder: 0,
          planKind: null,
          actualKind: null,
          note: null,
          doneAt: null,
        },
      },
    });
  }

  for (const s of cardioWeek.placedSessions) {
    const display = cardioSessionDisplay(s);
    const detail = formatCardioDetail(s.placement);
    items.push({
      dragId: weekPlanCardioPlacementDragId(s.placement.id),
      kind: "cardio",
      cardioRole: "placement",
      templateId: s.id,
      placementId: s.placement.id,
      label: display.label,
      subtitle: s.placement.doneAt
        ? detail
        : s.placement.planKind
          ? `Plan: ${display.label}`
          : s.description,
      icon: display.icon,
      accent: display.accent,
      defaultWeekday: s.defaultWeekday,
      weekday: s.placement.weekday,
      done: Boolean(s.placement.doneAt),
      sortOrder: dayPlanSortOrder(
        s.placement.weekday,
        s.placement.daySortOrder,
        s.sortOrder,
      ),
      session: s,
    });
  }

  for (const t of sportWeek.templates) {
    items.push({
      dragId: weekPlanSportSourceDragId(t.id),
      kind: "sport",
      sportRole: "source",
      templateId: t.id,
      placementId: null,
      label: t.label,
      subtitle: t.description,
      icon: t.icon,
      accent: t.accent,
      defaultWeekday: t.defaultWeekday,
      weekday: null,
      done: false,
      sortOrder: t.sortOrder,
      session: {
        ...t,
        placement: {
          id: "",
          templateId: t.id,
          weekStart,
          weekday: null,
          daySortOrder: 0,
          planSport: null,
          actualSport: null,
          sportId: null,
          note: null,
          companions: null,
          doneAt: null,
        },
      },
    });
  }

  for (const s of sportWeek.placedSessions) {
    const detail = formatSportDetail(s.placement);
    items.push({
      dragId: weekPlanSportPlacementDragId(s.placement.id),
      kind: "sport",
      sportRole: "placement",
      templateId: s.id,
      placementId: s.placement.id,
      label: s.label,
      subtitle: s.placement.doneAt
        ? detail
        : s.placement.planSport
          ? `Plan: ${s.placement.planSport}`
          : s.description,
      icon: s.icon,
      accent: s.accent,
      defaultWeekday: s.defaultWeekday,
      weekday: s.placement.weekday,
      done: Boolean(s.placement.doneAt),
      sortOrder: dayPlanSortOrder(
        s.placement.weekday,
        s.placement.daySortOrder,
        s.sortOrder,
      ),
      session: s,
    });
  }

  for (const t of bathingWeek.templates) {
    items.push({
      dragId: weekPlanBathingSourceDragId(t.id),
      kind: "bathing",
      bathingRole: "source",
      templateId: t.id,
      placementId: null,
      label: t.label,
      subtitle: t.description,
      icon: t.icon,
      accent: t.accent,
      defaultWeekday: t.defaultWeekday,
      weekday: null,
      done: false,
      sortOrder: t.sortOrder,
      session: {
        ...t,
        placement: {
          id: "",
          templateId: t.id,
          weekStart,
          weekday: null,
          daySortOrder: 0,
          waterTempC: null,
          doneAt: null,
          note: null,
        },
      },
    });
  }

  for (const s of bathingWeek.placedSessions) {
    items.push({
      dragId: weekPlanBathingPlacementDragId(s.placement.id),
      kind: "bathing",
      bathingRole: "placement",
      templateId: s.id,
      placementId: s.placement.id,
      label: s.label,
      subtitle: s.description,
      icon: s.icon,
      accent: s.accent,
      defaultWeekday: s.defaultWeekday,
      weekday: s.placement.weekday,
      done: Boolean(s.placement.doneAt),
      sortOrder: dayPlanSortOrder(
        s.placement.weekday,
        s.placement.daySortOrder,
        s.sortOrder,
      ),
      session: s,
    });
  }

  for (const t of taskWeek.tasks) {
    const repeatable = isWeeklyTaskRepeatable(t);
    const placed = t.placements.filter((p) => p.weekday != null && !p.onHold);
    const backlogOrphans = t.placements.filter(
      (p) => p.weekday == null && !p.onHold,
    );

    if (repeatable) {
      items.push({
        dragId: weekPlanTaskSourceDragId(t.id),
        kind: "task",
        taskRole: "source",
        taskId: t.id,
        placementId: null,
        taskKey: t.key,
        categoryId: t.categoryId,
        completionKind: t.completionKind,
        placement: null,
        checklist: t.checklist,
        musicTodos: t.musicTodos,
        homeTodos: t.homeTodos,
        shopTodos: t.shopTodos,
        codingTodos: t.codingTodos,
        label: t.title,
        subtitle: t.notes,
        icon: t.icon,
        accent: t.accent,
        defaultWeekday: t.defaultWeekday,
        weekday: null,
        done: false,
        sortOrder: t.sortOrder,
        singleWeekStart: t.singleWeekStart,
        weeklyGoal: t.weeklyGoal,
      });

      for (const placement of placed) {
        const done = Boolean(placement.doneAt);
        items.push({
          dragId: weekPlanTaskPlacementDragId(placement.id),
          kind: "task",
          taskRole: "placement",
          taskId: t.id,
          placementId: placement.id,
          taskKey: t.key,
          categoryId: t.categoryId,
          completionKind: t.completionKind,
          placement,
          checklist: t.checklist,
          musicTodos: t.musicTodos,
          homeTodos: t.homeTodos,
          shopTodos: t.shopTodos,
          codingTodos: t.codingTodos,
          label: musicSessionTitle(t, placement),
          subtitle: weekTaskSubtitle(t, placement),
          icon: musicSessionIcon(t, placement),
          accent: t.accent,
          defaultWeekday: t.defaultWeekday,
          weekday: placement.weekday,
          done,
          sortOrder: dayPlanSortOrder(
            placement.weekday,
            placement.daySortOrder,
            t.sortOrder,
          ),
          singleWeekStart: t.singleWeekStart,
          weeklyGoal: t.weeklyGoal,
        });
      }
      continue;
    }

    if (t.completionKind === "laundry" && placed.length > 1) {
      for (const placement of placed) {
        const done = Boolean(placement.doneAt);
        items.push({
          dragId: weekPlanTaskPlacementDragId(placement.id),
          kind: "task",
          taskRole: "placement",
          taskId: t.id,
          placementId: placement.id,
          taskKey: t.key,
          categoryId: t.categoryId,
          completionKind: t.completionKind,
          placement,
          checklist: t.checklist,
          musicTodos: t.musicTodos,
          homeTodos: t.homeTodos,
          shopTodos: t.shopTodos,
          codingTodos: t.codingTodos,
          label: musicSessionTitle(t, placement),
          subtitle: weekTaskSubtitle(t, placement),
          icon: musicSessionIcon(t, placement),
          accent: t.accent,
          defaultWeekday: t.defaultWeekday,
          weekday: placement.weekday,
          done,
          sortOrder: dayPlanSortOrder(
            placement.weekday,
            placement.daySortOrder,
            t.sortOrder,
          ),
          singleWeekStart: t.singleWeekStart,
          weeklyGoal: t.weeklyGoal,
        });
      }
      continue;
    }

    // Non-repeatable: one board item (backlog orphan or placed). Prefer placed.
    const placement = placed[0] ?? backlogOrphans[0] ?? t.placement;
    const done = Boolean(placement?.doneAt);
    items.push({
      dragId: weekPlanDragId("task", t.id),
      kind: "task",
      taskRole: "placement",
      taskId: t.id,
      placementId: placement?.id ?? null,
      taskKey: t.key,
      categoryId: t.categoryId,
      completionKind: t.completionKind,
      placement,
      checklist: t.checklist,
      musicTodos: t.musicTodos,
      homeTodos: t.homeTodos,
      shopTodos: t.shopTodos,
      codingTodos: t.codingTodos,
      label: musicSessionTitle(t, placement),
      subtitle: weekTaskSubtitle(t, placement),
      icon: musicSessionIcon(t, placement),
      accent: t.accent,
      defaultWeekday: t.defaultWeekday,
      weekday: placement?.weekday ?? null,
      done,
      sortOrder: dayPlanSortOrder(
        placement?.weekday ?? null,
        placement?.daySortOrder ?? 0,
        t.sortOrder,
      ),
      singleWeekStart: t.singleWeekStart,
      weeklyGoal: t.weeklyGoal,
    });
  }

  if (weightPlan.enabled) {
    items.push({
      dragId: weekPlanDragId("weight", WEIGHT_ITEM_ID),
      kind: "weight",
      label: "Vägning",
      subtitle: "En gång per vecka",
      icon: "⚖️",
      accent: "#c084fc",
      defaultWeekday: weightPlan.defaultWeekday,
      weekday: weightPlan.weekday,
      done: Boolean(weightPlan.log),
      sortOrder: dayPlanSortOrder(
        weightPlan.weekday,
        weightPlan.daySortOrder,
        9999,
      ),
      enabled: weightPlan.enabled,
      log: weightPlan.log,
      plan: weightPlan,
    });
  }

  if (shakePlan) {
    items.push({
      dragId: weekPlanShakeSourceDragId(shakePlan.habitId),
      kind: "shake",
      shakeRole: "source",
      habitId: shakePlan.habitId,
      label: shakePlan.label,
      subtitle: "Dra till en dag för att börja om",
      icon: shakePlan.icon,
      accent: shakePlan.accent,
      defaultWeekday: null,
      weekday: null,
      done: false,
      sortOrder: 50,
    });
    if (shakePlan.weekday != null) {
      items.push({
        dragId: weekPlanDragId("shake", shakePlan.habitId),
        kind: "shake",
        shakeRole: "placement",
        habitId: shakePlan.habitId,
        label: shakePlan.label,
        subtitle: "Gör shakes — förrådet räknas från den här dagen",
        icon: shakePlan.icon,
        accent: shakePlan.accent,
        defaultWeekday: null,
        weekday: shakePlan.weekday,
        done: shakePlan.done,
        sortOrder: dayPlanSortOrder(shakePlan.weekday, 0, 50),
      });
    }
  }

  const { placed, backlog } = resolveMonthlyBillsForWeek(
    billsWeek.tasks,
    weekStart,
    billsWeek.completionsByTaskMonth,
    billsWeek.categories,
    todayLocalISO(),
  );

  for (const slot of placed) {
    const completion = slot.task.completion;
    const repeatable = isMonthlyTaskRepeatable(slot.task);
    const defaultAmountKr = plannedAmountKr(
      slot.task,
      slot.monthStart,
      billsWeek.tasks,
      billsWeek.completionsByTaskMonth,
    );
    const taskForAmount = { ...slot.task, defaultAmountKr };
    items.push({
      dragId: repeatable && completion
        ? weekPlanMonthlyInstanceDragId(completion.id)
        : weekPlanMonthlyBillDragId(slot.task.id, slot.monthStart),
      kind: "monthly_bill",
      monthlyRole: "placement",
      taskId: slot.task.id,
      taskKey: slot.task.key,
      categoryId: slot.task.categoryId,
      monthStart: slot.monthStart,
      scheduledDayOfMonth:
        completion?.scheduledDayOfMonth ?? slot.task.dayOfMonth,
      completionKind: slot.task.completionKind,
      completion,
      notes: slot.task.notes,
      defaultAmountKr,
      label: monthlyTaskDisplayTitle(slot.task, completion),
      subtitle: repeatable
        ? formatFestOccasionWhen(completion ?? { occasion: null, scheduledDayOfMonth: null, doneAt: null }, slot.monthStart)
        : slot.task.completionKind === "finance"
          ? formatMonthlyTaskDetail(slot.task, completion) ??
            slot.task.notes ??
            "Fyll i ekonomitabellen"
          : slot.task.completionKind === "amount"
            ? formatMonthlyTaskDetail(slot.task, completion) ??
              formatBillAmountKr({ ...taskForAmount, completion })
            : formatBillSubtitle({ ...taskForAmount, completion }) ??
              (slot.task.paidAlone ? "Bara du betalar" : slot.task.notes),
      icon: slot.task.icon,
      accent: slot.task.accent,
      defaultWeekday: null,
      weekday: slot.weekday as Weekday,
      done: isMonthlyTaskComplete(slot.task, completion),
      sortOrder: dayPlanSortOrder(
        slot.weekday as Weekday,
        completion?.daySortOrder ?? 0,
        8000 + slot.task.sortOrder,
      ),
      singleMonthStart: slot.task.singleMonthStart,
      isRepeatable: repeatable,
    });
  }

  for (const entry of backlog) {
    const completion = entry.task.completion;
    const repeatable = isMonthlyTaskRepeatable(entry.task);
    const defaultAmountKr = plannedAmountKr(
      entry.task,
      entry.monthStart,
      billsWeek.tasks,
      billsWeek.completionsByTaskMonth,
    );
    const taskForAmount = { ...entry.task, defaultAmountKr };
    items.push({
      dragId: repeatable
        ? weekPlanMonthlySourceDragId(entry.task.id, entry.monthStart)
        : weekPlanMonthlyBillDragId(entry.task.id, entry.monthStart),
      kind: "monthly_bill",
      monthlyRole: repeatable ? "source" : "placement",
      taskId: entry.task.id,
      taskKey: entry.task.key,
      categoryId: entry.task.categoryId,
      monthStart: entry.monthStart,
      scheduledDayOfMonth: null,
      completionKind: entry.task.completionKind,
      completion: repeatable ? null : completion,
      notes: entry.task.notes,
      defaultAmountKr,
      label: monthlyTaskDisplayTitle(entry.task),
      subtitle: repeatable
        ? "Dra till en dag — skriv slags fest där. Källan ligger kvar så du kan lägga fler"
        : entry.task.completionKind === "finance"
          ? formatMonthlyTaskDetail(entry.task, completion) ??
            entry.task.notes ??
            "Placera på en dag — fyll i ekonomitabellen"
          : entry.task.completionKind === "amount"
            ? formatMonthlyTaskDetail(entry.task, completion) ??
              formatBillAmountKr({ ...taskForAmount, completion })
            : entry.task.paidAlone
              ? "Välj betalningsdag — samma dag varje månad"
              : formatBillAmountKr({ ...taskForAmount, completion }) ??
                entry.task.notes ??
                "Placera på en dag den här månaden",
      icon: entry.task.icon,
      accent: entry.task.accent,
      defaultWeekday: null,
      weekday: null,
      done: false,
      sortOrder: 8000 + entry.task.sortOrder,
      singleMonthStart: entry.task.singleMonthStart,
      isRepeatable: repeatable,
    });
  }

  const allCategories = [
    ...taskWeek.categories,
    ...billsWeek.categories.filter(
      (c) => !taskWeek.categories.some((w) => w.id === c.id),
    ),
  ];

  return {
    weekStart,
    items: sortItems(dedupeMonthlyWeekPlanItems(items)),
    categories: allCategories,
  };
}

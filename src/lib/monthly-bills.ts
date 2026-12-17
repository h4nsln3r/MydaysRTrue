import {
  addDaysISO,
  localISOFromTimestamp,
  parseLocalISO,
  todayLocalISO,
  weekStartISO,
} from "@/lib/date";
import { FINANCE_EKONOMI_TASK_KEY, formatKr, monthPlanEkonomiHref } from "@/lib/monthly-finance";
import {
  isKlarnaBill,
  isMonthlyTaskRepeatable,
  klarnaPurchaseSummary,
  monthlyTaskCompletions,
  type MonthlyCompletion,
  type MonthlyTask,
  type MonthlyTaskForMonth,
  type TaskCategory,
} from "@/lib/tasks";

export const BILLS_CATEGORY_NAME = "Räkningar";
export const FINANCE_CATEGORY_NAME = "Ekonomi";
export const SAVINGS_CATEGORY_NAME = "Sparande";

export function billsCategoryId(categories: TaskCategory[]): string | null {
  return categories.find((c) => c.name === BILLS_CATEGORY_NAME)?.id ?? null;
}

export function financeCategoryId(categories: TaskCategory[]): string | null {
  return categories.find((c) => c.name === FINANCE_CATEGORY_NAME)?.id ?? null;
}

export function savingsCategoryId(categories: TaskCategory[]): string | null {
  return categories.find((c) => c.name === SAVINGS_CATEGORY_NAME)?.id ?? null;
}

export function isMonthlyBill(
  task: Pick<MonthlyTask, "categoryId">,
  categories: TaskCategory[],
): boolean {
  const id = billsCategoryId(categories);
  return id != null && task.categoryId === id;
}

export function isMonthlySavings(
  task: Pick<MonthlyTask, "categoryId">,
  categories: TaskCategory[],
): boolean {
  const id = savingsCategoryId(categories);
  return id != null && task.categoryId === id;
}

/** Monthly tasks that can be placed on a day (bills, savings, salary, ekonomi). */
export function isWeekPlannableMonthlyTask(
  task: Pick<MonthlyTask, "categoryId" | "completionKind" | "key" | "isRepeatable">,
  categories: TaskCategory[],
): boolean {
  if (isMonthlyBill(task, categories)) return true;
  const savingsId = savingsCategoryId(categories);
  if (
    savingsId != null &&
    task.categoryId === savingsId &&
    task.completionKind === "amount"
  ) {
    return true;
  }
  const financeId = financeCategoryId(categories);
  if (financeId != null && task.categoryId === financeId) {
    if (task.completionKind === "finance") return true;
    if (
      task.completionKind === "amount" &&
      task.key !== FINANCE_EKONOMI_TASK_KEY
    ) {
      return true;
    }
  }
  if (isMonthlyTaskRepeatable(task)) return true;
  return false;
}

export function isMonthlyFinanceTask(
  task: Pick<MonthlyTask, "completionKind" | "key">,
): boolean {
  return (
    task.completionKind === "finance" ||
    task.key === FINANCE_EKONOMI_TASK_KEY
  );
}

export function isMonthlyAmountTask(
  task: Pick<MonthlyTask, "completionKind">,
): boolean {
  return task.completionKind === "amount";
}

/** Done, or amount saved for amount-tasks (counts as complete in UI). */
export function isMonthlyTaskComplete(
  task: Pick<MonthlyTask, "completionKind">,
  completion: MonthlyCompletion | null | undefined,
): boolean {
  if (completion?.doneAt) return true;
  return (
    isMonthlyAmountTask(task) &&
    completion?.amount != null &&
    Number.isFinite(completion.amount)
  );
}

export type MonthlyTaskVisualStatus =
  | "done"
  | "planned"
  | "missed"
  | "unplaced";

export function monthlyTaskVisualStatus(
  task: Pick<MonthlyTask, "dayOfMonth" | "completionKind">,
  completion: MonthlyCompletion | null | undefined,
  monthStart: string,
  today: string,
): MonthlyTaskVisualStatus {
  if (isMonthlyTaskComplete(task, completion)) return "done";

  const schedule = resolveMonthlyTaskSchedule(task, completion ?? null, monthStart);
  if (!schedule.isPlanned) return "unplaced";

  if (schedule.dayOfMonth != null) {
    const scheduledDate = dateInMonth(monthStart, schedule.dayOfMonth);
    if (scheduledDate > today) return "planned";
    if (scheduledDate === today) return "planned";
    return "missed";
  }

  return "planned";
}

export function effectiveBillAmountKr(task: MonthlyTaskForMonth): number | null {
  const actual = task.completion?.amount;
  if (actual != null && Number.isFinite(actual)) return actual;
  if (task.defaultAmountKr != null && Number.isFinite(task.defaultAmountKr)) {
    return task.defaultAmountKr;
  }
  return null;
}

export function formatBillAmountKr(task: MonthlyTaskForMonth): string | null {
  const amount = effectiveBillAmountKr(task);
  if (amount == null) return null;
  if (isKlarnaBill(task) && amount === 0) return "0 kr · inget handlat";
  return formatKr(amount);
}

/** Amount plus the Klarna purchase list, for week cards and similar one-liners. */
export function formatBillSubtitle(task: MonthlyTaskForMonth): string | null {
  const amount = formatBillAmountKr(task);
  const purchases = isKlarnaBill(task)
    ? klarnaPurchaseSummary(task.completion?.note)
    : null;
  if (amount && purchases) return `${amount} · ${purchases}`;
  return amount;
}

export interface MonthlyBillsTotal {
  billCount: number;
  withAmount: number;
  missingAmount: number;
  totalKr: number;
  /** Bills split across the household. */
  sharedKr: number;
  sharedCount: number;
  sharedWithAmount: number;
  /** Bills only you pay. */
  soloKr: number;
  soloCount: number;
  soloWithAmount: number;
  /** Your half of the shared bills. */
  perPersonKr: number;
  /** Your half of shared bills, plus everything you pay alone. */
  myShareKr: number;
}

export function sumMonthlyBills(
  tasks: MonthlyTaskForMonth[],
  categories: TaskCategory[],
): MonthlyBillsTotal {
  const bills = tasks.filter((t) => isMonthlyBill(t, categories));
  let totalKr = 0;
  let sharedKr = 0;
  let soloKr = 0;
  let withAmount = 0;
  let sharedCount = 0;
  let sharedWithAmount = 0;
  let soloCount = 0;
  let soloWithAmount = 0;
  for (const bill of bills) {
    if (bill.paidAlone) soloCount += 1;
    else sharedCount += 1;
    const amount = effectiveBillAmountKr(bill);
    if (amount == null) continue;
    totalKr += amount;
    withAmount += 1;
    if (bill.paidAlone) {
      soloKr += amount;
      soloWithAmount += 1;
    } else {
      sharedKr += amount;
      sharedWithAmount += 1;
    }
  }
  const perPersonKr = sharedKr / 2;
  return {
    billCount: bills.length,
    withAmount,
    missingAmount: bills.length - withAmount,
    totalKr,
    sharedKr,
    sharedCount,
    sharedWithAmount,
    soloKr,
    soloCount,
    soloWithAmount,
    perPersonKr,
    myShareKr: perPersonKr + soloKr,
  };
}

/** Shared (not paidAlone) bills for the month, sorted by title. */
export function sharedMonthlyBills(
  tasks: MonthlyTaskForMonth[],
  categories: TaskCategory[],
): MonthlyTaskForMonth[] {
  return tasks
    .filter((t) => isMonthlyBill(t, categories) && !t.paidAlone)
    .sort((a, b) => a.title.localeCompare(b.title, "sv"));
}

export type MonthlyScheduleSource = "explicit" | "default" | "none";

export interface MonthlyTaskSchedule {
  monthStart: string;
  weekStart: string | null;
  dayOfMonth: number | null;
  isPlanned: boolean;
  source: MonthlyScheduleSource;
}

/** All ISO week starts (Mondays) that overlap a calendar month. */
export function weeksInMonth(monthStart: string): string[] {
  const [y, m] = monthStart.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const monthEnd = `${monthStart.slice(0, 7)}-${String(lastDay).padStart(2, "0")}`;

  const weeks = new Set<string>();
  let cursor = monthStart;
  while (cursor <= monthEnd) {
    weeks.add(weekStartISO(parseLocalISO(cursor)));
    cursor = addDaysISO(cursor, 1);
  }
  return [...weeks].sort();
}

/** Effective due day for a bill in a given month (per-month override wins). */
export function effectiveScheduledDay(
  task: Pick<MonthlyTask, "dayOfMonth">,
  completion:
    | Pick<
        MonthlyCompletion,
        "scheduledDayOfMonth" | "scheduledWeekStart" | "isUnscheduled"
      >
    | null
    | undefined,
  monthStart?: string,
): number | null {
  return resolveMonthlyTaskSchedule(task, completion ?? null, monthStart ?? "")
    .dayOfMonth;
}

export interface MonthlyTaskScheduleOptions {
  /** Keep schedule visible after completion (day view matches weekly tasks). */
  includeWhenDone?: boolean;
}

/**
 * Resolve how a monthly task is planned for a month.
 * Uses explicit completion row, else `day_of_month` default unless marked unscheduled.
 */
export function resolveMonthlyTaskSchedule(
  task: Pick<MonthlyTask, "dayOfMonth">,
  completion:
    | Partial<
        Pick<
          MonthlyCompletion,
          | "doneAt"
          | "scheduledDayOfMonth"
          | "scheduledWeekStart"
          | "isUnscheduled"
        >
      >
    | null,
  monthStart: string,
  options?: MonthlyTaskScheduleOptions,
): MonthlyTaskSchedule {
  const none = (): MonthlyTaskSchedule => ({
    monthStart,
    weekStart: null,
    dayOfMonth: null,
    isPlanned: false,
    source: "none",
  });

  if (completion?.doneAt && !options?.includeWhenDone) return none();
  if (completion?.isUnscheduled) return none();

  if (completion) {
    const day = completion.scheduledDayOfMonth;
    if (day != null) {
      const weekStart = weekStartISO(
        parseLocalISO(dateInMonth(monthStart, day)),
      );
      return {
        monthStart,
        weekStart: completion.scheduledWeekStart ?? weekStart,
        dayOfMonth: day,
        isPlanned: true,
        source: "explicit",
      };
    }
    if (completion.scheduledWeekStart) {
      return {
        monthStart,
        weekStart: completion.scheduledWeekStart,
        dayOfMonth: null,
        isPlanned: true,
        source: "explicit",
      };
    }
  }

  if (task.dayOfMonth != null) {
    const day = task.dayOfMonth;
    return {
      monthStart,
      weekStart: weekStartISO(parseLocalISO(dateInMonth(monthStart, day))),
      dayOfMonth: day,
      isPlanned: true,
      source: "default",
    };
  }

  return none();
}

export function completionsForTaskMonth(
  map: Map<string, MonthlyCompletion[]>,
  taskId: string,
  monthStart: string,
): MonthlyCompletion[] {
  return map.get(`${taskId}|${monthStart}`) ?? [];
}

export function primaryMonthlyCompletion(
  completions: MonthlyCompletion[] | undefined,
): MonthlyCompletion | null {
  if (!completions?.length) return null;
  return completions.find((c) => !c.isInstance) ?? completions[0];
}

/**
 * Day view and diary: a placed monthly task stays on its scheduled calendar
 * day even if it was logged later, including a one-off. Completion date is
 * only used when there is no day placement.
 */
export function monthlyTaskVisibleOnLocalDate(
  task: Pick<MonthlyTask, "dayOfMonth" | "singleMonthStart">,
  completion: MonthlyCompletion | null | undefined,
  localDate: string,
  options?: MonthlyTaskScheduleOptions,
): boolean {
  const monthStart = monthStartFromDate(localDate);
  if (task.singleMonthStart && task.singleMonthStart !== monthStart) {
    return false;
  }
  // Explicitly taken off the calendar. A completion logged the same day
  // must not put the row back on the day view.
  if (completion?.isUnscheduled) return false;

  const schedule = resolveMonthlyTaskSchedule(
    task,
    completion ?? null,
    monthStart,
    options,
  );
  if (schedule.isPlanned && schedule.dayOfMonth != null) {
    return dateInMonth(monthStart, schedule.dayOfMonth) === localDate;
  }

  return Boolean(
    completion?.doneAt &&
      localISOFromTimestamp(completion.doneAt) === localDate,
  );
}

/** Monthly tasks for a calendar day (day view / week parity). */
export function monthlyTasksOnLocalDate(
  tasks: MonthlyTaskForMonth[],
  localDate: string,
  completionsByTaskMonth?: Map<string, MonthlyCompletion[]>,
  options?: MonthlyTaskScheduleOptions,
): MonthlyTaskForMonth[] {
  const monthStart = monthStartFromDate(localDate);
  const results: MonthlyTaskForMonth[] = [];

  const add = (task: MonthlyTaskForMonth) => {
    results.push(task);
  };

  for (const task of tasks) {
    if (task.singleMonthStart && task.singleMonthStart !== monthStart) continue;

    const fromMap = completionsByTaskMonth
      ? completionsForTaskMonth(completionsByTaskMonth, task.id, monthStart)
      : null;
    const all = fromMap ?? monthlyTaskCompletions(task);

    if (isMonthlyTaskRepeatable(task)) {
      for (const completion of all) {
        const taskWithCompletion: MonthlyTaskForMonth = {
          ...task,
          completion,
          completions: [completion],
        };
        if (
          monthlyTaskVisibleOnLocalDate(
            task,
            completion,
            localDate,
            options,
          )
        ) {
          add(taskWithCompletion);
        }
      }
      continue;
    }

    const completion =
      primaryMonthlyCompletion(all) ?? task.completion ?? null;
    const taskWithCompletion = { ...task, completion, completions: all };

    if (monthlyTaskVisibleOnLocalDate(task, completion, localDate, options)) {
      add(taskWithCompletion);
    }
  }

  return results.sort((a, b) => {
    const ao = a.completion?.daySortOrder ?? a.sortOrder;
    const bo = b.completion?.daySortOrder ?? b.sortOrder;
    return ao - bo;
  });
}

/** Attach all week-context completions onto monthly tasks. */
export function monthlyTasksWithWeekCompletions(input: {
  tasks: MonthlyTaskForMonth[];
  completionsByTaskMonth: Map<string, MonthlyCompletion[]>;
}): MonthlyTaskForMonth[] {
  return input.tasks.map((task) => {
    const completions = [...input.completionsByTaskMonth.entries()]
      .filter(([key]) => key.startsWith(`${task.id}|`))
      .flatMap(([, list]) => list);
    return {
      ...task,
      completions,
      completion: primaryMonthlyCompletion(completions) ?? task.completion,
    };
  });
}

/** True when the task still needs week/day planning on the month board. */
export function needsMonthPlacement(
  task: Pick<MonthlyTask, "dayOfMonth" | "completionKind" | "isRepeatable" | "key">,
  completion: MonthlyCompletion | null,
  monthStart: string,
): boolean {
  if (isMonthlyTaskRepeatable(task)) return true;
  if (isMonthlyTaskComplete(task, completion)) return false;
  if (
    completion?.scheduledWeekStart != null ||
    completion?.scheduledDayOfMonth != null
  ) {
    return false;
  }
  return !resolveMonthlyTaskSchedule(task, completion, monthStart).isPlanned;
}

/** YYYY-MM-DD for a day in month, clamped to last day if needed. */
export function dateInMonth(monthStart: string, dayOfMonth: number): string {
  const [y, m] = monthStart.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const day = Math.min(Math.max(1, dayOfMonth), lastDay);
  return `${monthStart.slice(0, 7)}-${String(day).padStart(2, "0")}`;
}

export function monthStartFromDate(localDate: string): string {
  return `${localDate.slice(0, 7)}-01`;
}

/** All seven YYYY-MM-DD dates in an ISO week (Mon–Sun). */
export function weekDayDates(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysISO(weekStart, i));
}

export function effectiveDayForMonth(
  task: MonthlyTaskForMonth,
  monthStart: string,
): number | null {
  return resolveMonthlyTaskSchedule(task, task.completion, monthStart)
    .dayOfMonth;
}

export interface MonthlyBillWeekSlot {
  task: MonthlyTaskForMonth;
  monthStart: string;
  scheduledDate: string;
  weekday: number;
}

export interface MonthlyBillForWeekBacklog {
  task: MonthlyTaskForMonth;
  monthStart: string;
}

/**
 * Resolve which monthly tasks appear in an ISO week.
 * - Unplanned plannable tasks sit in the backlog (Att placera).
 * - Planned week/day: visible that week (or backlog if day missing / overdue).
 * - Done tasks appear on their scheduled or completion day.
 * - Savings and "Gör ekonomin" stay on the month you are in. A week that only
 *   spills into the next month does not pull that month in early.
 */
export function resolveMonthlyBillsForWeek(
  tasks: MonthlyTaskForMonth[],
  weekStart: string,
  completionsByTaskMonth: Map<string, MonthlyCompletion[]>,
  categories: TaskCategory[],
  today: string = todayLocalISO(),
): { placed: MonthlyBillWeekSlot[]; backlog: MonthlyBillForWeekBacklog[] } {
  const weekDates = new Set(weekDayDates(weekStart));
  const monthStarts = [...new Set([...weekDates].map(monthStartFromDate))];
  const currentMonth = monthStartFromDate(today);
  const repeatableSourceMonth = monthStarts.includes(currentMonth)
    ? currentMonth
    : monthStarts[0];
  const placed: MonthlyBillWeekSlot[] = [];
  const backlog: MonthlyBillForWeekBacklog[] = [];
  const inBacklog = new Set<string>();
  const unplannedRecurringBacklog = new Set<string>();
  const placedTaskIds = new Set<string>();

  const markPlaced = (slot: MonthlyBillWeekSlot) => {
    placed.push(slot);
    if (!slot.task.singleMonthStart && !isMonthlyTaskRepeatable(slot.task)) {
      placedTaskIds.add(slot.task.id);
    }
  };

  const skipRecurringBacklog = (task: MonthlyTaskForMonth): boolean =>
    !isMonthlyTaskRepeatable(task) &&
    !task.singleMonthStart &&
    placedTaskIds.has(task.id);

  for (const task of tasks) {
    for (const monthStart of monthStarts) {
      if (task.singleMonthStart && task.singleMonthStart !== monthStart) continue;
      if (!isWeekPlannableMonthlyTask(task, categories)) continue;
      if (
        monthStart !== currentMonth &&
        (isMonthlySavings(task, categories) || isMonthlyFinanceTask(task))
      ) {
        continue;
      }

      const all = completionsForTaskMonth(
        completionsByTaskMonth,
        task.id,
        monthStart,
      );

      if (isMonthlyTaskRepeatable(task)) {
        for (const completion of all) {
          if (completion.isUnscheduled) continue;
          const taskWithCompletion: MonthlyTaskForMonth = {
            ...task,
            completion,
            completions: [completion],
          };
          const schedule = resolveMonthlyTaskSchedule(
            task,
            completion,
            monthStart,
            { includeWhenDone: true },
          );
          const showDate =
            schedule.isPlanned && schedule.dayOfMonth != null
              ? dateInMonth(monthStart, schedule.dayOfMonth)
              : completion.doneAt
                ? localISOFromTimestamp(completion.doneAt)
                : null;
          if (showDate && weekDates.has(showDate)) {
            markPlaced({
              task: taskWithCompletion,
              monthStart,
              scheduledDate: showDate,
              weekday: isoWeekdayFromDate(showDate),
            });
          }
        }
        if (monthStart === repeatableSourceMonth) {
          const recurringBacklogKey = `${task.id}|source`;
          if (!unplannedRecurringBacklog.has(recurringBacklogKey)) {
            unplannedRecurringBacklog.add(recurringBacklogKey);
            backlog.push({
              task: { ...task, completion: null, completions: all },
              monthStart,
            });
          }
        }
        continue;
      }

      const completion = primaryMonthlyCompletion(all);
      const taskWithCompletion: MonthlyTaskForMonth = {
        ...task,
        completion,
        completions: all,
      };

      const compKey = `${task.id}|${monthStart}`;

      if (completion?.doneAt) {
        const schedule = resolveMonthlyTaskSchedule(
          task,
          completion,
          monthStart,
          { includeWhenDone: true },
        );
        const showDate =
          schedule.isPlanned && schedule.dayOfMonth != null
            ? dateInMonth(monthStart, schedule.dayOfMonth)
            : localISOFromTimestamp(completion.doneAt);
        if (weekDates.has(showDate)) {
          markPlaced({
            task: taskWithCompletion,
            monthStart,
            scheduledDate: showDate,
            weekday: isoWeekdayFromDate(showDate),
          });
        }
        continue;
      }

      const schedule = resolveMonthlyTaskSchedule(task, completion, monthStart);
      if (!schedule.isPlanned || !schedule.weekStart) {
        // Personal bills stay on the month plan until a due day is chosen,
        // so a week that only spills into next month does not pull them in.
        if (task.paidAlone && task.dayOfMonth == null && completion?.scheduledDayOfMonth == null) {
          continue;
        }
        if (skipRecurringBacklog(task)) continue;
        if (!task.singleMonthStart) {
          const recurringBacklogKey = `${task.id}|${monthStart}`;
          if (!unplannedRecurringBacklog.has(recurringBacklogKey)) {
            unplannedRecurringBacklog.add(recurringBacklogKey);
            const monthCompletion =
              primaryMonthlyCompletion(
                completionsForTaskMonth(
                  completionsByTaskMonth,
                  task.id,
                  monthStart,
                ),
              );
            backlog.push({
              task: { ...task, completion: monthCompletion, completions: all },
              monthStart,
            });
          }
          continue;
        }
        if (!inBacklog.has(compKey)) {
          backlog.push({ task: taskWithCompletion, monthStart });
          inBacklog.add(compKey);
        }
        continue;
      }
      if (weekStart < schedule.weekStart) continue;

      if (schedule.dayOfMonth != null) {
        const scheduledDate = dateInMonth(monthStart, schedule.dayOfMonth);
        if (weekDates.has(scheduledDate)) {
          markPlaced({
            task: taskWithCompletion,
            monthStart,
            scheduledDate,
            weekday: isoWeekdayFromDate(scheduledDate),
          });
          continue;
        }
        if (skipRecurringBacklog(task)) continue;
        if (weekStart >= schedule.weekStart && !inBacklog.has(compKey)) {
          backlog.push({ task: taskWithCompletion, monthStart });
          inBacklog.add(compKey);
        }
        continue;
      }

      if (skipRecurringBacklog(task)) continue;
      if (weekStart >= schedule.weekStart && !inBacklog.has(compKey)) {
        backlog.push({ task: taskWithCompletion, monthStart });
        inBacklog.add(compKey);
      }
    }
  }

  const dedupedBacklog: MonthlyBillForWeekBacklog[] = [];
  const seenRecurringBacklog = new Set<string>();
  for (const entry of backlog) {
    if (entry.task.singleMonthStart) {
      dedupedBacklog.push(entry);
      continue;
    }
    if (isMonthlyTaskRepeatable(entry.task)) {
      const key = `${entry.task.id}|${entry.monthStart}`;
      if (seenRecurringBacklog.has(key)) continue;
      seenRecurringBacklog.add(key);
      dedupedBacklog.push(entry);
      continue;
    }
    const key = `${entry.task.id}|${entry.monthStart}`;
    if (seenRecurringBacklog.has(key)) continue;
    if (placedTaskIds.has(entry.task.id)) continue;
    seenRecurringBacklog.add(key);
    dedupedBacklog.push(entry);
  }

  return { placed, backlog: dedupedBacklog };
}

function isoWeekdayFromDate(localDate: string): number {
  const dt = parseLocalISO(localDate);
  const jsDow = dt.getDay();
  return ((jsDow + 6) % 7) + 1;
}

export { monthPlanEkonomiHref };

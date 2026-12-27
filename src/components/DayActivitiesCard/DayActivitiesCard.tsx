"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDayReschedule } from "@/lib/use-day-reschedule";
import { useRouter } from "next/navigation";
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { Card } from "@/components/Card/Card";
import { DayQuickAdd } from "@/components/DayQuickAdd/DayQuickAdd";
import {
  toDayQuickAddTask,
  type DayQuickAddSources,
} from "@/lib/day-quick-add";
import type { BathingSessionForWeek } from "@/lib/bathing";
import type { CardioSessionForWeek } from "@/lib/cardio";
import { buildDayPlanItems, sortDayPlanItems, type DayPlanItem } from "@/lib/day-plan";
import { MissingFoodNote } from "@/components/MissingFoodNote/MissingFoodNote";
import { dayFoodTotals } from "@/lib/meal-log";
import { isoWeekdayFromLocalISO } from "@/lib/date";
import type { DailyHabit, DailySnacks, MealBoxStockItem, MealEntry, MealKey, MealPlan, MealRestaurant } from "@/lib/habits";
import type { DailyActivityLog, DailyTrackerGoals } from "@/lib/habits.server";
import { INTAKE_LABEL, type IntakeEntry, type IntakeKind } from "@/lib/intake";
import type { GymSessionForWeek } from "@/lib/gym";
import type { SportSessionForWeek } from "@/lib/sport";
import type { MonthlyTaskForMonth, TaskCategory, Weekday, WeeklyTaskForWeek } from "@/lib/tasks";
import type { CodingProject } from "@/lib/coding";
import type { UserGame } from "@/lib/games";
import type { UserSport } from "@/lib/sports";
import type { WeightDayContext } from "@/lib/weight";
import type { DailyMediaContext } from "@/lib/media";
import type { DailyLiveEventsContext } from "@/lib/live-events";
import type { WorkDailyLog } from "@/lib/work";
import type { LeaveKind, TripDayContext } from "@/lib/leave";
import { reorderDayPlanAction } from "@/app/(app)/day-plan-actions";
import { useBackgroundSave } from "@/components/NavProgress/NavProgress";
import { usePlanExtras } from "@/app/(app)/day-view/PlanExtras";
import { DayActivityRow } from "./DayActivityRow";
import { PlanSortableRow } from "./PlanSortableRow";
import styles from "@/components/WeeklyTasksDayCard/WeeklyTasksDayCard.module.scss";

/**
 * Keep local drag order across refresh, but let completed items sink below
 * pending ones (and restore pending order if something is unchecked).
 */
function mergeDayPlanItems(
  serverItems: DayPlanItem[],
  localItems: DayPlanItem[],
): DayPlanItem[] {
  if (localItems.length === 0) return serverItems;
  const serverByKey = new Map(serverItems.map((item) => [item.itemKey, item]));
  const orderedKeys = localItems
    .map((item) => item.itemKey)
    .filter((key) => serverByKey.has(key));
  if (orderedKeys.length === 0) return serverItems;
  const seen = new Set(orderedKeys);
  const hasNewItems = serverItems.some((item) => !seen.has(item.itemKey));
  // Newly added rows (e.g. day +) keep server order so they can land on top.
  if (hasNewItems) return serverItems;
  const merged = orderedKeys
    .map((key) => serverByKey.get(key)!)
    .map((item, index) => ({ ...item, sortOrder: index }));
  return sortDayPlanItems(merged);
}

/** Done rows sit together at the bottom. True once this row is in that group. */
function isInCompletedSection(items: DayPlanItem[], itemKey: string): boolean {
  const index = items.findIndex((item) => item.itemKey === itemKey);
  if (index < 0 || !items[index]?.doneAt) return false;
  return items.slice(index + 1).every((item) => item.doneAt);
}

interface Props {
  weekStart: string;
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
  savedRestaurants?: MealRestaurant[];
  mealBoxStock?: MealBoxStockItem[];
  intake: Record<IntakeKind, IntakeEntry | null>;
  work: WorkDailyLog;
  /** When true, Jobb start/slut are omitted from the day plan. */
  onLeave?: boolean;
  /** Semester, ledig or resa. Used to hide daily habits. */
  leaveKind?: LeaveKind | null;
  activityLog: DailyActivityLog;
  goals: DailyTrackerGoals;
  media?: DailyMediaContext;
  liveEvents?: DailyLiveEventsContext;
  tripDay?: TripDayContext | null;
  savedOrder: Map<string, number>;
  skippedKeys?: ReadonlySet<string>;
  categories: TaskCategory[];
  /** Repeatable week-plan tasks the plus button can drop on this day. */
  addableTasks?: WeeklyTaskForWeek[];
  quickAddSources?: DayQuickAddSources;
  date?: string;
  today?: string;
  hideWhenEmpty?: boolean;
  showWeekLink?: boolean;
  enableQuickAdd?: boolean;
  /** Future day — reorder only, no logging. */
  planningMode?: boolean;
  codingProjects?: CodingProject[];
  games?: UserGame[];
  sports?: UserSport[];
}

export function DayActivitiesCard({
  weekStart,
  tasks,
  monthlyTasks = [],
  monthStart,
  gymSessions,
  cardioSessions,
  sportSessions,
  bathingSessions,
  weight,
  habits,
  meals,
  mealPlans,
  snacks,
  savedRestaurants = [],
  mealBoxStock = [],
  intake,
  work,
  onLeave = false,
  leaveKind = null,
  activityLog,
  goals,
  media,
  liveEvents,
  tripDay = null,
  savedOrder,
  skippedKeys,
  categories,
  addableTasks = [],
  quickAddSources,
  date,
  today,
  hideWhenEmpty = false,
  showWeekLink = true,
  enableQuickAdd: _enableQuickAdd = false,
  planningMode = false,
  codingProjects = [],
  games = [],
  sports = [],
}: Props) {
  const router = useRouter();
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [adding, setAdding] = useState(false);
  const reorderGen = useRef(0);
  const addingBaseline = useRef<string | null>(null);
  const { clearQueuedNavigation } = useBackgroundSave(savingOrder);

  const planDate = date ?? today ?? "";

  const builtItems = useMemo(
    () =>
      buildDayPlanItems({
        date: planDate,
        tasks,
        monthlyTasks,
        monthStart,
        gymSessions,
        cardioSessions,
        sportSessions,
        bathingSessions,
        weight,
        habits,
        meals,
        mealPlans,
        snacks,
        intake,
        work,
        onLeave,
        leaveKind,
        activityLog,
        goals,
        media,
        liveEvents,
        tripDay,
        savedOrder,
        skippedKeys,
      }),
    [
      planDate,
      tasks,
      monthlyTasks,
      monthStart,
      gymSessions,
      cardioSessions,
      sportSessions,
      bathingSessions,
      weight,
      habits,
      meals,
      mealPlans,
      snacks,
      intake,
      work,
      onLeave,
      leaveKind,
      activityLog,
      goals,
      media,
      liveEvents,
      tripDay,
      savedOrder,
      skippedKeys,
    ],
  );

  const [localItems, setLocalItems] = useState(builtItems);

  useEffect(() => {
    setLocalItems((prev) => mergeDayPlanItems(builtItems, prev));
  }, [builtItems]);

  const localItemsRef = useRef(localItems);
  localItemsRef.current = localItems;
  const builtItemsRef = useRef(builtItems);
  builtItemsRef.current = builtItems;
  const builtWhenPinned = useRef<DayPlanItem[] | null>(null);
  const [pinnedDoneWait, setPinnedDoneWait] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingKey) return;
    const item = localItemsRef.current.find((entry) => entry.itemKey === pendingKey);
    if (!item || item.doneAt) return;
    builtWhenPinned.current = builtItemsRef.current;
    setPinnedDoneWait(pendingKey);
  }, [pendingKey]);

  useEffect(() => {
    if (!pinnedDoneWait) return;
    const id = window.setTimeout(() => setPinnedDoneWait(null), 20000);
    return () => window.clearTimeout(id);
  }, [pinnedDoneWait]);

  useEffect(() => {
    if (!pinnedDoneWait) return;
    if (error) {
      setPinnedDoneWait(null);
      return;
    }
    if (isInCompletedSection(builtItems, pinnedDoneWait)) {
      setPinnedDoneWait(null);
      return;
    }
    if (pendingKey != null) return;
    if (builtItems === builtWhenPinned.current) return;
    setPinnedDoneWait(null);
  }, [pinnedDoneWait, builtItems, pendingKey, error]);

  const listBusy = pendingKey != null || pinnedDoneWait != null;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 180, tolerance: 6 },
    }),
  );

  const { isOverdue, canReschedule, rescheduleDays } = useDayReschedule({
    date,
    today,
    weekStart,
    planningMode,
  });

  const countedItems = localItems.filter((i) => !i.skipped);
  const doneCount = countedItems.filter((i) => i.doneAt).length;
  const itemKeys = localItems.map((i) => i.itemKey);

  const addWeekday =
    date != null ? (isoWeekdayFromLocalISO(date) as Weekday) : null;

  const { extras, ready } = usePlanExtras();
  const codingProjectsLive = ready ? extras.codingProjects : codingProjects;
  const gamesLive = ready ? extras.games : games;
  const sportsLive = ready ? extras.sports : sports;
  const restaurantsLive = ready ? extras.savedRestaurants : savedRestaurants;
  const mealBoxLive = ready ? extras.mealBoxStock : mealBoxStock;
  const quickAddSourcesOrEmpty: DayQuickAddSources = ready
    ? extras.quickAddSources
    : (quickAddSources ?? {
        gym: [],
        cardioTemplateId: null,
        sportTemplateId: null,
        baths: [],
        shake: null,
      });

  const beginAdding = () => {
    if (addingBaseline.current == null) {
      addingBaseline.current = builtItems.map((item) => item.itemKey).join("\n");
    }
    setAdding(true);
  };

  const stopAdding = () => {
    addingBaseline.current = null;
    setAdding(false);
  };

  useEffect(() => {
    if (!adding || addingBaseline.current == null) return;
    const now = builtItems.map((item) => item.itemKey).join("\n");
    if (now !== addingBaseline.current) stopAdding();
  }, [adding, builtItems]);

  useEffect(() => {
    if (!adding) return;
    // Keep the loading row until the new item is in the list.
    const timer = window.setTimeout(stopAdding, 90000);
    return () => window.clearTimeout(timer);
  }, [adding]);

  const quickAdd =
    addOpen && addWeekday != null ? (
      <DayQuickAdd
        weekStart={weekStart}
        weekday={addWeekday}
        categories={categories}
        tasks={addableTasks.map(toDayQuickAddTask)}
        sources={quickAddSourcesOrEmpty}
        games={gamesLive}
        sports={sportsLive}
        onCancel={() => setAddOpen(false)}
        onListPending={(waiting) => {
          if (waiting) beginAdding();
          else stopAdding();
        }}
        onAdded={() => {
          setAddOpen(false);
          router.refresh();
        }}
      />
    ) : null;

  const pendingRow = adding ? (
    <li className={styles.pendingRow} role="status" aria-live="polite">
      <span className={[styles.saveSpinner, styles.pendingSpinner].join(" ")} aria-hidden />
      Lägger till…
    </li>
  ) : null;

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id || !planDate) return;

    const oldIndex = localItems.findIndex((i) => i.itemKey === active.id);
    const newIndex = localItems.findIndex((i) => i.itemKey === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const next = arrayMove(localItems, oldIndex, newIndex).map((item, index) => ({
      ...item,
      sortOrder: index,
    }));
    const previous = localItems;
    setLocalItems(next);
    setError(null);
    setSavingOrder(true);

    const gen = ++reorderGen.current;
    void reorderDayPlanAction({
      localDate: planDate,
      orderedKeys: next.map((i) => i.itemKey),
    })
      .then((res) => {
        if (gen !== reorderGen.current) return;
        if (!res.ok) {
          clearQueuedNavigation();
          setError(res.error ?? "Kunde inte spara ordning.");
          setLocalItems(previous);
        }
        setSavingOrder(false);
      })
      .catch(() => {
        if (gen !== reorderGen.current) return;
        clearQueuedNavigation();
        setError("Kunde inte spara ordning.");
        setLocalItems(previous);
        setSavingOrder(false);
      });
  };

  if (localItems.length === 0 && hideWhenEmpty && !addWeekday && !onLeave) {
    return null;
  }

  const showSaveSpinner = savingOrder || listBusy;
  const nutrition = dayFoodTotals(meals, snacks, [
    intake.shake ? { ...intake.shake, label: INTAKE_LABEL.shake } : null,
    intake.fruit ? { ...intake.fruit, label: INTAKE_LABEL.fruit } : null,
  ]);

  const showControls =
    addWeekday != null || showSaveSpinner || localItems.length > 0;

  const addControl = showControls ? (
    <div className={styles.planActions}>
      {addWeekday != null ? (
        <button
          type="button"
          className={styles.headerAdd}
          aria-label="Lägg till på dagen"
          title="Lägg till engångsuppgift eller en veckoaktivitet"
          aria-pressed={addOpen}
          aria-expanded={addOpen}
          onClick={() => setAddOpen((open) => !open)}
        >
          +
        </button>
      ) : null}
      {showSaveSpinner ? (
        <span
          className={styles.saveSpinner}
          role="status"
          aria-live="polite"
          aria-label={savingOrder ? "Sparar ordning" : "Sparar"}
        />
      ) : null}
    </div>
  ) : null;

  const counter = localItems.length > 0 ? (
    <span
      className={[
        styles.counter,
        countedItems.length > 0 && doneCount === countedItems.length
          ? styles.counterDone
          : "",
        doneCount > 0 && doneCount < countedItems.length
          ? styles.counterPartial
          : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span className={styles.counterBig}>{doneCount}</span>
      <span className={styles.counterSlash}>/ {countedItems.length}</span>
    </span>
  ) : null;

  const showHint = !tripDay && onLeave;
  const showWeek = showWeekLink || planningMode;
  const showCardHeader = (!tripDay && showControls) || showHint || showWeek;

  return (
    <>
      {tripDay ? (
        <div className={styles.dayToolbar}>
          {addControl}
          <div className={styles.dayToolbarEnd}>
            {counter}
          </div>
        </div>
      ) : null}
      <Card className={[styles.card, styles.planCard].filter(Boolean).join(" ")}>
      {showCardHeader ? (
        <header className={[styles.header, styles.planHeader].filter(Boolean).join(" ")}>
          {!tripDay && showControls ? (
            <div className={styles.titleRow}>
              {addControl}
              {counter}
            </div>
          ) : null}
          {!tripDay && onLeave ? (
            <p className={styles.planHint}>
              Ledig idag — Jobb visas inte. Dagsuppgifter följer visningen under Inställningar.
            </p>
          ) : null}
          {showWeekLink || planningMode ? (
            <Link
              href={`/week?start=${weekStart}&view=plan`}
              className={styles.weekLink}
            >
              Veckoplan →
            </Link>
          ) : null}
        </header>
      ) : null}

      {nutrition ? (
        <p className={styles.nutritionLine}>
          <span>{nutrition.label}</span>
          {nutrition.missing > 0 ? (
            <span className={styles.nutritionMissing}>
              {" · "}
              <MissingFoodNote
                count={nutrition.missing}
                labels={nutrition.missingLabels}
              />
            </span>
          ) : null}
        </p>
      ) : null}

      {error ? <p className={styles.error}>{error}</p> : null}

      {quickAdd}

      {localItems.length === 0 && !adding && !addOpen && !hideWhenEmpty ? (
        <p className={styles.empty}>Inget planerat idag.</p>
      ) : null}

      {localItems.length === 0 && adding ? (
        <ul className={styles.list}>{pendingRow}</ul>
      ) : null}

      {localItems.length > 0 ? (
        <DndContext
          id="day-activities-dnd"
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={itemKeys} strategy={verticalListSortingStrategy}>
            <ul className={styles.list}>
              {pendingRow}
              {localItems.map((item) => (
                <PlanSortableRow key={item.itemKey} id={item.itemKey}>
                  {(sortable) => (
                    <DayActivityRow
                      item={item}
                      date={planDate}
                      weekStart={weekStart}
                      categories={categories}
                      codingProjects={codingProjectsLive}
                      games={gamesLive}
                      sports={sportsLive}
                      savedRestaurants={restaurantsLive}
                      mealBoxStock={mealBoxLive}
                      canReschedule={canReschedule}
                      isOverdue={isOverdue}
                      rescheduleDays={rescheduleDays}
                      expanded={expandedKey === item.itemKey}
                      busy={pendingKey === item.itemKey}
                      pending={pendingKey === item.itemKey}
                      onToggleExpand={() =>
                        setExpandedKey(
                          expandedKey === item.itemKey ? null : item.itemKey,
                        )
                      }
                      onError={setError}
                      onPendingId={(id) =>
                        setPendingKey(id ? item.itemKey : null)
                      }
                      onRefresh={() => router.refresh()}
                      onDone={() => {
                        setExpandedKey(null);
                        router.refresh();
                      }}
                      planningMode={planningMode}
                      {...sortable}
                    />
                  )}
                </PlanSortableRow>
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      ) : null}
    </Card>
    </>
  );
}

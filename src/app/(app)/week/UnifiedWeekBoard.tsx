"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  completeBathingSessionAction,
  uncompleteBathingSessionAction,
} from "@/app/(app)/bathing-actions";
import {
  completeCardioSessionAction,
  uncompleteCardioSessionAction,
  updateCardioPlanAction,
} from "@/app/(app)/cardio-actions";
import {
  completeSportSessionAction,
  uncompleteSportSessionAction,
  updateSportPlanAction,
} from "@/app/(app)/sport-actions";
import {
  completeGymSessionAction,
  uncompleteGymSessionAction,
} from "@/app/(app)/gym-actions";
import {
  updateWeeklyTaskPlanAction,
  updateWeeklyTaskAction,
  updateMonthlyTaskAction,
  setMonthlyBillAmountAction,
  toggleMonthlyTaskDoneAction,
  toggleWeeklyTaskDoneAction,
  archiveMonthlyTaskAction,
  archiveWeeklyTaskAction,
  setWeeklyTaskOnHoldAction,
  updateMonthlyTaskInstanceAction,
} from "@/app/(app)/tasks-actions";
import { setWeightWeekEnabledAction } from "@/app/(app)/weight-actions";
import {
  enableWeightWeekAction,
  placeWeekPlanItemAction,
  reorderWeekPlanDayAction,
  resetWeekPlanToDefaultsAction,
  unplaceWeekPlanItemAction,
} from "@/app/(app)/week-plan-actions";
import { AddTaskPanel } from "@/components/AddTaskPanel/AddTaskPanel";
import { DayQuickAdd } from "@/components/DayQuickAdd/DayQuickAdd";
import {
  type DayQuickAddSources,
  type DayQuickAddTask,
} from "@/lib/day-quick-add";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { KlarnaPurchaseField } from "@/components/KlarnaPurchaseField/KlarnaPurchaseField";
import { CodingActivityFields } from "@/components/CodingActivityFields/CodingActivityFields";
import { MusicActivityFields } from "@/components/MusicActivityFields/MusicActivityFields";
import { MusicActivityTodos } from "@/components/MusicActivityTodos/MusicActivityTodos";
import { SpendKindFields } from "@/components/SpendKindFields/SpendKindFields";
import { GameFields } from "@/components/GameFields/GameFields";
import { RingFields } from "@/components/RingFields/RingFields";
import { CardioFields } from "@/components/CardioFields/CardioFields";
import { SportFields } from "@/components/SportFields/SportFields";
import {
  CARDIO_KIND_REQUIRED,
  resolveCardioKind,
  type CardioKind,
} from "@/lib/cardio";
import {
  emptyGameSession,
  gameSessionFromPlacement,
  gameSessionReady,
  type GameSessionDraft,
  type UserGame,
} from "@/lib/games";
import { matchSportId, type UserSport } from "@/lib/sports";
import { formatWeightKg } from "@/lib/format";
import {
  bathingRequiresWaterTemp,
  formatWaterTemp,
} from "@/lib/bathing";
import { monthPlanEkonomiHref, parseKrInput, SALARY_TASK_KEY, CARPAY_TASK_KEY, carpayUsesSalaryShare } from "@/lib/monthly-finance";
import { SAVINGS_CATEGORY_NAME } from "@/lib/monthly-bills";
import {
  GYM_WARMUP_ICON,
  GYM_WARMUP_LABEL,
  GYM_WARMUP_OTHER_MAX,
  GYM_WARMUPS,
  gymWarmupOtherError,
  gymWarmupOtherValue,
  gymWarmupSummary,
  type GymWarmup,
} from "@/lib/gym";
import {
  WEEKDAY_LONG,
  WEEKDAY_SHORT,
  WEEKDAYS,
  isCodingWeeklyTaskKey,
  isKlarnaBill,
  isGameWeeklyTaskKey,
  isHomeProjectWeeklyTaskKey,
  isRingWeeklyTaskKey,
  parseCodingActivity,
  parseMusicActivity,
  parseRingPerson,
  parseSpendKind,
  allowedSpendKinds,
  type CodingActivity,
  type MusicActivity,
  type RingPerson,
  type SpendKind,
  type TaskCategory,
  type Weekday,
} from "@/lib/tasks";
import { WEIGHT_TIME_LABEL } from "@/lib/weight";
import { addDaysISO } from "@/lib/date";
import {
  groupWeekPlanBacklogItems,
  type WeekPlanItemGroup,
} from "@/lib/week-plan-groups";
import {
  WEEK_PLAN_BACKLOG_DROP_ID,
  weekPlanBathingSourceDragId,
  weekPlanDayDropId,
  weekPlanDragId,
  weekPlanShakeSourceDragId,
  weekdayFromWeekPlanDropId,
  weekPlanBacklogGoal,
  weekPlanPlacedCountByWeekday,
  weekPlanPlacementToRemove,
  isOptimisticWeekPlanDragId,
  type UnifiedWeekPlan,
  type WeekPlanGoalProgress,
  type WeekPlanItem,
  type WeekPlanTaskItem,
} from "@/lib/week-plan";
import { useSyncNavPending } from "@/components/NavProgress/NavProgress";
import styles from "./weekly-tasks.module.scss";

function goalProgressLabel(progress: WeekPlanGoalProgress): string {
  const ratio = `${progress.planned} av ${progress.goal} planerade`;
  if (progress.missing <= 0) return ratio;
  return progress.missing === 1
    ? `${ratio}, saknas 1`
    : `${ratio}, saknas ${progress.missing}`;
}

function isPlanSource(item: WeekPlanItem): boolean {
  return (
    (item.kind === "bathing" && item.bathingRole === "source") ||
    (item.kind === "sport" && item.sportRole === "source") ||
    (item.kind === "cardio" && item.cardioRole === "source") ||
    (item.kind === "task" && item.taskRole === "source") ||
    (item.kind === "monthly_bill" && item.monthlyRole === "source") ||
    (item.kind === "shake" && item.shakeRole === "source")
  );
}

const EMPTY_QUICK_ADD_SOURCES: DayQuickAddSources = {
  gym: [],
  cardioTemplateId: null,
  sportTemplateId: null,
  baths: [],
  shake: null,
};

interface Props {
  weekStart: string;
  plan: UnifiedWeekPlan;
  weightEnabled: boolean;
  games?: UserGame[];
  sports?: UserSport[];
  quickAddTasks?: DayQuickAddTask[];
  quickAddSources?: DayQuickAddSources;
}

export function UnifiedWeekBoard({
  weekStart,
  plan,
  weightEnabled,
  games = [],
  sports = [],
  quickAddTasks = [],
  quickAddSources = EMPTY_QUICK_ADD_SOURCES,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [localItems, setLocalItems] = useState(plan.items);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [addWeekday, setAddWeekday] = useState<Weekday | null>(null);
  const [addingWeekday, setAddingWeekday] = useState<Weekday | null>(null);
  const [error, setError] = useState<string | null>(null);

  useSyncNavPending(pending || pendingId != null, plan.items);

  useEffect(() => {
    if (draggingId != null || pending || pendingId != null) return;
    setLocalItems(plan.items);
    setAddingWeekday(null);
  }, [plan.items, draggingId, pending, pendingId]);

  useEffect(() => {
    if (pendingId == null || draggingId != null || pending) return;
    setPendingId(null);
  }, [plan.items, pendingId, draggingId, pending]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 180, tolerance: 6 },
    }),
  );

  const catById = new Map(plan.categories.map((c) => [c.id, c]));
  const weeklyBacklog = localItems.filter((i) => {
    if (isTaskOnHold(i)) return false;
    if (i.kind === "monthly_bill" && i.monthlyRole !== "source") return false;
    if (i.weekday != null) return false;
    if (isPlanSource(i)) return true;
    return true;
  });
  const monthlyBacklog = localItems.filter(
    (i) =>
      i.kind === "monthly_bill" &&
      i.monthlyRole !== "source" &&
      i.weekday == null &&
      !i.done,
  );
  const onHoldTasks = localItems.filter(
    (i): i is WeekPlanTaskItem =>
      i.kind === "task" &&
      isTaskOnHold(i) &&
      !i.done,
  );
  const byDay = new Map<Weekday, WeekPlanItem[]>(
    WEEKDAYS.map((d) => [d, [] as WeekPlanItem[]]),
  );
  for (const item of localItems) {
    if (item.weekday != null && !isTaskOnHold(item)) {
      byDay.get(item.weekday)?.push(item);
    }
  }

  const placedCount = localItems.filter(
    (i) => i.weekday != null && !isPlanSource(i),
  ).length;
  const doneCount = localItems.filter((i) => i.done).length;
  const draggingItem = draggingId
    ? localItems.find((i) => i.dragId === draggingId)
    : null;

  const place = (dragId: string, weekday: Weekday) => {
    const item = localItems.find((i) => i.dragId === dragId);
    if (!item) return;

    const isBathingSource =
      item.kind === "bathing" && item.bathingRole === "source";
    const isSportSource = item.kind === "sport" && item.sportRole === "source";
    const isCardioSource = item.kind === "cardio" && item.cardioRole === "source";
    const isTaskSource = item.kind === "task" && item.taskRole === "source";
    const isMonthlySource =
      item.kind === "monthly_bill" && item.monthlyRole === "source";
    const isShakeSource = item.kind === "shake" && item.shakeRole === "source";
    if (
      !isBathingSource &&
      !isSportSource &&
      !isCardioSource &&
      !isTaskSource &&
      !isMonthlySource &&
      !isShakeSource &&
      item.weekday === weekday
    )
      return;

    setError(null);
    if (isBathingSource) {
      setLocalItems((prev) => {
        const source = prev.find((i) => i.dragId === dragId);
        if (
          !source ||
          source.kind !== "bathing" ||
          source.bathingRole !== "source"
        ) {
          return prev.filter((i) => i.dragId !== dragId);
        }
        // "bad" is repeatable: keep the source so it can be dragged again.
        const repeatable = source.session.key === "bad";
        const rest = repeatable
          ? prev
          : prev.filter((i) => i.dragId !== dragId);
        const uid = `${source.templateId}-${Date.now()}`;
        const optimisticPlacement: WeekPlanItem = {
          ...source,
          dragId: `bathing:optimistic-${uid}`,
          bathingRole: "placement",
          placementId: `optimistic-${uid}`,
          weekday,
        };
        return [...rest, optimisticPlacement];
      });
    } else if (isSportSource) {
      setLocalItems((prev) => {
        const source = prev.find((i) => i.dragId === dragId);
        if (
          !source ||
          source.kind !== "sport" ||
          source.sportRole !== "source"
        ) {
          return prev.filter((i) => i.dragId !== dragId);
        }
        const uid = `${source.templateId}-${Date.now()}`;
        const dayItems = prev.filter(
          (i) => i.weekday === weekday && !isPlanSource(i),
        );
        const nextOrder =
          dayItems.length > 0
            ? Math.max(...dayItems.map((t) => t.sortOrder)) + 1
            : 0;
        const optimisticPlacement: WeekPlanItem = {
          ...source,
          dragId: `sport:optimistic-${uid}`,
          sportRole: "placement",
          placementId: `optimistic-${uid}`,
          weekday,
          sortOrder: nextOrder,
          done: false,
        };
        return [...prev, optimisticPlacement];
      });
    } else if (isCardioSource) {
      setLocalItems((prev) => {
        const source = prev.find((i) => i.dragId === dragId);
        if (
          !source ||
          source.kind !== "cardio" ||
          source.cardioRole !== "source"
        ) {
          return prev.filter((i) => i.dragId !== dragId);
        }
        const uid = `${source.templateId}-${Date.now()}`;
        const dayItems = prev.filter(
          (i) => i.weekday === weekday && !isPlanSource(i),
        );
        const nextOrder =
          dayItems.length > 0
            ? Math.max(...dayItems.map((t) => t.sortOrder)) + 1
            : 0;
        const optimisticPlacement: WeekPlanItem = {
          ...source,
          dragId: `cardio:optimistic-${uid}`,
          cardioRole: "placement",
          placementId: `optimistic-${uid}`,
          weekday,
          sortOrder: nextOrder,
          done: false,
        };
        return [...prev, optimisticPlacement];
      });
    } else if (isTaskSource) {
      setLocalItems((prev) => {
        const source = prev.find((i) => i.dragId === dragId);
        if (
          !source ||
          source.kind !== "task" ||
          source.taskRole !== "source"
        ) {
          return prev.filter((i) => i.dragId !== dragId);
        }
        const uid = `${source.taskId}-${Date.now()}`;
        const dayItems = prev.filter(
          (i) => i.weekday === weekday && !isPlanSource(i),
        );
        const nextOrder =
          dayItems.length > 0
            ? Math.max(...dayItems.map((t) => t.sortOrder)) + 1
            : 0;
        const optimisticPlacement: WeekPlanItem = {
          ...source,
          dragId: `task-placement:optimistic-${uid}`,
          taskRole: "placement",
          placementId: `optimistic-${uid}`,
          placement: null,
          weekday,
          sortOrder: nextOrder,
          done: false,
        };
        return [...prev, optimisticPlacement];
      });
    } else if (isMonthlySource) {
      setLocalItems((prev) => {
        const source = prev.find((i) => i.dragId === dragId);
        if (
          !source ||
          source.kind !== "monthly_bill" ||
          source.monthlyRole !== "source"
        ) {
          return prev;
        }
        const uid = `${source.taskId}-${Date.now()}`;
        const dayItems = prev.filter(
          (i) => i.weekday === weekday && !isPlanSource(i),
        );
        const nextOrder =
          dayItems.length > 0
            ? Math.max(...dayItems.map((t) => t.sortOrder)) + 1
            : 0;
        const localDate = addDaysISO(weekStart, weekday - 1);
        const optimisticPlacement: WeekPlanItem = {
          ...source,
          dragId: `monthly_bill-instance:optimistic-${uid}`,
          monthlyRole: "placement",
          weekday,
          sortOrder: nextOrder,
          done: false,
          scheduledDayOfMonth: Number(localDate.slice(8, 10)),
          completion: null,
          label: source.label,
          subtitle: "Vilken slags fest?",
        };
        return [...prev, optimisticPlacement];
      });
    } else if (isShakeSource) {
      setLocalItems((prev) => {
        const source = prev.find((i) => i.dragId === dragId);
        if (!source || source.kind !== "shake" || source.shakeRole !== "source") {
          return prev;
        }
        const withoutOld = prev.filter(
          (i) => !(i.kind === "shake" && i.shakeRole === "placement"),
        );
        const dayItems = withoutOld.filter(
          (i) => i.weekday === weekday && !isPlanSource(i),
        );
        const nextOrder =
          dayItems.length > 0
            ? Math.max(...dayItems.map((t) => t.sortOrder)) + 1
            : 0;
        const optimisticPlacement: WeekPlanItem = {
          ...source,
          dragId: weekPlanDragId("shake", source.habitId),
          shakeRole: "placement",
          weekday,
          sortOrder: nextOrder,
          done: false,
          subtitle: "Gör shakes — förrådet räknas från den här dagen",
        };
        return [...withoutOld, optimisticPlacement];
      });
    } else {
      setLocalItems((prev) => {
        const moving = prev.find((i) => i.dragId === dragId);
        if (!moving) return prev;
        const dayItems = prev.filter(
          (i) => i.weekday === weekday && !isPlanSource(i),
        );
        const nextOrder =
          moving.weekday === weekday
            ? moving.sortOrder
            : dayItems.length > 0
              ? Math.max(...dayItems.map((t) => t.sortOrder)) + 1
              : 0;
        return prev.map((i) => {
          if (i.dragId !== dragId) return i;
          const next = { ...i, weekday, sortOrder: nextOrder };
          if (i.kind === "task") {
            return {
              ...next,
              placement: i.placement
                ? {
                    ...i.placement,
                    weekday,
                    daySortOrder: nextOrder,
                    onHold: false,
                  }
                : i.placement,
            };
          }
          if (i.kind === "monthly_bill") {
            const localDate = addDaysISO(weekStart, weekday - 1);
            return {
              ...next,
              scheduledDayOfMonth: Number(localDate.slice(8, 10)),
            };
          }
          return next;
        });
      });
    }
    setPendingId(dragId);
    startTransition(async () => {
      const res = await placeWeekPlanItemAction({
        dragId,
        weekStart,
        weekday,
      });
      if (!res.ok) {
        setError(res.error ?? "Kunde inte placera.");
        setLocalItems(plan.items);
        setPendingId(null);
        return;
      }
      router.refresh();
    });
  };

  const unplace = (dragId: string) => {
    const item = localItems.find((i) => i.dragId === dragId);
    if (!item || item.weekday == null) return;
    if (isPlanSource(item)) return;
    const fromWeekday = item.weekday;

    setError(null);
    setLocalItems((prev) => {
      if (item.kind === "bathing" && item.bathingRole === "placement") {
        const without = prev.filter((i) => i.dragId !== dragId);
        const sourceId = weekPlanBathingSourceDragId(item.templateId);
        if (without.some((i) => i.dragId === sourceId)) return without;
        const sourceItem: WeekPlanItem = {
          dragId: weekPlanBathingSourceDragId(item.templateId),
          kind: "bathing",
          bathingRole: "source",
          templateId: item.templateId,
          placementId: null,
          label: item.label,
          subtitle: item.subtitle,
          icon: item.icon,
          accent: item.accent,
          defaultWeekday: item.defaultWeekday,
          weekday: null,
          done: false,
          sortOrder: item.sortOrder,
          session: {
            ...item.session,
            placement: {
              id: "",
              templateId: item.templateId,
              weekStart,
              weekday: null,
              daySortOrder: 0,
              waterTempC: null,
              doneAt: null,
              note: null,
            },
          },
        };
        return [...without, sourceItem];
      }
      if (item.kind === "sport" && item.sportRole === "placement") {
        // Repeatable sport instance: remove placement; source stays in backlog.
        return prev.filter((i) => i.dragId !== dragId);
      }
      if (item.kind === "cardio" && item.cardioRole === "placement") {
        return prev.filter((i) => i.dragId !== dragId);
      }
      if (
        item.kind === "task" &&
        item.taskRole === "placement" &&
        dragId.startsWith("task-placement:")
      ) {
        // Repeatable task instance: remove placement; source stays in backlog.
        return prev.filter((i) => i.dragId !== dragId);
      }
      if (
        item.kind === "monthly_bill" &&
        item.isRepeatable &&
        item.monthlyRole === "placement"
      ) {
        return prev.filter((i) => i.dragId !== dragId);
      }
      if (item.kind === "shake" && item.shakeRole === "placement") {
        return prev.filter((i) => i.dragId !== dragId);
      }
      return prev.map((i) =>
        i.dragId === dragId ? { ...i, weekday: null } : i,
      );
    });
    setPendingId(dragId);
    startTransition(async () => {
      const res = await unplaceWeekPlanItemAction({
        dragId,
        weekStart,
        weekday: fromWeekday,
      });
      if (!res.ok) {
        setError(res.error ?? "Kunde inte flytta tillbaka.");
        setLocalItems(plan.items);
        setPendingId(null);
        return;
      }
      router.refresh();
    });
  };

  const removePlaced = (sourceDragId: string, weekday: Weekday) => {
    const source = localItems.find((i) => i.dragId === sourceDragId);
    if (!source) return;
    const target = weekPlanPlacementToRemove(source, localItems, weekday);
    if (!target) return;
    if (isOptimisticWeekPlanDragId(target.dragId)) {
      setLocalItems((prev) => prev.filter((i) => i.dragId !== target.dragId));
      return;
    }
    unplace(target.dragId);
  };

  const handleDragStart = (event: DragStartEvent) => {
    setDraggingId(String(event.active.id));
    setExpandedId(null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) {
      setDraggingId(null);
      return;
    }

    const dragId = String(active.id);
    const overId = String(over.id);

    const activeItem = localItems.find((i) => i.dragId === dragId);
    const overItem = localItems.find((i) => i.dragId === overId);
    const canReorder = (item: WeekPlanItem | undefined) =>
      item != null && item.weekday != null && !isPlanSource(item);

    if (
      canReorder(activeItem) &&
      canReorder(overItem) &&
      activeItem!.weekday === overItem!.weekday
    ) {
      const weekday = activeItem!.weekday!;
      const dayItems = sortDayItems(
        localItems.filter(
          (i) => i.weekday === weekday && !isPlanSource(i),
        ),
      );
      const oldIndex = dayItems.findIndex((t) => t.dragId === dragId);
      const newIndex = dayItems.findIndex((t) => t.dragId === overId);
      if (oldIndex >= 0 && newIndex >= 0 && oldIndex !== newIndex) {
        const reordered = arrayMove(dayItems, oldIndex, newIndex);
        const orderById = new Map(
          reordered.map((t, i) => [t.dragId, i] as const),
        );
        setLocalItems((prev) =>
          prev.map((i) => {
            const order = orderById.get(i.dragId);
            if (order == null) return i;
            const next = { ...i, sortOrder: order };
            if (i.kind === "task" && i.placement) {
              return {
                ...next,
                placement: { ...i.placement, daySortOrder: order },
              };
            }
            return next;
          }),
        );
        setPendingId(dragId);
        startTransition(async () => {
          const res = await reorderWeekPlanDayAction({
            weekStart,
            weekday,
            dragIds: reordered.map((t) => t.dragId),
          });
          if (!res.ok) {
            setError(res.error ?? "Kunde inte spara ordning.");
            setLocalItems(plan.items);
            setPendingId(null);
            return;
          }
          router.refresh();
        });
        setDraggingId(null);
        return;
      }
    }

    if (overId === WEEK_PLAN_BACKLOG_DROP_ID) {
      const item = localItems.find((i) => i.dragId === dragId);
      if (item && isPlanSource(item)) {
        setDraggingId(null);
        return;
      }
      setDraggingId(null);
      unplace(dragId);
      return;
    }

    const weekday =
      weekdayFromWeekPlanDropId(overId) ?? overItem?.weekday ?? null;
    if (weekday) {
      setDraggingId(null);
      place(dragId, weekday);
      return;
    }

    setDraggingId(null);
  };

  const resetWeek = () => {
    setError(null);
    startTransition(async () => {
      const res = await resetWeekPlanToDefaultsAction(weekStart);
      if (!res.ok) setError(res.error ?? "Kunde inte återställa.");
      router.refresh();
    });
  };

  const enableWeight = () => {
    setError(null);
    startTransition(async () => {
      const res = await enableWeightWeekAction(weekStart);
      if (!res.ok) setError(res.error ?? "Kunde inte slå på vikt.");
      router.refresh();
    });
  };

  const renderSortableDayItems = (items: WeekPlanItem[]) => (
    <SortableContext
      items={items.map((t) => t.dragId)}
      strategy={verticalListSortingStrategy}
    >
      <ul className={styles.taskList}>
        {items.map((item) => renderItemRow(item, true, true))}
      </ul>
    </SortableContext>
  );

  const renderItemRow = (
    item: WeekPlanItem,
    showCheck: boolean,
    sortable = false,
  ) => (
    sortable ? (
      <SortableItemRow
        key={item.dragId}
        item={item}
        categories={plan.categories}
        weekStart={weekStart}
        expanded={expandedId === item.dragId}
        busy={pendingId === item.dragId}
        dragging={draggingId === item.dragId}
        pending={pending}
        showCheck={showCheck}
        showCategory={false}
        onToggleExpand={() =>
          setExpandedId(expandedId === item.dragId ? null : item.dragId)
        }
        onPlace={place}
        onUnplace={unplace}
        onRemovePlaced={(weekday) => removePlaced(item.dragId, weekday)}
        placedCounts={weekPlanPlacedCountByWeekday(item, localItems)}
        onError={setError}
        onPendingId={setPendingId}
        onDone={() => {
          setExpandedId(null);
          router.refresh();
        }}
        games={games}
        sports={sports}
        goalProgress={null}
      />
    ) : (
      <DraggableItemRow
        key={item.dragId}
        item={item}
        categories={plan.categories}
        category={
          (item.kind === "task" || item.kind === "monthly_bill") && item.categoryId
            ? catById.get(item.categoryId)
            : undefined
        }
        weekStart={weekStart}
        expanded={expandedId === item.dragId}
        busy={pendingId === item.dragId}
        dragging={draggingId === item.dragId}
        pending={pending}
        showCheck={showCheck}
        showCategory
        onToggleExpand={() =>
          setExpandedId(expandedId === item.dragId ? null : item.dragId)
        }
        onPlace={place}
        onUnplace={unplace}
        onRemovePlaced={(weekday) => removePlaced(item.dragId, weekday)}
        placedCounts={weekPlanPlacedCountByWeekday(item, localItems)}
        onError={setError}
        onPendingId={setPendingId}
        onDone={() => {
          setExpandedId(null);
          router.refresh();
        }}
        games={games}
        sports={sports}
        goalProgress={weekPlanBacklogGoal(item, localItems)}
      />
    )
  );

  const renderGroupedLists = (
    groups: WeekPlanItemGroup[],
    showCheck: boolean,
  ) =>
    groups.map((group) => (
      <div key={group.id} className={styles.itemGroup}>
        <p className={styles.groupLabel}>{group.label}</p>
        <ul className={styles.taskList}>
          {group.items.map((item) => renderItemRow(item, showCheck))}
        </ul>
      </div>
    ));

  return (
    <DndContext
      id="week-plan-dnd"
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className={styles.addSection}>
        <AddTaskPanel
          categories={plan.categories}
          defaultScope="weekly"
          weeklyOnly
          embedded
          weekStart={weekStart}
          allowOneOff
          externalTrigger
        />
      </div>

      {!weightEnabled ? (
        <div className={styles.weightEnableRow}>
          <span className={styles.weightEnableText}>
            Vikt är avstängd den här veckan.
          </span>
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={enableWeight}
            disabled={pending}
          >
            Slå på vikt
          </Button>
        </div>
      ) : null}

      <div className={styles.layout}>
        <aside className={styles.backlogPanel}>
          <BacklogDropZone
            count={weeklyBacklog.length + monthlyBacklog.length}
          >
            <section className={styles.backlogSubsection}>
              <header className={styles.backlogSubheader}>
                <h4 className={styles.backlogSubtitle}>Veckoaktiviteter</h4>
                <span className={styles.backlogSubcount}>
                  {weeklyBacklog.length}
                </span>
              </header>
              {weeklyBacklog.length === 0 ? (
                <p className={styles.dayEmpty}>Alla veckoaktiviteter placerade.</p>
              ) : (
                <div className={styles.dayGroups}>
                  {renderGroupedLists(
                    groupWeekPlanBacklogItems(weeklyBacklog, plan.categories),
                    false,
                  )}
                </div>
              )}
            </section>

            {monthlyBacklog.length > 0 ? (
              <section className={styles.backlogSubsection}>
                <header className={styles.backlogSubheader}>
                  <h4 className={styles.backlogSubtitle}>Månadsuppgifter att placera</h4>
                  <span className={styles.backlogSubcount}>
                    {monthlyBacklog.length}
                  </span>
                </header>
                <p className={styles.dragHint}>Välj dag eller dra →</p>
                <div className={styles.dayGroups}>
                  {renderGroupedLists(
                    groupWeekPlanBacklogItems(monthlyBacklog, plan.categories),
                    false,
                  )}
                </div>
              </section>
            ) : null}
          </BacklogDropZone>
        </aside>

        <div className={styles.weekPanel}>
          {error ? <p className={styles.error}>{error}</p> : null}

          {WEEKDAYS.map((d) => {
            const dayItems = sortDayItems(
              (byDay.get(d) ?? []).filter((i) => !isPlanSource(i)),
            );
            const dayDone = dayItems.filter((i) => i.done).length;
            return (
              <DayDropZone key={d} weekday={d}>
                <header className={styles.dayHeader}>
                  <div>
                    <h3 className={styles.dayTitle}>{WEEKDAY_LONG[d]}</h3>
                    <p className={styles.daySub}>{WEEKDAY_SHORT[d]}</p>
                  </div>
                  <div className={styles.dayHeaderEnd}>
                    <button
                      type="button"
                      className={styles.dayAdd}
                      aria-label={`Lägg till på ${WEEKDAY_LONG[d]}`}
                      title="Lägg till engångsuppgift eller en veckoaktivitet"
                      aria-pressed={addWeekday === d}
                      aria-expanded={addWeekday === d}
                      onClick={() =>
                        setAddWeekday((current) => (current === d ? null : d))
                      }
                    >
                      +
                    </button>
                    <span className={styles.dayCount}>
                      {dayItems.length > 0
                        ? `${dayDone}/${dayItems.length}`
                        : "—"}
                    </span>
                  </div>
                </header>

                {addingWeekday === d ? (
                  <p className={styles.dayPending} role="status">
                    Lägger till…
                  </p>
                ) : null}

                {dayItems.length === 0 ? (
                  <p className={styles.dayEmpty}>Släpp en aktivitet här.</p>
                ) : (
                  <div className={styles.dayGroups}>
                    {renderSortableDayItems(dayItems)}
                  </div>
                )}
              </DayDropZone>
            );
          })}
        </div>
      </div>

      {onHoldTasks.length > 0 ? (
        <section className={styles.onHoldSection}>
          <header className={styles.onHoldHeader}>
            <div>
              <h3 className={styles.onHoldTitle}>På paus</h3>
              <p className={styles.onHoldSub}>
                Pausade engångsuppgifter, även i veckor framåt
              </p>
            </div>
            <span className={styles.dayCount}>{onHoldTasks.length}</span>
          </header>
          <ul className={styles.onHoldList}>
            {onHoldTasks.map((item) => (
              <OnHoldTaskRow
                key={item.dragId}
                item={item}
                category={
                  item.categoryId ? catById.get(item.categoryId) : undefined
                }
                weekStart={weekStart}
                busy={pendingId === item.dragId}
                pending={pending}
                onPlace={place}
                onError={setError}
                onPendingId={setPendingId}
                onDone={() => router.refresh()}
              />
            ))}
          </ul>
        </section>
      ) : null}

      <div className={styles.summaryRow}>
        <span className={styles.summaryStat}>
          <span className={styles.summaryBig}>{doneCount}</span>
          <span className={styles.summarySlash}>
            / {placedCount} placerade klara
          </span>
        </span>
        <button
          type="button"
          className={styles.resetBtn}
          onClick={resetWeek}
          disabled={pending}
        >
          ↺ Standarddagar
        </button>
      </div>

      {addWeekday != null ? (
        <DayQuickAdd
          weekStart={weekStart}
          weekday={addWeekday}
          categories={plan.categories}
          tasks={quickAddTasks}
          sources={quickAddSources}
          games={games}
          sports={sports}
          onCancel={() => setAddWeekday(null)}
          onListPending={(waiting) => {
            setAddingWeekday(waiting ? addWeekday : null);
          }}
          onAdded={() => {
            setAddWeekday(null);
            router.refresh();
          }}
        />
      ) : null}

      <DragOverlay dropAnimation={null}>
        {draggingItem ? (
          <ItemCardPreview
            item={draggingItem}
            category={
              draggingItem.weekday == null &&
              (draggingItem.kind === "task" ||
                draggingItem.kind === "monthly_bill") &&
              draggingItem.categoryId
                ? catById.get(draggingItem.categoryId)
                : undefined
            }
            showCategory={draggingItem.weekday == null}
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function BacklogDropZone({
  count,
  children,
}: {
  count: number;
  children: React.ReactNode;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: WEEK_PLAN_BACKLOG_DROP_ID });

  return (
    <section
      ref={setNodeRef}
      className={[
        styles.backlogSection,
        isOver ? styles.dropZoneOver : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <header className={styles.dayHeader}>
        <div>
          <h3 className={styles.dayTitle}>Att placera</h3>
          <p className={styles.daySub}>vecko- & månadsaktiviteter</p>
        </div>
        <span className={styles.dayCount}>{count}</span>
      </header>
      {children}
    </section>
  );
}

interface OnHoldTaskRowProps {
  item: WeekPlanTaskItem;
  category?: TaskCategory;
  weekStart: string;
  busy: boolean;
  pending: boolean;
  onPlace: (dragId: string, weekday: Weekday) => void;
  onError: (msg: string | null) => void;
  onPendingId: (id: string | null) => void;
  onDone: () => void;
}

function OnHoldTaskRow({
  item,
  category,
  weekStart,
  busy,
  pending,
  onPlace,
  onError,
  onPendingId,
  onDone,
}: OnHoldTaskRowProps) {
  const [, startTransition] = useTransition();

  const resumeFromHold = () => {
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await setWeeklyTaskOnHoldAction({
        taskId: item.taskId,
        weekStart,
        onHold: false,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte återaktivera.");
      onPendingId(null);
      onDone();
    });
  };

  const placeFromHold = (value: string) => {
    if (!value) return;
    if (value === "resume") {
      resumeFromHold();
      return;
    }
    const weekday = Number(value) as Weekday;
    if (weekday < 1 || weekday > 7) return;
    onPlace(item.dragId, weekday);
  };

  const removeFromHold = () => {
    if (
      !window.confirm(
        `Ta bort “${item.label}”? Den försvinner från den här veckan.`,
      )
    ) {
      return;
    }
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await archiveWeeklyTaskAction(item.taskId);
      if (!res.ok) onError(res.error ?? "Kunde inte ta bort.");
      onPendingId(null);
      onDone();
    });
  };

  return (
    <li
      className={[
        styles.onHoldRow,
        busy ? styles.taskBusy : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span
        className={styles.taskIcon}
        aria-hidden
        style={{ borderColor: item.accent }}
      >
        {item.icon}
      </span>
      <span className={styles.onHoldMeta}>
        <span className={styles.taskTitle}>
          {item.label}
          {item.singleWeekStart != null ? (
            <span className={styles.oneOffBadge}>Engång</span>
          ) : null}
        </span>
        {category ? (
          <span className={styles.taskCategory} style={{ color: category.accent }}>
            {category.icon} {category.name}
          </span>
        ) : null}
      </span>
      <select
        className={styles.onHoldSelect}
        value=""
        disabled={pending}
        onChange={(e) => placeFromHold(e.target.value)}
        aria-label={`Placera ${item.label} på en dag`}
      >
        <option value="" disabled>
          Placera på dag…
        </option>
        {WEEKDAYS.map((d) => (
          <option key={d} value={String(d)}>
            {WEEKDAY_LONG[d]}
          </option>
        ))}
        <option value="resume">Tillbaka till att placera</option>
      </select>
      <button
        type="button"
        className={styles.onHoldRemove}
        onClick={removeFromHold}
        disabled={pending}
        aria-label={`Ta bort ${item.label}`}
        title="Ta bort"
      >
        ×
      </button>
    </li>
  );
}

function DayDropZone({
  weekday,
  children,
}: {
  weekday: Weekday;
  children: React.ReactNode;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: weekPlanDayDropId(weekday) });

  return (
    <section
      ref={setNodeRef}
      className={[
        styles.daySection,
        isOver ? styles.dropZoneOver : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </section>
  );
}

interface DraggableItemRowProps {
  item: WeekPlanItem;
  categories: TaskCategory[];
  category?: TaskCategory;
  weekStart: string;
  expanded: boolean;
  busy: boolean;
  dragging: boolean;
  pending: boolean;
  showCheck: boolean;
  showCategory?: boolean;
  onToggleExpand: () => void;
  onPlace: (dragId: string, weekday: Weekday) => void;
  onUnplace: (dragId: string) => void;
  onRemovePlaced?: (weekday: Weekday) => void;
  placedCounts?: Record<Weekday, number>;
  onError: (msg: string | null) => void;
  onPendingId: (id: string | null) => void;
  onDone: () => void;
  games?: UserGame[];
  sports?: UserSport[];
  goalProgress?: WeekPlanGoalProgress | null;
}

function isFestPlacementItem(item: WeekPlanItem): boolean {
  return (
    item.kind === "monthly_bill" &&
    item.isRepeatable &&
    item.monthlyRole === "placement"
  );
}

function hasDayActions(item: WeekPlanItem): boolean {
  return (
    canManageTask(item) ||
    (item.kind === "task" && item.completionKind === "music") ||
    isFestPlacementItem(item)
  );
}

function SortableItemRow(props: DraggableItemRowProps) {
  const { item, pending } = props;
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: item.dragId,
    disabled: pending,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={[
        styles.task,
        item.done ? styles.taskDone : "",
        props.busy ? styles.taskBusy : "",
        isDragging || props.dragging ? styles.taskDragging : "",
        props.expanded ? styles.taskExpanded : "",
        hasDayActions(item) ? styles.taskWithActions : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <ItemRowContent
        item={item}
        categories={props.categories}
        category={props.category}
        weekStart={props.weekStart}
        expanded={props.expanded}
        pending={props.pending}
        busy={props.busy}
        showCheck={props.showCheck}
        showCategory={props.showCategory}
        dragHandleProps={{ ...attributes, ...listeners }}
        onToggleExpand={props.onToggleExpand}
        onPlace={props.onPlace}
        onUnplace={props.onUnplace}
        onRemovePlaced={props.onRemovePlaced}
        placedCounts={props.placedCounts}
        onError={props.onError}
        onPendingId={props.onPendingId}
        onDone={props.onDone}
        games={props.games}
        sports={props.sports}
        goalProgress={props.goalProgress}
      />
    </li>
  );
}

function DraggableItemRow({
  item,
  categories,
  category,
  weekStart,
  expanded,
  busy,
  dragging,
  pending,
  showCheck,
  showCategory = true,
  onToggleExpand,
  onPlace,
  onUnplace,
  onRemovePlaced,
  placedCounts,
  onError,
  onPendingId,
  onDone,
  games = [],
  sports = [],
  goalProgress = null,
}: DraggableItemRowProps) {
  const { attributes, listeners, setNodeRef, transform } = useDraggable({
    id: item.dragId,
    disabled: pending,
  });

  const style = transform
    ? { transform: CSS.Translate.toString(transform) }
    : undefined;

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={[
        styles.task,
        item.done ? styles.taskDone : "",
        busy ? styles.taskBusy : "",
        dragging ? styles.taskDragging : "",
        expanded ? styles.taskExpanded : "",
        hasDayActions(item) ? styles.taskWithActions : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <ItemRowContent
        item={item}
        categories={categories}
        category={category}
        weekStart={weekStart}
        expanded={expanded}
        pending={pending}
        busy={busy}
        showCheck={showCheck}
        showCategory={showCategory}
        dragHandleProps={{ ...attributes, ...listeners }}
        onToggleExpand={onToggleExpand}
        onPlace={onPlace}
        onUnplace={onUnplace}
        onRemovePlaced={onRemovePlaced}
        placedCounts={placedCounts}
        onError={onError}
        onPendingId={onPendingId}
        onDone={onDone}
        games={games}
        sports={sports}
        goalProgress={goalProgress}
      />
    </li>
  );
}

function ItemCardPreview({
  item,
  category,
  showCategory = true,
}: {
  item: WeekPlanItem;
  category?: TaskCategory;
  showCategory?: boolean;
}) {
  return (
    <div
      className={[
        styles.task,
        styles.taskPreview,
        item.done ? styles.taskDone : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <ItemRowContent
        item={item}
        categories={[]}
        category={category}
        weekStart=""
        expanded={false}
        pending={false}
        busy={false}
        showCheck={false}
        showCategory={showCategory}
        preview
        onToggleExpand={() => {}}
        onPlace={() => {}}
        onUnplace={() => {}}
        onError={() => {}}
        onPendingId={() => {}}
        onDone={() => {}}
      />
    </div>
  );
}

interface ItemRowContentProps {
  item: WeekPlanItem;
  categories: TaskCategory[];
  category?: TaskCategory;
  weekStart: string;
  expanded: boolean;
  pending: boolean;
  busy: boolean;
  showCheck: boolean;
  showCategory?: boolean;
  preview?: boolean;
  dragHandleProps?: React.HTMLAttributes<HTMLButtonElement>;
  onToggleExpand: () => void;
  onPlace: (dragId: string, weekday: Weekday) => void;
  onUnplace: (dragId: string) => void;
  onRemovePlaced?: (weekday: Weekday) => void;
  placedCounts?: Record<Weekday, number>;
  onError: (msg: string | null) => void;
  onPendingId: (id: string | null) => void;
  onDone: () => void;
  games?: UserGame[];
  sports?: UserSport[];
  goalProgress?: WeekPlanGoalProgress | null;
}

function isTaskOnHold(item: WeekPlanItem): boolean {
  return item.kind === "task" && item.placement?.onHold === true;
}

function isOneOffTask(item: WeekPlanItem): boolean {
  return (
    (item.kind === "task" && item.singleWeekStart != null) ||
    (item.kind === "monthly_bill" && item.singleMonthStart != null)
  );
}

/** User-created or one-off tasks that can be edited or removed from the plan. */
function canManageTask(item: WeekPlanItem): boolean {
  if (item.kind === "monthly_bill") return item.singleMonthStart != null;
  if (item.kind === "task") {
    return item.singleWeekStart != null || item.taskKey == null;
  }
  return false;
}

function ItemRowContent({
  item,
  categories,
  category,
  weekStart,
  expanded,
  pending,
  busy,
  showCheck,
  showCategory = true,
  preview = false,
  dragHandleProps,
  onToggleExpand,
  onPlace,
  onUnplace,
  onRemovePlaced,
  placedCounts,
  onError,
  onPendingId,
  onDone,
  games = [],
  sports = [],
  goalProgress = null,
}: ItemRowContentProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [warmup, setWarmup] = useState<GymWarmup | null>(
    item.kind === "gym" ? item.warmup : null,
  );
  const [warmupOther, setWarmupOther] = useState(
    item.kind === "gym" ? (item.session.placement.warmupOther ?? "") : "",
  );
  const [gymNote, setGymNote] = useState(
    item.kind === "gym" ? (item.session.placement.note ?? "") : "",
  );
  const [cardioNote, setCardioNote] = useState(
    item.kind === "cardio" ? (item.session.placement.note ?? "") : "",
  );
  const [cardioPlanKind, setCardioPlanKind] = useState<CardioKind | null>(
    item.kind === "cardio" ? item.session.placement.planKind : null,
  );
  const [cardioActualKind, setCardioActualKind] = useState<CardioKind | null>(
    item.kind === "cardio" ? resolveCardioKind(item.session.placement) : null,
  );
  const [sportPlan, setSportPlan] = useState(
    item.kind === "sport" ? (item.session.placement.planSport ?? "") : "",
  );
  const [sportPlanId, setSportPlanId] = useState(
    item.kind === "sport"
      ? (matchSportId(sports, item.session.placement) ?? "")
      : "",
  );
  const [sportActual, setSportActual] = useState(
    item.kind === "sport"
      ? (item.session.placement.actualSport ?? item.session.placement.planSport ?? "")
      : "",
  );
  const [sportActualId, setSportActualId] = useState(
    item.kind === "sport"
      ? (matchSportId(sports, {
          sportId: item.session.placement.sportId,
          planSport: item.session.placement.actualSport ?? item.session.placement.planSport,
        }) ?? "")
      : "",
  );
  const [sportNote, setSportNote] = useState(
    item.kind === "sport" ? (item.session.placement.note ?? "") : "",
  );
  const [sportCompanions, setSportCompanions] = useState(
    item.kind === "sport" ? (item.session.placement.companions ?? "") : "",
  );
  const [bathingWaterTemp, setBathingWaterTemp] = useState(
    item.kind === "bathing" && item.session.placement.waterTempC != null
      ? String(item.session.placement.waterTempC)
      : "",
  );
  const [bathingNote, setBathingNote] = useState(
    item.kind === "bathing" ? (item.session.placement.note ?? "") : "",
  );
  const [taskPlanNote, setTaskPlanNote] = useState(
    item.kind === "task" ? (item.placement?.planNote ?? "") : "",
  );
  const [musicActivity, setMusicActivity] = useState<MusicActivity | null>(
    item.kind === "task"
      ? parseMusicActivity(item.placement?.musicActivity)
      : null,
  );
  const [musicBand, setMusicBand] = useState(
    item.kind === "task" ? (item.placement?.band ?? null) : null,
  );
  const [spendKind, setSpendKind] = useState<SpendKind | null>(
    item.kind === "task" ? parseSpendKind(item.placement?.spendKind) : null,
  );
  const [gameDraft, setGameDraft] = useState<GameSessionDraft>(
    item.kind === "task"
      ? gameSessionFromPlacement(item.placement)
      : emptyGameSession(),
  );
  const [callPerson, setCallPerson] = useState<RingPerson | null>(
    item.kind === "task"
      ? parseRingPerson(item.placement?.callPerson)
      : null,
  );
  const [callOtherName, setCallOtherName] = useState(
    item.kind === "task" ? (item.placement?.callOtherName ?? "") : "",
  );
  const [callMet, setCallMet] = useState(
    item.kind === "task" ? (item.placement?.callMet ?? false) : false,
  );
  const [codingActivity, setCodingActivity] = useState<CodingActivity | null>(
    item.kind === "task"
      ? parseCodingActivity(item.placement?.codingActivity)
      : null,
  );
  const [placeOpen, setPlaceOpen] = useState(false);
  const savedMonthlyAmount =
    item.kind === "monthly_bill" && item.completion?.amount != null
      ? String(item.completion.amount)
      : item.kind === "monthly_bill" && item.defaultAmountKr != null
        ? String(item.defaultAmountKr)
        : "";
  const [monthlyAmount, setMonthlyAmount] = useState(savedMonthlyAmount);
  useEffect(() => {
    setMonthlyAmount(savedMonthlyAmount);
  }, [savedMonthlyAmount]);
  const isMonthlyAmount =
    item.kind === "monthly_bill" && item.completionKind === "amount";
  const isKlarna = item.kind === "monthly_bill" && isKlarnaBill({ key: item.taskKey });
  const savedKlarnaNote =
    item.kind === "monthly_bill" ? (item.completion?.note?.trim() ?? "") : "";
  const [klarnaNote, setKlarnaNote] = useState(savedKlarnaNote);
  useEffect(() => {
    setKlarnaNote(savedKlarnaNote);
  }, [savedKlarnaNote]);
  const isMonthlyFinance =
    item.kind === "monthly_bill" && item.completionKind === "finance";
  const isFestPlacement =
    item.kind === "monthly_bill" &&
    item.isRepeatable &&
    item.monthlyRole === "placement";
  const [festInstanceOccasion, setFestInstanceOccasion] = useState(
    item.kind === "monthly_bill" ? (item.completion?.occasion ?? "") : "",
  );
  const festCompletionId =
    item.kind === "monthly_bill" ? item.completion?.id : undefined;
  const festCompletionOccasion =
    item.kind === "monthly_bill" ? (item.completion?.occasion ?? "") : "";
  useEffect(() => {
    setFestInstanceOccasion(festCompletionOccasion);
  }, [festCompletionId, festCompletionOccasion]);
  const savedFestOccasion = festCompletionOccasion.trim();
  const festOccasionMissing = isFestPlacement && !savedFestOccasion;
  const isSalaryTask =
    item.kind === "monthly_bill" && item.taskKey === SALARY_TASK_KEY;
  const isCarpayTask =
    item.kind === "monthly_bill" && item.taskKey === CARPAY_TASK_KEY;
  const taskPlanningExpand =
    item.kind === "task" &&
    item.taskRole !== "source" &&
    (item.completionKind === "journal" ||
      item.completionKind === "music" ||
      item.completionKind === "shop" ||
      item.completionKind === "expense");

  const isOneOff = isOneOffTask(item);
  const canManage = canManageTask(item);
  // Legacy numbered music reps only — canonical music_rep is repeatable like Kodning.
  const canHideFromPlan =
    !preview &&
    item.kind === "task" &&
    Boolean(item.taskKey?.startsWith("music_rep_")) &&
    !item.placement?.onHold;

  const isUnplaced = item.weekday == null;
  const canUnplaceFromDay =
    !preview &&
    !isUnplaced &&
    !isPlanSource(item);

  const hideFromPlan = () => {
    if (!canHideFromPlan || item.kind !== "task") return;
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await setWeeklyTaskOnHoldAction({
        taskId: item.taskId,
        weekStart,
        onHold: true,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte ta bort från planneringen.");
      onPendingId(null);
      onDone();
    });
  };
  const canExpand =
    canManage ||
    taskPlanningExpand ||
    item.kind === "gym" ||
    (item.kind === "cardio" && item.cardioRole === "placement") ||
    (item.kind === "sport" && item.sportRole === "placement") ||
    (item.kind === "bathing" && item.bathingRole === "placement") ||
    item.kind === "weight" ||
    isMonthlyAmount ||
    isMonthlyFinance ||
    isKlarna ||
    isFestPlacement;

  const taskCategories = categories.filter((c) => c.scope === "task");
  const [editTitle, setEditTitle] = useState(item.label);
  const [editCategoryId, setEditCategoryId] = useState(
    item.kind === "task" || item.kind === "monthly_bill"
      ? (item.categoryId ?? "")
      : "",
  );

  const pauseTask = () => {
    if (item.kind !== "task" || !isOneOff) return;
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await setWeeklyTaskOnHoldAction({
        taskId: item.taskId,
        weekStart,
        onHold: true,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte pausa.");
      onPendingId(null);
      onDone();
    });
  };

  const removeTask = () => {
    if (item.kind === "task") {
      onError(null);
      onPendingId(item.dragId);
      startTransition(async () => {
        const res = await archiveWeeklyTaskAction(item.taskId);
        if (!res.ok) onError(res.error ?? "Kunde inte ta bort.");
        onPendingId(null);
        onDone();
      });
      return;
    }
    if (item.kind === "monthly_bill") {
      onError(null);
      onPendingId(item.dragId);
      startTransition(async () => {
        const res = await archiveMonthlyTaskAction(item.taskId);
        if (!res.ok) onError(res.error ?? "Kunde inte ta bort.");
        onPendingId(null);
        onDone();
      });
    }
  };

  const saveTaskEdit = () => {
    const title = editTitle.trim();
    if (!title) {
      onError("Ange ett namn.");
      return;
    }
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res =
        item.kind === "task"
          ? await updateWeeklyTaskAction({
              id: item.taskId,
              title,
              categoryId: editCategoryId || null,
            })
          : item.kind === "monthly_bill"
            ? await updateMonthlyTaskAction({
                id: item.taskId,
                title,
                categoryId: editCategoryId || null,
              })
            : { ok: false as const, error: "Kan inte redigera." };
      if (!res.ok) onError(res.error ?? "Kunde inte spara.");
      onPendingId(null);
      onDone();
    });
  };

  const kindLabel =
    showCategory &&
    (item.kind === "gym"
      ? "Gym"
      : item.kind === "cardio"
        ? "Cardio"
        : item.kind === "sport"
          ? "Sport"
          : item.kind === "bathing"
          ? "Bad & bastu"
          : item.kind === "weight"
            ? "Vikt"
            : item.kind === "shake"
              ? "Shake"
            : item.kind === "monthly_bill"
              ? isMonthlyFinance
                ? "Ekonomi"
                : isMonthlyAmount
                  ? isSalaryTask
                    ? "Lön"
                    : category?.name === SAVINGS_CATEGORY_NAME
                      ? "Sparande"
                      : category?.name ?? "Belopp"
                  : "Räkning"
              : null);

  const toggleMonthlyBill = () => {
    if (item.kind !== "monthly_bill") return;
    if (isMonthlyFinance) {
      router.push(monthPlanEkonomiHref(item.monthStart));
      return;
    }
    if ((isMonthlyAmount || isKlarna) && !item.done) {
      onToggleExpand();
      return;
    }
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await toggleMonthlyTaskDoneAction({
        taskId: item.taskId,
        monthStart: item.monthStart,
        done: !item.done,
        completionId: item.completion?.id,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte uppdatera.");
      onPendingId(null);
      onDone();
    });
  };

  const saveFestOccasion = () => {
    if (item.kind !== "monthly_bill" || !item.completion?.id) return;
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await updateMonthlyTaskInstanceAction({
        completionId: item.completion!.id,
        occasion: festInstanceOccasion,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte spara.");
      onPendingId(null);
      onDone();
    });
  };

  const saveKlarna = () => {
    if (item.kind !== "monthly_bill" || !isKlarna) return;
    const parsed = parseKrInput(monthlyAmount);
    if (parsed == null || parsed < 0) {
      onError("Ange Klarna-beloppet, eller 0 om du inte handlat.");
      return;
    }
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await toggleMonthlyTaskDoneAction({
        taskId: item.taskId,
        monthStart: item.monthStart,
        done: true,
        amount: parsed,
        note: klarnaNote,
        completionId: item.completion?.id,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte spara.");
      onPendingId(null);
      onDone();
    });
  };

  const saveMonthlyAmount = (markDone: boolean) => {
    if (item.kind !== "monthly_bill" || !isMonthlyAmount) return;
    const parsed = parseKrInput(monthlyAmount);
    if (parsed == null) {
      onError("Ange ett belopp.");
      return;
    }
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = markDone
        ? await toggleMonthlyTaskDoneAction({
            taskId: item.taskId,
            monthStart: item.monthStart,
            done: true,
            amount: parsed,
          })
        : await setMonthlyBillAmountAction({
            taskId: item.taskId,
            monthStart: item.monthStart,
            amountKr: parsed,
          });
      if (!res.ok) onError(res.error ?? "Kunde inte spara.");
      onPendingId(null);
      onDone();
    });
  };

  const toggleTaskDone = () => {
    if (item.kind !== "task") return;
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await toggleWeeklyTaskDoneAction({
        taskId: item.taskId,
        weekStart,
        done: !item.done,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte uppdatera.");
      onPendingId(null);
      onDone();
    });
  };

  const saveTaskPlan = () => {
    if (item.kind !== "task") return;
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await updateWeeklyTaskPlanAction({
        taskId: item.taskId,
        weekStart,
        planNote: taskPlanNote,
        placementId: item.placementId ?? item.placement?.id,
        ...(item.completionKind === "music"
          ? {
              musicActivity,
              band: musicBand,
            }
          : {}),
        ...(item.completionKind === "shop" || item.completionKind === "expense"
          ? { spendKind }
          : {}),
        ...(isGameWeeklyTaskKey(item.taskKey)
          ? {
              gameId: gameDraft.gameId,
              gameTitle: gameDraft.title,
              gameKind: gameDraft.kind,
              gameLocation: gameDraft.location,
            }
          : {}),
        ...(isRingWeeklyTaskKey(item.taskKey)
          ? {
              callPerson,
              callOtherName: callPerson === "ovrigt" ? callOtherName : null,
              callMet,
            }
          : {}),
        ...(isCodingWeeklyTaskKey(item.taskKey) ? { codingActivity } : {}),
      });
      if (!res.ok) onError(res.error ?? "Kunde inte spara.");
      onPendingId(null);
      onDone();
    });
  };

  const completeGym = () => {
    if (item.kind !== "gym") return;
    const otherError = gymWarmupOtherError(warmup, warmupOther);
    if (otherError) {
      onError(otherError);
      return;
    }
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await completeGymSessionAction({
        templateId: item.templateId,
        weekStart,
        warmup,
        warmupOther: gymWarmupOtherValue(warmup, warmupOther),
        note: gymNote,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte spara.");
      onPendingId(null);
      onDone();
    });
  };

  const uncompleteGym = () => {
    if (item.kind !== "gym") return;
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await uncompleteGymSessionAction({
        templateId: item.templateId,
        weekStart,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte ångra.");
      setWarmup(null);
      setWarmupOther("");
      setGymNote("");
      onPendingId(null);
      onDone();
    });
  };

  const completeCardio = () => {
    if (item.kind !== "cardio" || !item.placementId) return;
    if (!(cardioActualKind || cardioPlanKind)) {
      onError(CARDIO_KIND_REQUIRED);
      return;
    }
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await completeCardioSessionAction({
        placementId: item.placementId!,
        weekStart,
        actualKind: cardioActualKind || cardioPlanKind,
        note: cardioNote,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte spara.");
      onPendingId(null);
      onDone();
    });
  };

  const uncompleteCardio = () => {
    if (item.kind !== "cardio" || !item.placementId) return;
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await uncompleteCardioSessionAction({
        placementId: item.placementId!,
        weekStart,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte ångra.");
      setCardioNote("");
      setCardioActualKind(item.session.placement.planKind);
      onPendingId(null);
      onDone();
    });
  };

  const saveCardioPlan = () => {
    if (item.kind !== "cardio" || !item.placementId) return;
    if (!cardioPlanKind) {
      onError(CARDIO_KIND_REQUIRED);
      return;
    }
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await updateCardioPlanAction({
        placementId: item.placementId!,
        weekStart,
        planKind: cardioPlanKind,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte spara plan.");
      onPendingId(null);
      onDone();
    });
  };

  const saveSportPlan = () => {
    if (item.kind !== "sport" || !item.placementId) return;
    if (!sportPlanId) {
      onError("Välj vilken sport det är.");
      return;
    }
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await updateSportPlanAction({
        placementId: item.placementId!,
        weekStart,
        planSport: sportPlan,
        sportId: sportPlanId || null,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte spara plan.");
      onPendingId(null);
      onDone();
    });
  };

  const completeSport = () => {
    if (item.kind !== "sport" || !item.placementId) return;
    if (!(sportActualId || sportPlanId)) {
      onError("Välj vilken sport det blev.");
      return;
    }
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await completeSportSessionAction({
        placementId: item.placementId!,
        weekStart,
        actualSport: sportActual,
        sportId: sportActualId || sportPlanId || null,
        note: sportNote,
        companions: sportCompanions,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte spara.");
      onPendingId(null);
      onDone();
    });
  };

  const uncompleteSport = () => {
    if (item.kind !== "sport" || !item.placementId) return;
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await uncompleteSportSessionAction({
        placementId: item.placementId!,
        weekStart,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte ångra.");
      setSportActual(item.session.placement.planSport ?? "");
      setSportNote("");
      setSportCompanions("");
      onPendingId(null);
      onDone();
    });
  };

  const completeBathing = () => {
    if (item.kind !== "bathing" || item.bathingRole !== "placement" || !item.placementId) {
      return;
    }
    const placementId = item.placementId;
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const needsTemp = bathingRequiresWaterTemp(item.session.key);
      const parsed = needsTemp
        ? Number(bathingWaterTemp.replace(",", "."))
        : undefined;
      const res = await completeBathingSessionAction({
        placementId,
        weekStart,
        waterTempC: parsed,
        note: bathingNote,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte spara.");
      onPendingId(null);
      onDone();
    });
  };

  const uncompleteBathing = () => {
    if (item.kind !== "bathing" || item.bathingRole !== "placement" || !item.placementId) {
      return;
    }
    const placementId = item.placementId;
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await uncompleteBathingSessionAction({
        placementId,
        weekStart,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte ångra.");
      setBathingWaterTemp("");
      setBathingNote("");
      onPendingId(null);
      onDone();
    });
  };

  const disableWeight = () => {
    if (item.kind !== "weight") return;
    onError(null);
    onPendingId(item.dragId);
    startTransition(async () => {
      const res = await setWeightWeekEnabledAction({
        weekStart,
        enabled: false,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte stänga av.");
      onPendingId(null);
      onDone();
    });
  };

  const savedGymWarmup =
    item.kind === "gym"
      ? gymWarmupSummary(item.warmup, item.session.placement.warmupOther)
      : null;

  const gymDetail =
    item.kind === "gym" && item.done && item.warmup === "annat" && savedGymWarmup
      ? [savedGymWarmup.label, item.session.placement.note?.trim() || null]
          .filter(Boolean)
          .join(" · ")
      : undefined;

  const bathingDetail =
    item.kind === "bathing" && item.done
      ? [
          item.session.placement.waterTempC != null
            ? formatWaterTemp(item.session.placement.waterTempC)
            : null,
          item.session.placement.note?.trim() || null,
        ]
          .filter(Boolean)
          .join(" · ") || undefined
      : undefined;

  const detail =
    item.kind === "weight" && item.log
      ? `${formatWeightKg(item.log.weightKg)} · ${WEIGHT_TIME_LABEL[item.log.timeOfDay]}`
      : gymDetail ?? bathingDetail ?? item.subtitle;

  return (
    <>
      {showCheck &&
        (item.kind === "task" ||
          item.kind === "gym" ||
          (item.kind === "cardio" && item.cardioRole === "placement") ||
          (item.kind === "sport" && item.sportRole === "placement") ||
          (item.kind === "bathing" && item.bathingRole === "placement") ||
          item.kind === "weight" ||
          item.kind === "monthly_bill") ? (
        <button
          type="button"
          className={[styles.checkBtn, item.done ? styles.checkBtnDone : ""]
            .filter(Boolean)
            .join(" ")}
          aria-label={item.done ? "Markera ej klar" : "Markera klar"}
          aria-pressed={item.done}
          onClick={
            item.kind === "task"
              ? toggleTaskDone
              : item.kind === "monthly_bill"
                ? toggleMonthlyBill
                : onToggleExpand
          }
          disabled={pending}
        >
          {item.done ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="M5 12.5 10 17.5 19 7.5"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <span aria-hidden />
          )}
        </button>
      ) : !preview && goalProgress ? null : (
        <span className={styles.checkPlaceholder} aria-hidden />
      )}

      {!preview && goalProgress ? (
        <span
          className={[
            styles.goalBadge,
            goalProgress.missing > 0
              ? styles.goalBadgeShort
              : styles.goalBadgeMet,
          ]
            .filter(Boolean)
            .join(" ")}
          title={goalProgressLabel(goalProgress)}
        >
          {goalProgress.planned}/{goalProgress.goal}
        </span>
      ) : null}

      {!preview ? (
        <button
          type="button"
          className={styles.dragHandle}
          aria-label={`Dra ${item.label}`}
          disabled={pending}
          {...dragHandleProps}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
            <circle cx="9" cy="7" r="1.5" fill="currentColor" />
            <circle cx="15" cy="7" r="1.5" fill="currentColor" />
            <circle cx="9" cy="12" r="1.5" fill="currentColor" />
            <circle cx="15" cy="12" r="1.5" fill="currentColor" />
            <circle cx="9" cy="17" r="1.5" fill="currentColor" />
            <circle cx="15" cy="17" r="1.5" fill="currentColor" />
          </svg>
        </button>
      ) : null}

      <button
        type="button"
        className={styles.taskBody}
        onClick={
          preview
            ? undefined
            : isMonthlyFinance
              ? () => router.push(monthPlanEkonomiHref(item.monthStart))
              : canManage
                ? undefined
                : canExpand
                  ? onToggleExpand
                  : undefined
        }
        aria-expanded={canExpand && !canManage ? expanded : undefined}
        disabled={pending || preview}
      >
        <span
          className={styles.taskIcon}
          aria-hidden
          style={{ borderColor: item.accent }}
        >
          {item.icon}
          {item.kind === "gym" && item.done && savedGymWarmup ? (
            <span
              className={styles.warmupCorner}
              aria-label={`Uppvärmning: ${savedGymWarmup.label}`}
              title={savedGymWarmup.label}
            >
              {savedGymWarmup.icon}
            </span>
          ) : null}
        </span>
        <span className={styles.taskMeta}>
          <span className={styles.taskTitle}>
            {item.label}
            {isOneOff ? (
              <span className={styles.oneOffBadge}>Engång</span>
            ) : null}
          </span>
          {kindLabel ? (
            <span className={styles.taskKind}>{kindLabel}</span>
          ) : showCategory && category ? (
            <span className={styles.taskCategory} style={{ color: category.accent }}>
              {category.icon} {category.name}
            </span>
          ) : null}
          {detail ? <span className={styles.taskNotes}>{detail}</span> : null}
        </span>
        {!preview && canExpand && !canManage ? (
          <span
            className={[styles.chevron, expanded ? styles.chevronUp : ""]
              .filter(Boolean)
              .join(" ")}
            aria-hidden
          >
            ▾
          </span>
        ) : null}
      </button>

      {!preview && (canManage || canHideFromPlan || isFestPlacement) ? (
        <div className={styles.taskInlineActions}>
          {isOneOff && item.kind === "task" && !item.placement?.onHold ? (
            <button
              type="button"
              className={styles.taskHoldBtn}
              onClick={pauseTask}
              disabled={pending}
              aria-label={`Pausa ${item.label}`}
              title="Pausa"
            >
              ⏸
            </button>
          ) : null}
          {canManage ? (
            <button
              type="button"
              className={styles.taskEditBtn}
              onClick={onToggleExpand}
              aria-label={`Redigera ${item.label}`}
              aria-expanded={expanded}
              disabled={pending}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path
                  d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <path d="m13.5 6.5 3 3" stroke="currentColor" strokeWidth="2" />
              </svg>
            </button>
          ) : null}
          {canManage ? (
            <button
              type="button"
              className={styles.taskRemoveBtn}
              onClick={removeTask}
              disabled={pending}
              aria-label={`Ta bort ${item.label}`}
            >
              ×
            </button>
          ) : null}
          {canHideFromPlan ? (
            <button
              type="button"
              className={styles.taskRemoveBtn}
              onClick={
                canUnplaceFromDay
                  ? () => onUnplace(item.dragId)
                  : hideFromPlan
              }
              disabled={pending}
              aria-label={
                canUnplaceFromDay
                  ? `Ta bort ${item.label} från dagen`
                  : `Ta bort ${item.label} från planneringen`
              }
              title={
                canUnplaceFromDay
                  ? "Tillbaka till att placera"
                  : "Ta bort från planneringen"
              }
            >
              ×
            </button>
          ) : isFestPlacement && canUnplaceFromDay ? (
            <button
              type="button"
              className={styles.taskRemoveBtn}
              onClick={() => onUnplace(item.dragId)}
              disabled={pending}
              aria-label={`Avplanera ${item.label}`}
              title="Avplanera"
            >
              ×
            </button>
          ) : null}
        </div>
      ) : null}

      {!preview && isFestPlacement && festOccasionMissing ? (
        <form
          className={styles.festOccasion}
          onPointerDown={(e) => e.stopPropagation()}
          onSubmit={(e) => {
            e.preventDefault();
            saveFestOccasion();
          }}
        >
          <Input
            label="Vilken slags fest?"
            value={festInstanceOccasion}
            onChange={(e) => setFestInstanceOccasion(e.target.value)}
            placeholder="t.ex. kräftskiva, födelsedag"
            maxLength={80}
            disabled={pending || !festCompletionId}
          />
          <Button
            type="submit"
            variant="outline"
            size="md"
            fullWidth
            loading={pending && busy}
            disabled={pending || !festCompletionId}
          >
            Spara
          </Button>
        </form>
      ) : null}

      {!preview && isUnplaced ? (
        <div className={styles.backlogPlace}>
          <button
            type="button"
            className={[
              styles.taskPlaceBtn,
              placeOpen ? styles.taskPlaceBtnOpen : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onClick={() => setPlaceOpen((open) => !open)}
            disabled={pending}
            aria-label={`Placera ${item.label} på en dag`}
            aria-expanded={placeOpen}
            title="Placera på dag"
          >
            Dag
            <span
              className={[styles.chevron, placeOpen ? styles.chevronUp : ""]
                .filter(Boolean)
                .join(" ")}
              aria-hidden
            >
              ▾
            </span>
          </button>
          {placeOpen ? (
            <div className={styles.weekdayRow} role="group" aria-label="Välj dag">
              {WEEKDAYS.map((d) => {
                const count = placedCounts?.[d] ?? 0;
                const level =
                  count >= 3 ? "strong" : count === 2 ? "mid" : count === 1 ? "soft" : "";
                return (
                  <div key={d} className={styles.weekdayCell}>
                    <button
                      type="button"
                      className={[
                        styles.weekdayBtn,
                        level === "soft" ? styles.weekdayBtnSoft : "",
                        level === "mid" ? styles.weekdayBtnMid : "",
                        level === "strong" ? styles.weekdayBtnStrong : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      onClick={() => onPlace(item.dragId, d)}
                      disabled={pending}
                      aria-label={
                        count > 0
                          ? `Lägg till en till ${item.label} på ${WEEKDAY_LONG[d]}, redan ${count}`
                          : `Placera ${item.label} på ${WEEKDAY_LONG[d]}`
                      }
                    >
                      {WEEKDAY_SHORT[d]}
                    </button>
                    {count > 0 ? (
                      <button
                        type="button"
                        className={styles.weekdayMinus}
                        onClick={() => onRemovePlaced?.(d)}
                        disabled={pending}
                        aria-label={`Ta bort en ${item.label} från ${WEEKDAY_LONG[d]}`}
                      >
                        −
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {expanded && !preview ? (
        <div className={styles.taskActions}>
          {isFestPlacement &&
          item.kind === "monthly_bill" &&
          item.completion?.id &&
          !festOccasionMissing ? (
            <>
              <p className={styles.actionsLabel}>Vilken slags fest</p>
              <Input
                label="Slags fest"
                value={festInstanceOccasion}
                onChange={(e) => setFestInstanceOccasion(e.target.value)}
                placeholder="t.ex. kräftskiva, födelsedag"
                maxLength={80}
                disabled={pending}
              />
              <Button
                type="button"
                variant="outline"
                size="md"
                fullWidth
                loading={pending && busy}
                disabled={pending}
                onClick={saveFestOccasion}
              >
                Spara
              </Button>
            </>
          ) : null}

          {canManage ? (
            <>
              <p className={styles.actionsLabel}>Redigera uppgift</p>
              <Input
                label="Namn"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                maxLength={80}
                disabled={pending}
              />
              {taskCategories.length > 0 ? (
                <div className={styles.oneOffField}>
                  <label className={styles.oneOffLabel} htmlFor={`edit-cat-${item.dragId}`}>
                    Kategori
                  </label>
                  <select
                    id={`edit-cat-${item.dragId}`}
                    className={styles.oneOffSelect}
                    value={editCategoryId}
                    onChange={(e) => setEditCategoryId(e.target.value)}
                    disabled={pending}
                  >
                    <option value="">— Ingen kategori —</option>
                    {taskCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.icon} {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="md"
                fullWidth
                loading={pending && busy}
                disabled={pending}
                onClick={saveTaskEdit}
              >
                Spara ändringar
              </Button>
            </>
          ) : null}

          {!isUnplaced && item.kind !== "bathing" ? (
            <>
              <p className={styles.actionsLabel}>Flytta till annan dag</p>
              <div className={styles.weekdayRow} role="radiogroup">
                {WEEKDAYS.map((d) => {
                  const active = item.weekday === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={[
                        styles.weekdayBtn,
                        active ? styles.weekdayBtnActive : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      onClick={() => onPlace(item.dragId, d)}
                      disabled={pending}
                    >
                      {WEEKDAY_SHORT[d]}
                    </button>
                  );
                })}
              </div>
              {canUnplaceFromDay ? (
                <button
                  type="button"
                  className={styles.undoBtn}
                  onClick={() => onUnplace(item.dragId)}
                  disabled={pending}
                >
                  {isFestPlacement
                    ? "Avplanera"
                    : "Tillbaka till att placera"}
                </button>
              ) : null}
            </>
          ) : null}

          {item.kind === "gym" && !item.done ? (
            <>
              <p className={styles.actionsLabel}>Uppvärmning (valfritt)</p>
              <div className={styles.warmupRow}>
                {GYM_WARMUPS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    className={[
                      styles.warmupBtn,
                      warmup === w ? styles.warmupBtnActive : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    aria-pressed={warmup === w}
                    onClick={() => setWarmup((current) => (current === w ? null : w))}
                    disabled={pending}
                  >
                    <span aria-hidden>{GYM_WARMUP_ICON[w]}</span>
                    {GYM_WARMUP_LABEL[w]}
                  </button>
                ))}
              </div>
              {warmup === "annat" ? (
                <Input
                  label="Vad gjorde du?"
                  value={warmupOther}
                  onChange={(e) => setWarmupOther(e.target.value)}
                  placeholder="t.ex. löpband eller stretch"
                  maxLength={GYM_WARMUP_OTHER_MAX}
                  disabled={pending}
                />
              ) : null}
              <Input
                label="Kommentar"
                value={gymNote}
                onChange={(e) => setGymNote(e.target.value)}
                placeholder="t.ex. gym på Berga i Helsingborg"
                maxLength={280}
                disabled={pending}
              />
              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                loading={pending && busy}
                disabled={pending}
                onClick={completeGym}
              >
                Markera klart
              </Button>
            </>
          ) : null}

          {item.kind === "gym" && item.done ? (
            <>
              <p className={styles.actionsLabel}>Uppvärmning (valfritt)</p>
              <div className={styles.warmupRow}>
                {GYM_WARMUPS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    className={[
                      styles.warmupBtn,
                      warmup === w ? styles.warmupBtnActive : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    aria-pressed={warmup === w}
                    onClick={() => setWarmup((current) => (current === w ? null : w))}
                    disabled={pending}
                  >
                    <span aria-hidden>{GYM_WARMUP_ICON[w]}</span>
                    {GYM_WARMUP_LABEL[w]}
                  </button>
                ))}
              </div>
              {warmup === "annat" ? (
                <Input
                  label="Vad gjorde du?"
                  value={warmupOther}
                  onChange={(e) => setWarmupOther(e.target.value)}
                  placeholder="t.ex. löpband eller stretch"
                  maxLength={GYM_WARMUP_OTHER_MAX}
                  disabled={pending}
                />
              ) : null}
              <Input
                label="Kommentar"
                value={gymNote}
                onChange={(e) => setGymNote(e.target.value)}
                placeholder="t.ex. gym på Berga i Helsingborg"
                maxLength={280}
                disabled={pending}
              />
              {warmup !== item.warmup ||
              gymWarmupOtherValue(warmup, warmupOther) !==
                (item.session.placement.warmupOther ?? null) ||
              gymNote !== (item.session.placement.note ?? "") ? (
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  fullWidth
                  loading={pending && busy}
                  disabled={pending}
                  onClick={completeGym}
                >
                  Spara
                </Button>
              ) : null}
              <button
                type="button"
                className={styles.undoBtn}
                onClick={uncompleteGym}
                disabled={pending}
              >
                Ångra klarmarkering
              </button>
            </>
          ) : null}

          {item.kind === "cardio" &&
          item.cardioRole === "placement" &&
          !item.done ? (
            <>
              <CardioFields
                value={cardioPlanKind}
                onChange={(kind) => {
                  setCardioPlanKind(kind);
                  if (!cardioActualKind) setCardioActualKind(kind);
                }}
                disabled={pending}
                label="Planerad cardio"
              />
              <button
                type="button"
                className={styles.savePlanBtn}
                onClick={saveCardioPlan}
                disabled={pending && busy}
              >
                Spara plan
              </button>
              <CardioFields
                value={cardioActualKind ?? cardioPlanKind}
                onChange={setCardioActualKind}
                disabled={pending}
                label="Vad blev det?"
              />
              <Input
                label="Kommentar"
                value={cardioNote}
                onChange={(e) => setCardioNote(e.target.value)}
                placeholder="T.ex. 5 km lätt tempo"
                maxLength={280}
                disabled={pending}
              />
              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                loading={pending && busy}
                disabled={pending}
                onClick={completeCardio}
              >
                Markera klart
              </Button>
            </>
          ) : null}

          {item.kind === "cardio" &&
          item.cardioRole === "placement" &&
          item.done ? (
            <>
              <CardioFields
                value={cardioActualKind ?? cardioPlanKind}
                onChange={setCardioActualKind}
                disabled={pending}
                label="Vad blev det?"
              />
              <Input
                label="Kommentar"
                value={cardioNote}
                onChange={(e) => setCardioNote(e.target.value)}
                placeholder="T.ex. 5 km lätt tempo"
                maxLength={280}
                disabled={pending}
              />
              {(cardioActualKind ?? cardioPlanKind) !==
                resolveCardioKind(item.session.placement) ||
              cardioNote !== (item.session.placement.note ?? "") ? (
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  fullWidth
                  loading={pending && busy}
                  disabled={pending}
                  onClick={completeCardio}
                >
                  Spara
                </Button>
              ) : null}
              <button
                type="button"
                className={styles.undoBtn}
                onClick={uncompleteCardio}
                disabled={pending}
              >
                Ångra klarmarkering
              </button>
            </>
          ) : null}

          {item.kind === "sport" &&
          item.sportRole === "placement" &&
          !item.done ? (
            <>
              <SportFields
                sports={sports}
                value={sportPlanId || null}
                onChange={(id, sport) => {
                  setSportPlanId(id ?? "");
                  setSportPlan(sport?.title ?? "");
                }}
                disabled={pending}
                label="Planerad sport"
              />
              <button
                type="button"
                className={styles.undoBtn}
                onClick={saveSportPlan}
                disabled={pending}
              >
                Spara plan
              </button>
              <SportFields
                sports={sports}
                value={sportActualId || sportPlanId || null}
                onChange={(id, sport) => {
                  setSportActualId(id ?? "");
                  setSportActual(sport?.title ?? "");
                }}
                disabled={pending}
                label="Vad blev det?"
              />
              <Input
                label="Hur gick det?"
                value={sportNote}
                onChange={(e) => setSportNote(e.target.value)}
                placeholder="Bra rundor, trött ben…"
                maxLength={280}
                disabled={pending}
              />
              <Input
                label="Vem var med?"
                value={sportCompanions}
                onChange={(e) => setSportCompanions(e.target.value)}
                placeholder="t.ex. Johan, Lisa"
                maxLength={120}
                disabled={pending}
              />
              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                loading={pending && busy}
                disabled={pending}
                onClick={completeSport}
              >
                Markera klart
              </Button>
            </>
          ) : null}

          {item.kind === "sport" &&
          item.sportRole === "placement" &&
          item.done ? (
            <>
              <SportFields
                sports={sports}
                value={sportActualId || sportPlanId || null}
                onChange={(id, sport) => {
                  setSportActualId(id ?? "");
                  setSportActual(sport?.title ?? "");
                }}
                disabled={pending}
                label="Vad blev det?"
              />
              <Input
                label="Hur gick det?"
                value={sportNote}
                onChange={(e) => setSportNote(e.target.value)}
                placeholder="Bra rundor, trött ben…"
                maxLength={280}
                disabled={pending}
              />
              <Input
                label="Vem var med?"
                value={sportCompanions}
                onChange={(e) => setSportCompanions(e.target.value)}
                placeholder="t.ex. Johan, Lisa"
                maxLength={120}
                disabled={pending}
              />
              {sportActual !==
                (item.session.placement.actualSport ??
                  item.session.placement.planSport ??
                  "") ||
              sportNote !== (item.session.placement.note ?? "") ||
              sportCompanions !== (item.session.placement.companions ?? "") ? (
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  fullWidth
                  loading={pending && busy}
                  disabled={pending}
                  onClick={completeSport}
                >
                  Spara
                </Button>
              ) : null}
              <button
                type="button"
                className={styles.undoBtn}
                onClick={uncompleteSport}
                disabled={pending}
              >
                Ångra klarmarkering
              </button>
            </>
          ) : null}

          {item.kind === "bathing" &&
          item.bathingRole === "placement" &&
          !item.done ? (
            <>
              {bathingRequiresWaterTemp(item.session.key) ? (
                <div className={styles.bathingTempRow}>
                  <span className={styles.bathingFieldLabel}>Temp</span>
                  <div className={styles.bathingTempField}>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      className={styles.bathingTempInput}
                      value={bathingWaterTemp}
                      onChange={(e) => setBathingWaterTemp(e.target.value)}
                      placeholder="4"
                      aria-label="Vattentemperatur i grader Celsius"
                      disabled={pending}
                    />
                    <span className={styles.bathingTempUnit}>°C</span>
                  </div>
                </div>
              ) : null}
              <label className={styles.bathingNoteField}>
                <span className={styles.bathingFieldLabel}>Kommentar</span>
                <textarea
                  className={styles.bathingNoteInput}
                  value={bathingNote}
                  onChange={(e) => setBathingNote(e.target.value)}
                  placeholder="Var badade du? Hur kändes det?"
                  rows={2}
                  maxLength={280}
                  disabled={pending}
                />
              </label>
              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                loading={pending && busy}
                disabled={pending}
                onClick={completeBathing}
              >
                Markera klart
              </Button>
            </>
          ) : null}

          {item.kind === "bathing" &&
          item.bathingRole === "placement" &&
          item.done ? (
            <>
              {bathingRequiresWaterTemp(item.session.key) ? (
                <div className={styles.bathingTempRow}>
                  <span className={styles.bathingFieldLabel}>Temp</span>
                  <div className={styles.bathingTempField}>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      className={styles.bathingTempInput}
                      value={bathingWaterTemp}
                      onChange={(e) => setBathingWaterTemp(e.target.value)}
                      placeholder="4"
                      aria-label="Vattentemperatur i grader Celsius"
                      disabled={pending}
                    />
                    <span className={styles.bathingTempUnit}>°C</span>
                  </div>
                </div>
              ) : null}
              <label className={styles.bathingNoteField}>
                <span className={styles.bathingFieldLabel}>Kommentar</span>
                <textarea
                  className={styles.bathingNoteInput}
                  value={bathingNote}
                  onChange={(e) => setBathingNote(e.target.value)}
                  placeholder="Var badade du? Hur kändes det?"
                  rows={2}
                  maxLength={280}
                  disabled={pending}
                />
              </label>
              {bathingWaterTemp !==
                (item.session.placement.waterTempC != null
                  ? String(item.session.placement.waterTempC)
                  : "") ||
              bathingNote !== (item.session.placement.note ?? "") ? (
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  fullWidth
                  loading={pending && busy}
                  disabled={pending}
                  onClick={completeBathing}
                >
                  Spara
                </Button>
              ) : null}
              <button
                type="button"
                className={styles.undoBtn}
                onClick={uncompleteBathing}
                disabled={pending}
              >
                Ångra klarmarkering
              </button>
            </>
          ) : null}

          {isMonthlyAmount && !item.done ? (
            <>
              {item.notes ? (
                <p className={styles.notesBlock}>{item.notes}</p>
              ) : null}
              <Input
                label={isSalaryTask ? "Lön (kr)" : isCarpayTask ? "Överfört belopp (kr)" : "Belopp (kr)"}
                value={monthlyAmount}
                onChange={(e) => setMonthlyAmount(e.target.value)}
                placeholder={
                  isSalaryTask
                    ? "t.ex. 32000"
                    : item.defaultAmountKr != null
                      ? String(item.defaultAmountKr)
                      : isCarpayTask && carpayUsesSalaryShare(item.monthStart)
                        ? "10 % av lönen"
                        : "t.ex. 1500"
                }
                inputMode="decimal"
                disabled={pending}
              />
              <Button
                type="button"
                variant="outline"
                size="md"
                fullWidth
                loading={pending && busy}
                disabled={pending}
                onClick={() => saveMonthlyAmount(false)}
              >
                {isSalaryTask ? "Spara lön" : "Spara belopp"}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                loading={pending && busy}
                disabled={pending}
                onClick={() => saveMonthlyAmount(true)}
              >
                Markera klart
              </Button>
            </>
          ) : null}

          {isKlarna ? (
            <>
              <Input
                label="Kostnad den här månaden (kr)"
                value={monthlyAmount}
                onChange={(e) => setMonthlyAmount(e.target.value)}
                placeholder="0 om du inte handlat"
                hint="Skriv 0 de månader du inte handlat något på Klarna."
                inputMode="decimal"
                disabled={pending}
              />
              <KlarnaPurchaseField
                value={klarnaNote}
                onChange={setKlarnaNote}
                disabled={pending}
              />
              {!item.done ||
              klarnaNote !== savedKlarnaNote ||
              monthlyAmount !== savedMonthlyAmount ? (
                <Button
                  type="button"
                  variant={item.done ? "outline" : "primary"}
                  size="md"
                  fullWidth
                  loading={pending && busy}
                  disabled={pending}
                  onClick={saveKlarna}
                >
                  {item.done ? "Spara" : "Markera klart"}
                </Button>
              ) : null}
              {item.done ? (
                <button
                  type="button"
                  className={styles.undoBtn}
                  onClick={toggleMonthlyBill}
                  disabled={pending}
                >
                  Ångra klarmarkering
                </button>
              ) : null}
            </>
          ) : null}

          {isMonthlyAmount && item.done ? (
            <button
              type="button"
              className={styles.undoBtn}
              onClick={toggleMonthlyBill}
              disabled={pending}
            >
              Ångra klarmarkering
            </button>
          ) : null}

          {isMonthlyFinance ? (
            <>
              <p className={styles.actionsLabel}>
                Fyll i saldo på alla konton i ekonomitabellen.
              </p>
              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                loading={pending && busy}
                disabled={pending}
                onClick={() => router.push(monthPlanEkonomiHref(item.monthStart))}
              >
                Öppna ekonomitabellen
              </Button>
              {item.done && item.subtitle ? (
                <p className={styles.taskNotes}>{item.subtitle}</p>
              ) : null}
            </>
          ) : null}

          {item.kind === "weight" ? (
            <button
              type="button"
              className={styles.undoBtn}
              onClick={disableWeight}
              disabled={pending}
            >
              Stäng av vikt den här veckan
            </button>
          ) : null}

          {item.kind === "task" && taskPlanningExpand ? (
            <>
              {item.completionKind === "journal" ? (
                isGameWeeklyTaskKey(item.taskKey) ? (
                  <>
                    <GameFields
                      games={games}
                      value={gameDraft}
                      onChange={setGameDraft}
                      disabled={pending}
                    />
                    <Input
                      label="Anteckning (valfritt)"
                      value={taskPlanNote}
                      onChange={(e) => setTaskPlanNote(e.target.value)}
                      placeholder="t.ex. kampanj, vilka som kommer"
                      maxLength={280}
                      disabled={pending}
                    />
                  </>
                ) : isCodingWeeklyTaskKey(item.taskKey) ? (
                  <>
                    <CodingActivityFields
                      value={codingActivity}
                      onChange={setCodingActivity}
                      disabled={pending}
                    />
                    <Input
                      label="Anteckning (valfritt)"
                      value={taskPlanNote}
                      onChange={(e) => setTaskPlanNote(e.target.value)}
                      placeholder="t.ex. portfolio, React hooks"
                      maxLength={280}
                      disabled={pending}
                    />
                    <MusicActivityTodos
                      kind="dev"
                      todos={item.codingTodos}
                      placementId={item.placementId}
                      mode="plan"
                      disabled={pending}
                    />
                  </>
                ) : isRingWeeklyTaskKey(item.taskKey) ? (
                  <>
                    <RingFields
                      value={callPerson}
                      onChange={setCallPerson}
                      met={callMet}
                      onMetChange={setCallMet}
                      disabled={pending}
                      label={callMet ? "Vem träffar du?" : "Vem ringer du?"}
                    />
                    {callPerson === "ovrigt" ? (
                      <Input
                        label="Vem? (valfritt)"
                        value={callOtherName}
                        onChange={(e) => setCallOtherName(e.target.value)}
                        placeholder={
                          callMet
                            ? "t.ex. familjen i Linköping"
                            : "t.ex. namn på vän"
                        }
                        maxLength={80}
                        disabled={pending}
                      />
                    ) : null}
                    <Input
                      label="Anteckning (valfritt)"
                      value={taskPlanNote}
                      onChange={(e) => setTaskPlanNote(e.target.value)}
                      placeholder={
                        callMet
                          ? "t.ex. vilka som var med, julbord"
                          : "t.ex. vad ni ska prata om"
                      }
                      maxLength={280}
                      disabled={pending}
                    />
                  </>
                ) : (
                  <>
                    <Input
                      label="Vad ska du jobba med?"
                      value={taskPlanNote}
                      onChange={(e) => setTaskPlanNote(e.target.value)}
                      placeholder="Beskriv uppgiften"
                      maxLength={280}
                      disabled={pending}
                    />
                    {isHomeProjectWeeklyTaskKey(item.taskKey) ? (
                      <MusicActivityTodos
                        kind="home"
                        todos={item.homeTodos}
                        placementId={item.placementId}
                        mode="plan"
                        disabled={pending}
                      />
                    ) : null}
                  </>
                )
              ) : null}
              {item.completionKind === "music" ? (
                <>
                  <MusicActivityFields
                    activity={musicActivity}
                    onActivityChange={setMusicActivity}
                    band={musicBand}
                    onBandChange={setMusicBand}
                    disabled={pending}
                  />
                  <Input
                    label="Anteckning (valfritt)"
                    value={taskPlanNote}
                    onChange={(e) => setTaskPlanNote(e.target.value)}
                    placeholder="t.ex. gå igenom setlistan"
                    maxLength={280}
                    disabled={pending}
                  />
                  <MusicActivityTodos
                    activity={musicActivity}
                    todos={item.musicTodos}
                    placementId={item.placementId}
                    mode="plan"
                    disabled={pending}
                  />
                </>
              ) : null}
              {item.completionKind === "shop" ||
              item.completionKind === "expense" ? (
                <>
                  <SpendKindFields
                    kinds={allowedSpendKinds(item.completionKind)}
                    value={spendKind}
                    onChange={setSpendKind}
                    disabled={pending}
                    label={
                      item.completionKind === "expense"
                        ? "Privat eller delat?"
                        : "Mat, privat eller delat?"
                    }
                  />
                  {item.completionKind === "shop" ? (
                    <>
                      <Input
                        label="Anteckning (valfritt)"
                        value={taskPlanNote}
                        onChange={(e) => setTaskPlanNote(e.target.value)}
                        placeholder="t.ex. ICA efter jobbet"
                        maxLength={280}
                        disabled={pending}
                      />
                      <MusicActivityTodos
                        kind="shop"
                        todos={item.shopTodos}
                        placementId={item.placementId}
                        mode="plan"
                        disabled={pending}
                      />
                    </>
                  ) : null}
                </>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="md"
                fullWidth
                loading={pending && busy}
                disabled={
                  pending ||
                  (item.completionKind === "music" && musicActivity == null) ||
                  (isRingWeeklyTaskKey(item.taskKey) && callPerson == null) ||
                  (isCodingWeeklyTaskKey(item.taskKey) &&
                    codingActivity == null) ||
                  (isGameWeeklyTaskKey(item.taskKey) &&
                    !gameSessionReady(gameDraft)) ||
                  ((item.completionKind === "shop" ||
                    item.completionKind === "expense") &&
                    spendKind == null)
                }
                onClick={saveTaskPlan}
              >
                Spara plan
              </Button>
            </>
          ) : null}

          {canManage ? (
            <Button
              type="button"
              variant="ghost"
              size="md"
              fullWidth
              loading={pending && busy}
              disabled={pending}
              onClick={removeTask}
            >
              Ta bort uppgift
            </Button>
          ) : null}

          {canHideFromPlan ? (
            <Button
              type="button"
              variant="ghost"
              size="md"
              fullWidth
              loading={pending && busy}
              disabled={pending}
              onClick={hideFromPlan}
            >
              Ta bort från planneringen
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function sortDayItems(items: WeekPlanItem[]): WeekPlanItem[] {
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder);
}

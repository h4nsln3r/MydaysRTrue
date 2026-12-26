"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useDayReschedule } from "@/lib/use-day-reschedule";
import { useRouter } from "next/navigation";
import { Card } from "@/components/Card/Card";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { CodingActivityFields } from "@/components/CodingActivityFields/CodingActivityFields";
import { MusicActivityFields } from "@/components/MusicActivityFields/MusicActivityFields";
import { MusicActivityTodos } from "@/components/MusicActivityTodos/MusicActivityTodos";
import { SpendKindFields } from "@/components/SpendKindFields/SpendKindFields";
import { quickAddDayActivityAction } from "@/app/(app)/day-quick-add-actions";
import {
  completeWeeklyTaskAction,
  updateWeeklyTaskCompletionAction,
  updateWeeklyPlacementNoteAction,
  createOneOffWeeklyTaskAction,
  deleteWeeklyTaskPlacementAction,
  moveWeeklyTaskPlacementAction,
  placeWeeklyTaskAction,
  archiveWeeklyTaskAction,
  setWeeklyTaskCategoryAction,
  toggleWeeklyTaskDoneAction,
  uncompleteWeeklyTaskAction,
  unplaceWeeklyTaskAction,
  setWeeklyTaskOnHoldAction,
} from "@/app/(app)/tasks-actions";
import {
  isCodingWeeklyTaskKey,
  parseCodingActivity,
  isGameWeeklyTaskKey,
  isHomeProjectWeeklyTaskKey,
  isLaundryBookingCompletion,
  isLaundryFollowUpPlacement,
  isRingWeeklyTaskKey,
  isWeeklyTaskRepeatable,
  musicActivityCreatesGig,
  musicActivityCreatesLiveEvent,
  musicActivityHasTodos,
  musicSessionComment,
  musicSessionIcon,
  musicSessionTitle,
  placementDoneCarryTodos,
  parseMusicActivity,
  parseRingPerson,
  parseSpendKind,
  allowedSpendKinds,
  sortWeeklyDayTasks,
  type CodingActivity,
  type MusicActivity,
  type RingPerson,
  type SpendKind,
  MUSIC_ACTIVITY_LABEL,
  MUSIC_BANDS,
  MUSIC_OTHER_BAND,
  WEEKDAY_LONG,
  WEEKDAY_SHORT,
  WEEKDAYS,
  type TaskCategory,
  type Weekday,
  type WeeklyTaskForWeek,
} from "@/lib/tasks";
import {
  followQuickAddMenus,
  quickAddStepForCategory,
  type DayQuickAddPayload,
  type DayQuickAddTask,
} from "@/lib/day-quick-add";
import type { CodingProject } from "@/lib/coding";
import type { GameSessionDraft, UserGame } from "@/lib/games";
import {
  GAME_KIND_LABEL,
  GAME_LOCATION_MAX,
  gameSessionFromPlacement,
  gameSessionReady,
  gamesOfKind,
} from "@/lib/games";
import { createCodingProjectAction } from "@/app/(app)/coding-actions";
import { GameFields } from "@/components/GameFields/GameFields";
import { GameCombobox } from "@/components/GameFields/GameCombobox";
import { RingFields } from "@/components/RingFields/RingFields";
import {
  formatKr,
  parseShopAmountExpr,
  shopAmountExprHasBreakdown,
} from "@/lib/monthly-finance";
import { GIG_RATING_MAX, GIG_RATING_MIN } from "@/lib/gigs";
import { ActivityCategoryBadge } from "@/components/ActivityCategoryBadge/ActivityCategoryBadge";
import { PlanCadenceBadge } from "@/components/PlanCadenceBadge/PlanCadenceBadge";
import { taskCategory } from "@/lib/activity-category";
import { addDaysISO, isoWeekdayFromLocalISO, todayLocalISO } from "@/lib/date";
import type { RescheduleDay } from "@/lib/use-day-reschedule";
import { DayPlanTrashMenu } from "@/components/DayActivitiesCard/DayPlanTrashMenu";
import { TrainingRescheduleSelect } from "@/components/DayActivitiesCard/TrainingRescheduleSelect";
import styles from "./WeeklyTasksDayCard.module.scss";

interface Props {
  weekStart: string;
  tasks: WeeklyTaskForWeek[];
  onHoldTasks?: WeeklyTaskForWeek[];
  categories: TaskCategory[];
  /** The day this card represents (YYYY-MM-DD). */
  date?: string;
  /** The user's current local day (YYYY-MM-DD). */
  today?: string;
  title?: string;
  hideWhenEmpty?: boolean;
  showWeekLink?: boolean;
  /** Show a quick "add a task for this week only" affordance. */
  enableQuickAdd?: boolean;
  games?: UserGame[];
}

export function WeeklyTasksDayCard({
  weekStart,
  tasks,
  onHoldTasks = [],
  categories,
  date,
  today,
  title = "Veckouppgifter",
  hideWhenEmpty = false,
  showWeekLink = true,
  enableQuickAdd = false,
  games = [],
}: Props) {
  const router = useRouter();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const { isOverdue, canReschedule, rescheduleDays } = useDayReschedule({
    date,
    today,
    weekStart,
  });

  const quickAddWeekday =
    enableQuickAdd && date != null
      ? (isoWeekdayFromLocalISO(date) as Weekday)
      : null;
  const quickAdd =
    quickAddWeekday != null ? (
      <WeeklyTaskQuickAdd
        weekStart={weekStart}
        weekday={quickAddWeekday}
        categories={categories}
        onAdded={() => router.refresh()}
      />
    ) : null;

  const doneCount = tasks.filter((t) => t.placement?.doneAt).length;
  const orderedTasks = sortWeeklyDayTasks(tasks);

  if (tasks.length === 0) {
    if (hideWhenEmpty && onHoldTasks.length === 0) {
      if (!quickAdd) return null;
      return <Card className={styles.card}>{quickAdd}</Card>;
    }

    return (
      <Card className={styles.card}>
        {tasks.length === 0 ? (
          <p className={styles.empty}>Inga veckouppgifter planerade idag.</p>
        ) : null}
        {quickAdd}
        <WeeklyOnHoldSection
          tasks={onHoldTasks}
          weekStart={weekStart}
          categories={categories}
          onDone={() => router.refresh()}
        />
        {showWeekLink ? (
          <Link
            href={`/week?start=${weekStart}&view=plan`}
            className={styles.weekLink}
          >
            Se veckoplan →
          </Link>
        ) : null}
      </Card>
    );
  }

  return (
    <Card className={styles.card}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h2 className={styles.title}>{title}</h2>
          <span
            className={[
              styles.counter,
              doneCount === tasks.length ? styles.counterDone : "",
              doneCount > 0 && doneCount < tasks.length
                ? styles.counterPartial
                : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <span className={styles.counterBig}>{doneCount}</span>
            <span className={styles.counterSlash}>/ {tasks.length}</span>
          </span>
        </div>
        {showWeekLink ? (
          <Link
            href={`/week?start=${weekStart}&view=plan`}
            className={styles.weekLink}
          >
            Veckoplan →
          </Link>
        ) : null}
      </header>

      {error ? <p className={styles.error}>{error}</p> : null}

      <ul className={styles.list}>
        {orderedTasks.map((task) => (
          <WeeklyTaskRow
            key={task.placement?.id ?? task.id}
            task={task}
            weekStart={weekStart}
            categories={categories}
            games={games}
            canReschedule={canReschedule}
            isOverdue={isOverdue}
            rescheduleDays={rescheduleDays}
            expanded={expandedId === (task.placement?.id ?? task.id)}
            busy={pendingId === (task.placement?.id ?? task.id)}
            pending={pending}
            onToggleExpand={() => {
              const id = task.placement?.id ?? task.id;
              setExpandedId(expandedId === id ? null : id);
            }}
            onError={setError}
            onPendingId={(id) =>
              setPendingId(id ? (task.placement?.id ?? task.id) : null)
            }
            onRefresh={() => router.refresh()}
            onDone={() => {
              setExpandedId(null);
              router.refresh();
            }}
            localDate={date}
          />
        ))}
      </ul>
      {quickAdd}
      <WeeklyOnHoldSection
        tasks={onHoldTasks}
        weekStart={weekStart}
        categories={categories}
        onDone={() => router.refresh()}
      />
    </Card>
  );
}

interface QuickAddRowProps {
  weekStart: string;
  weekday: Weekday;
  categories: TaskCategory[];
  /** Week activities, so a category can offer Bas, Kodning, Handla and the rest. */
  tasks?: DayQuickAddTask[];
  games?: UserGame[];
  onAdded: () => void;
  /** Show the form immediately (parent owns the open/close toggle). */
  alwaysOpen?: boolean;
  onCancel?: () => void;
  /** True while the one-off is being saved, false if it fails. */
  onPending?: (pending: boolean) => void;
}

export function WeeklyTaskQuickAdd({
  weekStart,
  weekday,
  categories,
  tasks = [],
  games = [],
  onAdded,
  alwaysOpen = false,
  onCancel,
  onPending,
}: QuickAddRowProps) {
  const [open, setOpen] = useState(alwaysOpen);
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [picks, setPicks] = useState<string[]>([]);
  const [bandChoice, setBandChoice] = useState("");
  const [bandOther, setBandOther] = useState("");
  const [callOther, setCallOther] = useState("");
  const [gameTitle, setGameTitle] = useState("");
  const [gameLocation, setGameLocation] = useState("");
  const [gameId, setGameId] = useState<string | null>(null);
  const [putInList, setPutInList] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const category = categories.find((c) => c.id === categoryId) ?? null;
  const categoryStep = category
    ? quickAddStepForCategory(category.name, tasks, categories, games)
    : null;
  const trail = followQuickAddMenus(categoryStep, picks);
  const started = trail.menus.some((menu) => menu.selectedId);
  const bandName =
    bandChoice === MUSIC_OTHER_BAND
      ? bandOther.trim()
      : bandChoice.trim();
  const listTitle =
    trail.leaf?.type === "list"
      ? trail.leaf.title
      : trail.leaf?.type === "band" && trail.leaf.thenList
        ? MUSIC_ACTIVITY_LABEL[trail.leaf.activity]
        : null;
  const listReady = listTitle != null && (trail.leaf?.type !== "band" || Boolean(bandName));

  const resetActivity = () => {
    setPicks([]);
    setBandChoice("");
    setBandOther("");
    setCallOther("");
    setGameTitle("");
    setGameLocation("");
    setGameId(null);
    setPutInList(false);
  };

  const close = () => {
    setTitle("");
    setCategoryId("");
    resetActivity();
    setError(null);
    setOpen(false);
    onCancel?.();
  };

  const pickAt = (depth: number, id: string) => {
    setPicks((prev) => {
      const next = prev.slice(0, depth);
      next[depth] = id;
      return next;
    });
    setBandChoice("");
    setBandOther("");
    setCallOther("");
    setGameTitle("");
    setGameLocation("");
    setGameId(null);
    setPutInList(false);
  };

  const activityPayload = (): {
    payload: DayQuickAddPayload;
    listText: string | null;
  } | null => {
    const leaf = trail.leaf;
    if (!leaf) return null;
    if (leaf.type === "list") {
      return {
        payload: leaf.payload,
        listText: putInList ? title.trim() : null,
      };
    }
    if (leaf.type === "commit") {
      return { payload: leaf.payload, listText: null };
    }
    if (leaf.type === "band") {
      if (!bandName) return null;
      return {
        payload: {
          kind: "task",
          taskId: leaf.taskId,
          musicActivity: leaf.activity,
          band: bandName,
        },
        listText: leaf.thenList && putInList ? title.trim() : null,
      };
    }
    if (leaf.type === "game") {
      if (!gameTitle.trim()) return null;
      return {
        payload: {
          kind: "task",
          taskId: leaf.taskId,
          gameKind: leaf.gameKind,
          gameTitle: gameTitle.trim(),
          gameLocation: gameLocation.trim() || null,
          gameId,
        },
        listText: null,
      };
    }
    return {
      payload: {
        kind: "task",
        taskId: leaf.taskId,
        callPerson: "ovrigt",
        callOtherName: callOther.trim() || null,
        callMet: leaf.met,
      },
      listText: null,
    };
  };

  const submit = () => {
    const trimmed = title.trim();
    const placed = started ? activityPayload() : null;
    if (started && !placed) return;
    if ((!started || (listReady && putInList)) && !trimmed) return;
    setError(null);
    onPending?.(true);
    startTransition(async () => {
      const res = placed
        ? await quickAddDayActivityAction({
            weekStart,
            weekday,
            payload: placed.payload,
            listText: placed.listText,
          })
        : await createOneOffWeeklyTaskAction({
            title: trimmed,
            weekStart,
            weekday,
            categoryId: categoryId || null,
            accent: category?.accent,
          });
      if (!res.ok) {
        onPending?.(false);
        setError(res.error ?? "Kunde inte lägga till.");
        return;
      }
      setTitle("");
      setCategoryId("");
      resetActivity();
      setOpen(false);
      onAdded();
    });
  };

  if (!alwaysOpen && !open) {
    return (
      <button
        type="button"
        className={styles.quickAddToggle}
        onClick={() => setOpen(true)}
      >
        + Lägg till uppgift (bara denna vecka)
      </button>
    );
  }

  return (
    <div className={styles.quickAdd}>
      {error ? <p className={styles.error}>{error}</p> : null}
      <Input
        label="Uppgift"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="t.ex. Extra kodning"
        maxLength={80}
        disabled={pending}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      />
      {categories.length > 0 ? (
        <label className={styles.categoryField}>
          <span className={styles.categoryFieldLabel}>Kategori</span>
          <select
            className={styles.categorySelect}
            value={categoryId}
            disabled={pending}
            onChange={(e) => {
              setCategoryId(e.target.value);
              resetActivity();
            }}
            aria-label="Kategori för uppgiften"
          >
            <option value="">Ingen kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon} {c.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {trail.menus.map((menu, depth) => (
        <label key={`${menu.title}:${depth}`} className={styles.categoryField}>
          <span className={styles.categoryFieldLabel}>{menu.title}</span>
          <select
            className={styles.categorySelect}
            value={menu.selectedId}
            disabled={pending}
            onChange={(e) => pickAt(depth, e.target.value)}
            aria-label={menu.title}
          >
            <option value="">Välj…</option>
            {menu.items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.icon} {item.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {trail.leaf?.type === "band" ? (
        <>
          <label className={styles.categoryField}>
            <span className={styles.categoryFieldLabel}>Band</span>
            <select
              className={styles.categorySelect}
              value={bandChoice}
              disabled={pending}
              onChange={(e) => {
                setBandChoice(e.target.value);
                setPutInList(false);
              }}
              aria-label="Band"
            >
              <option value="">Välj…</option>
              {MUSIC_BANDS.map((band) => (
                <option key={band} value={band}>
                  {band}
                </option>
              ))}
              <option value={MUSIC_OTHER_BAND}>{MUSIC_OTHER_BAND}</option>
            </select>
          </label>
          {bandChoice === MUSIC_OTHER_BAND ? (
            <Input
              label="Vilket band?"
              value={bandOther}
              onChange={(e) => setBandOther(e.target.value)}
              maxLength={80}
              disabled={pending}
              autoFocus
            />
          ) : null}
        </>
      ) : null}
      {trail.leaf?.type === "callOther" ? (
        <Input
          label={trail.leaf.met ? "Vem träffade du?" : "Vem ringer du?"}
          value={callOther}
          onChange={(e) => setCallOther(e.target.value)}
          placeholder={
            trail.leaf.met ? "t.ex. familjen i Linköping" : "t.ex. en vän"
          }
          maxLength={80}
          disabled={pending}
          autoFocus
        />
      ) : null}
      {trail.leaf?.type === "game" ? (
        <>
          <GameCombobox
            games={gamesOfKind(games, trail.leaf.gameKind)}
            value={gameTitle}
            selectedId={gameId}
            disabled={pending}
            autoFocus
            onChange={({ title, gameId: nextGameId }) => {
              setGameTitle(title);
              setGameId(nextGameId);
            }}
          />
          <Input
            label="Var? (valfritt)"
            value={gameLocation}
            onChange={(e) => setGameLocation(e.target.value)}
            placeholder="t.ex. hemma, hos Anna"
            maxLength={GAME_LOCATION_MAX}
            disabled={pending}
          />
        </>
      ) : null}
      {listReady && listTitle ? (
        <label className={styles.checkRow}>
          <input
            type="checkbox"
            className={styles.checkbox}
            checked={putInList}
            disabled={pending}
            onChange={(e) => setPutInList(e.target.checked)}
          />
          <span className={styles.checkText}>
            Lägg i lista
            <span className={styles.checkHint}>
              Hamnar överst i {listTitle}, och {listTitle} läggs på dagen.
            </span>
          </span>
        </label>
      ) : null}
      <div className={styles.quickAddActions}>
        <button
          type="button"
          className={styles.quickAddCancel}
          onClick={close}
          disabled={pending}
        >
          Avbryt
        </button>
        <Button
          type="button"
          variant="primary"
          size="md"
          loading={pending}
          disabled={
            pending ||
            (started && !activityPayload()) ||
            ((!started || (listReady && putInList)) && !title.trim())
          }
          onClick={submit}
        >
          Lägg till
        </Button>
      </div>
    </div>
  );
}

interface TaskRowProps {
  task: WeeklyTaskForWeek;
  weekStart: string;
  categories: TaskCategory[];
  codingProjects?: CodingProject[];
  games?: UserGame[];
  canReschedule: boolean;
  isOverdue: boolean;
  rescheduleDays: RescheduleDay[];
  expanded: boolean;
  busy: boolean;
  pending: boolean;
  onToggleExpand: () => void;
  onError: (msg: string | null) => void;
  onPendingId: (id: string | null) => void;
  onRefresh: () => void;
  onDone: () => void;
  dragHandle?: React.ReactNode;
  sortableRef?: (node: HTMLElement | null) => void;
  sortableStyle?: React.CSSProperties;
  planningMode?: boolean;
  localDate?: string;
}

export function WeeklyTaskRow({
  task,
  weekStart,
  categories,
  codingProjects = [],
  games = [],
  canReschedule,
  isOverdue,
  rescheduleDays,
  expanded,
  busy,
  pending,
  onToggleExpand,
  onError,
  onPendingId,
  onRefresh,
  onDone,
  dragHandle,
  sortableRef,
  sortableStyle,
  planningMode = false,
  localDate,
}: TaskRowProps) {
  const placement = task.placement;
  const placementId = placement?.id;
  const isCoding = isCodingWeeklyTaskKey(task.key);
  const isGame = isGameWeeklyTaskKey(task.key);
  const isRing = isRingWeeklyTaskKey(task.key);
  const isHomeProject = isHomeProjectWeeklyTaskKey(task.key);
  const isShop = task.completionKind === "shop";
  const done = Boolean(placement?.doneAt);
  // Quick tasks complete with one tap on the circle; everything is still
  // expandable so any task can carry an optional comment.
  const isQuickToggle =
    task.completionKind === "simple" || task.completionKind === "note";
  const needsExpand = true;
  const showReschedule = !planningMode && canReschedule && !done;
  const showPause =
    !planningMode &&
    !done &&
    task.singleWeekStart != null &&
    !placement?.onHold;
  const showRescheduleRow = showReschedule || showPause;
  const [, startTransition] = useTransition();

  const [taskNote, setTaskNote] = useState(() =>
    placement?.musicLogKind
      ? ""
      : musicSessionComment(
          placement?.note,
          placementDoneCarryTodos(task, placement?.id).map((todo) => todo.text),
        ),
  );
  const [checkedTodoIds, setCheckedTodoIds] = useState<string[]>(() =>
    placementDoneCarryTodos(task, placement?.id).map((todo) => todo.id),
  );
  const musicActivityRef = useRef(placement?.musicActivity ?? null);
  const [shopLocation, setShopLocation] = useState(
    placement?.shopLocation ?? "",
  );
  const [shopAmount, setShopAmount] = useState(
    placement?.shopAmountExpr?.trim() ||
      (placement?.shopAmount != null ? String(placement.shopAmount) : ""),
  );
  const [spendKind, setSpendKind] = useState<SpendKind | null>(
    parseSpendKind(placement?.spendKind),
  );
  const shopAmountParsed = parseShopAmountExpr(shopAmount);
  const shopAmountHint =
    shopAmountParsed && shopAmountExprHasBreakdown(shopAmountParsed.expression)
      ? `Totalt ${formatKr(shopAmountParsed.total)}`
      : undefined;
  const [laundryLoads, setLaundryLoads] = useState(
    placement?.laundryLoads != null ? String(placement.laundryLoads) : "",
  );
  const [laundryMode, setLaundryMode] = useState<"wash" | "book">("wash");
  const [laundryBookDate, setLaundryBookDate] = useState(
    todayLocalISO(),
  );
  const [laundryBookTime, setLaundryBookTime] = useState("");
  const [band, setBand] = useState<string | null>(placement?.band ?? null);
  const [musicActivity, setMusicActivity] = useState<MusicActivity | null>(
    parseMusicActivity(placement?.musicActivity),
  );
  const [musicTitle, setMusicTitle] = useState(
    placement?.musicLogKind ? (placement.note ?? "") : "",
  );
  const [musicPlace, setMusicPlace] = useState("");
  const [musicRating, setMusicRating] = useState("");
  const [codingProjectId, setCodingProjectId] = useState(
    placement?.codingProjectId ?? "",
  );
  const [codingActivity, setCodingActivity] = useState<CodingActivity | null>(
    parseCodingActivity(placement?.codingActivity),
  );
  const [gameDraft, setGameDraft] = useState<GameSessionDraft>(() =>
    gameSessionFromPlacement(placement),
  );
  const [callPerson, setCallPerson] = useState<RingPerson | null>(
    parseRingPerson(placement?.callPerson),
  );
  const [callOtherName, setCallOtherName] = useState(
    placement?.callOtherName ?? "",
  );
  const [callMet, setCallMet] = useState(placement?.callMet ?? false);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [newProjectTitle, setNewProjectTitle] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);
  const isLoggedMusicEvent =
    task.completionKind === "music" &&
    (musicActivityCreatesGig(musicActivity) ||
      musicActivityCreatesLiveEvent(musicActivity) ||
      Boolean(placement?.musicLogKind));

  useEffect(() => {
    setTaskNote(
      placement?.musicLogKind
        ? ""
        : musicSessionComment(
            placement?.note,
            placementDoneCarryTodos(task, placement?.id).map((todo) => todo.text),
          ),
    );
    setCheckedTodoIds(
      placementDoneCarryTodos(task, placement?.id).map((todo) => todo.id),
    );
    setShopLocation(placement?.shopLocation ?? "");
    setShopAmount(
      placement?.shopAmountExpr?.trim() ||
        (placement?.shopAmount != null ? String(placement.shopAmount) : ""),
    );
    setSpendKind(parseSpendKind(placement?.spendKind));
    setLaundryLoads(
      placement?.laundryLoads != null ? String(placement.laundryLoads) : "",
    );
    setBand(placement?.band ?? null);
    setMusicActivity(parseMusicActivity(placement?.musicActivity));
    setMusicTitle(placement?.musicLogKind ? (placement.note ?? "") : "");
    setCodingProjectId(placement?.codingProjectId ?? "");
    setCodingActivity(parseCodingActivity(placement?.codingActivity));
    setGameDraft(gameSessionFromPlacement(placement));
    setCallPerson(parseRingPerson(placement?.callPerson));
    setCallOtherName(placement?.callOtherName ?? "");
    setCallMet(placement?.callMet ?? false);
  }, [
    placement?.note,
    placement?.shopLocation,
    placement?.shopAmount,
    placement?.shopAmountExpr,
    placement?.spendKind,
    placement?.laundryLoads,
    placement?.band,
    placement?.musicActivity,
    placement?.musicLogKind,
    placement?.codingProjectId,
    placement?.codingActivity,
    placement?.gameId,
    placement?.gameTitle,
    placement?.gameKind,
    placement?.gameLocation,
    placement?.callPerson,
    placement?.callOtherName,
    placement?.callMet,
  ]);

  useEffect(() => {
    if (musicActivityRef.current === musicActivity) return;
    musicActivityRef.current = musicActivity;
    setCheckedTodoIds(
      (task.musicTodos ?? [])
        .filter(
          (todo) =>
            todo.activity === musicActivity &&
            todo.donePlacementId === placement?.id,
        )
        .map((todo) => todo.id),
    );
  }, [musicActivity, placement?.id, task.musicTodos]);

  const planNote = placement?.planNote?.trim() ?? "";
  const openShopPreview =
    isShop && !done ? (placement?.openShopTodoTexts ?? []).join(", ") : "";
  const planReadoutLabel =
    task.completionKind === "laundry" ? "Bokad tid" : "Anteckning";
  const showPlanNoteField = Boolean(placementId);

  useEffect(() => {
    if (!editingNote) setNoteDraft(planNote);
  }, [editingNote, planNote]);

  const saveNote = () => {
    if (!placementId || !showPlanNoteField) return;
    setNoteError(null);
    onError(null);
    onPendingId(placementId);
    startTransition(async () => {
      const res = await updateWeeklyPlacementNoteAction({
        taskId: task.id,
        weekStart,
        placementId,
        planNote: noteDraft,
      });
      onPendingId(null);
      if (!res.ok) {
        const message = res.error ?? "Kunde inte spara anteckningen.";
        setNoteError(message);
        onError(message);
        return;
      }
      setEditingNote(false);
      onRefresh();
    });
  };
  const isLaundryFollowUp = isLaundryFollowUpPlacement(placement ?? {});
  const isLaundryBookingDone = placement
    ? isLaundryBookingCompletion(placement)
    : false;
  const showLaundryMode =
    task.completionKind === "laundry" && !done && !isLaundryFollowUp;
  const category = taskCategory(task, categories);

  const toggleSimple = () => {
    onError(null);
    onPendingId(task.id);
    startTransition(async () => {
      const res = await toggleWeeklyTaskDoneAction({
        taskId: task.id,
        weekStart,
        done: !done,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte uppdatera.");
      onPendingId(null);
      onDone();
    });
  };

  const complete = () => {
    onError(null);
    onPendingId(task.id);
    startTransition(async () => {
      const res = await completeWeeklyTaskAction({
        taskId: task.id,
        weekStart,
        placementId,
        note: taskNote,
        shopLocation,
        shopAmountExpr: shopAmount,
        spendKind,
        laundryLoads:
          laundryLoads.trim() === "" ? undefined : Number(laundryLoads),
        laundryMode:
          task.completionKind === "laundry"
            ? isLaundryFollowUp
              ? "wash"
              : laundryMode
            : undefined,
        laundryBookDate: laundryBookDate,
        laundryBookTime: laundryBookTime,
        band: band ?? undefined,
        musicActivity,
        musicTitle:
          musicActivityCreatesGig(musicActivity) ||
          musicActivityCreatesLiveEvent(musicActivity)
            ? musicTitle
            : undefined,
        musicPlace:
          musicActivityCreatesGig(musicActivity) ||
          musicActivityCreatesLiveEvent(musicActivity)
            ? musicPlace
            : undefined,
        musicRating:
          (musicActivityCreatesGig(musicActivity) ||
            musicActivityCreatesLiveEvent(musicActivity)) &&
          musicRating.trim() !== ""
            ? Number(musicRating)
            : null,
        codingProjectId: isCoding ? codingProjectId || null : undefined,
        codingActivity: isCoding ? codingActivity : undefined,
        gameId: isGame ? gameDraft.gameId : undefined,
        gameTitle: isGame ? gameDraft.title : undefined,
        gameKind: isGame ? gameDraft.kind : undefined,
        gameLocation: isGame ? gameDraft.location : undefined,
        callPerson: isRing ? callPerson : undefined,
        callOtherName: isRing ? callOtherName : undefined,
        callMet: isRing ? callMet : undefined,
        completedMusicTodoIds: musicActivityHasTodos(musicActivity)
          ? checkedTodoIds
          : undefined,
        completedHomeTodoIds: isHomeProject ? checkedTodoIds : undefined,
        completedShopTodoIds: isShop ? checkedTodoIds : undefined,
        completedCodingTodoIds: isCoding ? checkedTodoIds : undefined,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte spara.");
      onPendingId(null);
      onDone();
    });
  };

  const saveCompletion = () => {
    onError(null);
    onPendingId(task.id);
    startTransition(async () => {
      const res = await updateWeeklyTaskCompletionAction({
        taskId: task.id,
        weekStart,
        placementId,
        note: isLoggedMusicEvent ? undefined : taskNote,
        shopLocation,
        shopAmountExpr: shopAmount,
        spendKind,
        laundryLoads:
          laundryLoads.trim() === "" ? undefined : Number(laundryLoads),
        musicTitle: isLoggedMusicEvent ? musicTitle : undefined,
        callPerson: isRing ? callPerson : undefined,
        callOtherName: isRing ? callOtherName : undefined,
        callMet: isRing ? callMet : undefined,
        codingActivity: isCoding ? codingActivity : undefined,
        completedMusicTodoIds: musicActivityHasTodos(musicActivity)
          ? checkedTodoIds
          : undefined,
        completedHomeTodoIds: isHomeProject ? checkedTodoIds : undefined,
        completedShopTodoIds: isShop ? checkedTodoIds : undefined,
        completedCodingTodoIds: isCoding ? checkedTodoIds : undefined,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte spara.");
      onPendingId(null);
      onRefresh();
    });
  };

  const uncomplete = () => {
    onError(null);
    onPendingId(task.id);
    startTransition(async () => {
      const res = await uncompleteWeeklyTaskAction({
        taskId: task.id,
        weekStart,
        placementId,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte ångra.");
      setTaskNote("");
      setShopLocation("");
      setShopAmount("");
      setSpendKind(null);
      setLaundryLoads("");
      setLaundryMode("wash");
      setLaundryBookDate(todayLocalISO());
      setLaundryBookTime("");
      setBand(null);
      setMusicActivity(null);
      setMusicTitle("");
      setMusicPlace("");
      setMusicRating("");
      setCodingProjectId("");
      setCodingActivity(null);
      setGameDraft(gameSessionFromPlacement(null));
      setCallPerson(null);
      setCallOtherName("");
      setNewProjectTitle("");
      setCreatingProject(false);
      onPendingId(null);
      onDone();
    });
  };

  const createProject = () => {
    const title = newProjectTitle.trim();
    if (!title) {
      onError("Skriv ett projektnamn.");
      return;
    }
    onError(null);
    onPendingId(task.id);
    startTransition(async () => {
      const res = await createCodingProjectAction({ title });
      if (!res.ok || !res.id) {
        onError(res.error ?? "Kunde inte skapa projekt.");
        onPendingId(null);
        return;
      }
      setCodingProjectId(res.id);
      setNewProjectTitle("");
      setCreatingProject(false);
      onPendingId(null);
      onRefresh();
    });
  };

  const reschedule = (value: string) => {
    if (!value) return;
    onError(null);
    onPendingId(task.id);
    startTransition(async () => {
      const res =
        value === "remove"
          ? placementId && isWeeklyTaskRepeatable(task)
            ? await deleteWeeklyTaskPlacementAction({
                placementId,
                weekStart,
              })
            : await unplaceWeeklyTaskAction({ taskId: task.id, weekStart })
          : placementId && isWeeklyTaskRepeatable(task)
            ? await moveWeeklyTaskPlacementAction({
                placementId,
                weekStart,
                weekday: Number(value) as Weekday,
              })
            : await placeWeeklyTaskAction({
                taskId: task.id,
                weekStart,
                weekday: Number(value) as Weekday,
              });
      if (!res.ok) onError(res.error ?? "Kunde inte planera om.");
      onPendingId(null);
      onDone();
    });
  };

  const changeCategory = (value: string) => {
    onError(null);
    onPendingId(task.id);
    startTransition(async () => {
      const res = await setWeeklyTaskCategoryAction({
        taskId: task.id,
        categoryId: value || null,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte byta kategori.");
      onPendingId(null);
      onRefresh();
    });
  };

  const pauseTask = () => {
    onError(null);
    onPendingId(task.id);
    startTransition(async () => {
      const res = await setWeeklyTaskOnHoldAction({
        taskId: task.id,
        weekStart,
        onHold: true,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte pausa.");
      onPendingId(null);
      onDone();
    });
  };

  const savedNote = placement?.musicLogKind
    ? ""
    : musicSessionComment(
        placement?.note,
        placementDoneCarryTodos(task, placement?.id).map((todo) => todo.text),
      );
  const savedCheckedKey = placementDoneCarryTodos(task, placement?.id)
    .map((todo) => todo.id)
    .sort()
    .join(",");
  const checkedKey = [...checkedTodoIds].sort().join(",");
  const savedMusicTitle = placement?.musicLogKind ? (placement.note ?? "") : "";
  const savedShopLocation = placement?.shopLocation ?? "";
  const savedShopAmount =
    placement?.shopAmountExpr?.trim() ||
    (placement?.shopAmount != null ? String(placement.shopAmount) : "");
  const savedLoads =
    placement?.laundryLoads != null ? String(placement.laundryLoads) : "";
  const savedSpendKind = parseSpendKind(placement?.spendKind);
  const savedCodingActivity = parseCodingActivity(placement?.codingActivity);
  const savedCallPerson = parseRingPerson(placement?.callPerson);
  const savedCallOtherName = placement?.callOtherName ?? "";
  const completionDirty =
    done &&
    (taskNote !== savedNote ||
      shopLocation !== savedShopLocation ||
      shopAmount !== savedShopAmount ||
      spendKind !== savedSpendKind ||
      laundryLoads !== savedLoads ||
      musicTitle !== savedMusicTitle ||
      callPerson !== savedCallPerson ||
      callOtherName !== savedCallOtherName ||
      callMet !== (placement?.callMet ?? false) ||
      codingActivity !== savedCodingActivity ||
      checkedKey !== savedCheckedKey);

  return (
    <li
      ref={sortableRef}
      style={sortableStyle}
      className={[
        styles.task,
        dragHandle ? styles.taskDraggable : "",
        done ? styles.taskDone : "",
        showReschedule && isOverdue ? styles.taskOverdue : "",
        busy ? styles.taskBusy : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <PlanCadenceBadge cadence="weekly" done={done} corner />
      {dragHandle}
      <span
        className={styles.taskIcon}
        aria-hidden
        style={{ borderColor: task.accent }}
      >
        {musicSessionIcon(task, placement)}
      </span>
      {isQuickToggle ? (
        <button
          type="button"
          className={[styles.checkBtn, done ? styles.checkBtnDone : ""]
            .filter(Boolean)
            .join(" ")}
          aria-label={done ? "Markera ej klar" : "Markera klar"}
          aria-pressed={done}
          disabled={pending || planningMode}
          onClick={planningMode ? undefined : toggleSimple}
        >
          {done ? (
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
      ) : (
        <button
          type="button"
          className={[styles.checkBtn, done ? styles.checkBtnDone : ""]
            .filter(Boolean)
            .join(" ")}
          aria-label={done ? "Klart" : "Logga"}
          onClick={planningMode ? undefined : onToggleExpand}
          disabled={pending || planningMode}
        >
          {done ? (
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
      )}

      <button
        type="button"
        className={styles.taskBody}
        onClick={planningMode ? undefined : needsExpand ? onToggleExpand : undefined}
        aria-expanded={planningMode ? undefined : needsExpand ? expanded : undefined}
        disabled={pending || planningMode || !needsExpand}
      >
        <span className={styles.taskMeta}>
          {category ? (
            <ActivityCategoryBadge
              icon={category.icon}
              label={category.label}
              accent={category.accent}
              done={done}
            />
          ) : null}
          <span className={styles.taskTitle}>{musicSessionTitle(task, placement)}</span>
          {!expanded && (planNote || openShopPreview) ? (
            <span className={styles.taskDetail}>
              {[planNote, openShopPreview].filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </span>
        {needsExpand && !planningMode ? (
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

      {showRescheduleRow ? (
        <div className={styles.reschedule}>
          {showPause ? (
            <button
              type="button"
              className={styles.pauseBtn}
              onClick={pauseTask}
              disabled={pending}
            >
              ⏸ Pausa uppgift
            </button>
          ) : null}
          {showReschedule ? (
            <TrainingRescheduleSelect
              isOverdue={isOverdue}
              days={rescheduleDays}
              pending={pending}
              onSelect={reschedule}
            />
          ) : null}
        </div>
      ) : null}

      {expanded && needsExpand && !planningMode ? (
        <div className={styles.taskActions}>
          {localDate ? (
            <DayPlanTrashMenu
              currentWeekday={isoWeekdayFromLocalISO(localDate) as Weekday}
              pending={pending}
              onMove={(weekday) => reschedule(String(weekday))}
              onRemove={() => reschedule("remove")}
            />
          ) : null}
          {showPlanNoteField ? (
            <div className={styles.planReadout}>
              <div className={styles.planReadoutHead}>
                <span className={styles.planReadoutLabel}>{planReadoutLabel}</span>
                {!editingNote ? (
                  <button
                    type="button"
                    className={styles.notePencil}
                    onClick={() => {
                      setNoteDraft(planNote);
                      setNoteError(null);
                      setEditingNote(true);
                    }}
                    disabled={pending}
                    aria-label={`Redigera ${planReadoutLabel.toLowerCase()}`}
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
              </div>
              {editingNote ? (
                <form
                  className={styles.noteEdit}
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveNote();
                  }}
                >
                  <textarea
                    className={styles.noteEditInput}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value.slice(0, 280))}
                    maxLength={280}
                    rows={3}
                    disabled={pending}
                    autoFocus
                    aria-label={planReadoutLabel}
                  />
                  {noteError ? <p className={styles.error}>{noteError}</p> : null}
                  <div className={styles.noteEditActions}>
                    <button
                      type="button"
                      className={styles.noteEditCancel}
                      onClick={() => {
                        setNoteDraft(planNote);
                        setNoteError(null);
                        setEditingNote(false);
                      }}
                      disabled={pending}
                    >
                      Avbryt
                    </button>
                    <button
                      type="submit"
                      className={styles.noteEditSave}
                      disabled={pending || noteDraft.trim() === planNote}
                    >
                      Spara
                    </button>
                  </div>
                </form>
              ) : planNote ? (
                planNote
              ) : (
                <span className={styles.planNoteEmpty}>Skriv en anteckning</span>
              )}
            </div>
          ) : null}
          {task.completionKind === "music" && placement?.planTodo ? (
            <p className={styles.planReadout}>
              <span className={styles.planReadoutLabel}>Uppgift</span>
              {placement.planTodo}
            </p>
          ) : null}

          {showLaundryMode ? (
            <div className={styles.bandPicker}>
              <span className={styles.bandLabel}>Vad ska du göra?</span>
              <div className={styles.bandBtns}>
                <button
                  type="button"
                  className={[
                    styles.bandBtn,
                    laundryMode === "wash" ? styles.bandBtnActive : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  disabled={pending}
                  onClick={() => setLaundryMode("wash")}
                >
                  Tvätta
                </button>
                <button
                  type="button"
                  className={[
                    styles.bandBtn,
                    laundryMode === "book" ? styles.bandBtnActive : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  disabled={pending}
                  onClick={() => setLaundryMode("book")}
                >
                  Boka
                </button>
              </div>
            </div>
          ) : null}

          {showLaundryMode && laundryMode === "book" ? (
            <>
              <Input
                label="Vilken dag"
                type="date"
                value={laundryBookDate}
                min={todayLocalISO()}
                max={addDaysISO(todayLocalISO(), 56)}
                onChange={(e) => setLaundryBookDate(e.target.value)}
                disabled={pending}
              />
              <Input
                label="Tid"
                type="time"
                value={laundryBookTime}
                onChange={(e) => setLaundryBookTime(e.target.value)}
                disabled={pending}
              />
            </>
          ) : null}

          {task.completionKind === "shop" || task.completionKind === "expense" ? (
            <>
              <SpendKindFields
                kinds={allowedSpendKinds(task.completionKind)}
                value={spendKind}
                onChange={setSpendKind}
                disabled={pending}
                label={
                  task.completionKind === "expense"
                    ? "Privat eller delat?"
                    : "Mat, privat eller delat?"
                }
              />
              <Input
                label={
                  task.completionKind === "expense"
                    ? "Vad gällde utgiften?"
                    : "Var handlade du?"
                }
                value={shopLocation}
                onChange={(e) => setShopLocation(e.target.value)}
                placeholder={
                  task.completionKind === "expense"
                    ? "t.ex. Netflix, bensin, kläder"
                    : "t.ex. ICA, Coop"
                }
                maxLength={120}
                disabled={pending}
              />
              <Input
                label="Summa (kr)"
                inputMode="decimal"
                value={shopAmount}
                onChange={(e) => setShopAmount(e.target.value)}
                placeholder="t.ex. 450 eller 45+120+8,50"
                hint={shopAmountHint}
                disabled={pending}
              />
              {isShop ? (
                <MusicActivityTodos
                  kind="shop"
                  todos={task.shopTodos}
                  placementId={placement?.id}
                  mode="complete"
                  checkedIds={checkedTodoIds}
                  onCheckedIdsChange={setCheckedTodoIds}
                  disabled={pending}
                />
              ) : null}
            </>
          ) : null}
          {task.completionKind === "journal" ? (
            <>
              {isRing ? (
                <RingFields
                  value={callPerson}
                  onChange={setCallPerson}
                  met={callMet}
                  onMetChange={setCallMet}
                  disabled={pending}
                  label={
                    callMet
                      ? done
                        ? "Vem träffade du?"
                        : "Vem träffar du?"
                      : done
                        ? "Vem ringde du?"
                        : "Vem ringer du?"
                  }
                />
              ) : null}
              {isRing && callPerson === "ovrigt" ? (
                <Input
                  label="Vem? (valfritt)"
                  value={callOtherName}
                  onChange={(e) => setCallOtherName(e.target.value)}
                  placeholder={
                    callMet ? "t.ex. familjen i Linköping" : "t.ex. namn på vän"
                  }
                  maxLength={80}
                  disabled={pending}
                />
              ) : null}
              {isGame && !done ? (
                <GameFields
                  games={games}
                  value={gameDraft}
                  onChange={setGameDraft}
                  disabled={pending}
                />
              ) : null}
              {isGame && done && placement?.gameTitle ? (
                <p className={styles.planReadout}>
                  <span className={styles.planReadoutLabel}>Spel</span>
                  {placement.gameTitle}
                  {placement.gameKind
                    ? ` · ${GAME_KIND_LABEL[placement.gameKind]}`
                    : ""}
                  {placement.gameLocation
                    ? ` · ${placement.gameLocation}`
                    : ""}
                </p>
              ) : null}
              {isCoding ? (
                <CodingActivityFields
                  value={codingActivity}
                  onChange={setCodingActivity}
                  disabled={pending}
                  label={done ? "Vad kodade du?" : "Vad ska du koda?"}
                />
              ) : null}
              {isCoding && !done ? (
                <div className={styles.bandPicker}>
                  <span className={styles.bandLabel}>Projekt (valfritt)</span>
                  {creatingProject ? (
                    <div className={styles.quickAddActions}>
                      <Input
                        label="Nytt projekt"
                        value={newProjectTitle}
                        onChange={(e) => setNewProjectTitle(e.target.value)}
                        placeholder="t.ex. Mydays, Portfolio"
                        maxLength={120}
                        disabled={pending}
                      />
                      <button
                        type="button"
                        className={styles.quickAddCancel}
                        onClick={() => {
                          setCreatingProject(false);
                          setNewProjectTitle("");
                        }}
                        disabled={pending}
                      >
                        Avbryt
                      </button>
                      <Button
                        type="button"
                        variant="outline"
                        size="md"
                        loading={pending && busy}
                        disabled={pending || !newProjectTitle.trim()}
                        onClick={createProject}
                      >
                        Skapa
                      </Button>
                    </div>
                  ) : (
                    <>
                      <select
                        className={styles.rescheduleSelect}
                        value={codingProjectId}
                        disabled={pending}
                        onChange={(e) => {
                          if (e.target.value === "__new__") {
                            setCreatingProject(true);
                            return;
                          }
                          setCodingProjectId(e.target.value);
                        }}
                      >
                        <option value="">Inget specifikt projekt</option>
                        {codingProjects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                        {codingProjectId &&
                        !codingProjects.some((p) => p.id === codingProjectId) &&
                        placement?.codingProjectTitle ? (
                          <option value={codingProjectId}>
                            {placement.codingProjectTitle}
                          </option>
                        ) : null}
                        <option value="__new__">+ Nytt projekt</option>
                      </select>
                    </>
                  )}
                </div>
              ) : null}
              {isCoding && done && placement?.codingProjectTitle ? (
                <p className={styles.planReadout}>
                  <span className={styles.planReadoutLabel}>Projekt</span>
                  {placement.codingProjectTitle}
                </p>
              ) : null}
              {isHomeProject ? (
                <MusicActivityTodos
                  kind="home"
                  todos={task.homeTodos}
                  placementId={placement?.id}
                  mode="complete"
                  checkedIds={checkedTodoIds}
                  onCheckedIdsChange={setCheckedTodoIds}
                  disabled={pending}
                />
              ) : null}
              {isCoding ? (
                <MusicActivityTodos
                  kind="dev"
                  todos={task.codingTodos}
                  placementId={placement?.id}
                  mode="complete"
                  checkedIds={checkedTodoIds}
                  onCheckedIdsChange={setCheckedTodoIds}
                  disabled={pending}
                />
              ) : null}
              <Input
                label={
                  isRing
                    ? "Vad pratade ni om? (valfritt)"
                    : isGame
                      ? "Hur gick sessionen?"
                      : "Vad gjorde du?"
                }
                value={taskNote}
                onChange={(e) => setTaskNote(e.target.value)}
                placeholder={
                  isRing
                    ? "t.ex. hur det är, vad ni gick igenom"
                    : isCoding
                    ? "t.ex. Byggde UI, eller jobbade i flera projekt"
                    : isGame
                      ? "t.ex. kampanj, vad som hände, vilka som spelade"
                      : "Anteckna resultatet"
                }
                maxLength={500}
                disabled={pending}
              />
            </>
          ) : null}
          {task.completionKind === "simple" ||
          task.completionKind === "note" ||
          task.completionKind === "shop" ||
          task.completionKind === "expense" ||
          task.completionKind === "laundry" ? (
            <Input
              label="Kommentar (valfritt)"
              value={taskNote}
              onChange={(e) => setTaskNote(e.target.value)}
              placeholder="Skriv en kommentar"
              maxLength={500}
              disabled={pending}
            />
          ) : null}
          {task.completionKind === "laundry" &&
          !isLaundryBookingDone &&
          !(showLaundryMode && laundryMode === "book") ? (
            <Input
              label="Antal tvättar"
              type="number"
              inputMode="numeric"
              value={laundryLoads}
              onChange={(e) => setLaundryLoads(e.target.value)}
              placeholder="t.ex. 2"
              disabled={pending}
            />
          ) : null}
          {task.completionKind === "music" ? (
            <>
              {!done ? (
                <MusicActivityFields
                  activity={musicActivity}
                  onActivityChange={setMusicActivity}
                  band={band}
                  onBandChange={setBand}
                  disabled={pending}
                />
              ) : null}
              <MusicActivityTodos
                activity={musicActivity}
                todos={task.musicTodos}
                placementId={placement?.id}
                mode="complete"
                checkedIds={checkedTodoIds}
                onCheckedIdsChange={setCheckedTodoIds}
                disabled={pending}
              />
              {!done &&
              (musicActivityCreatesGig(musicActivity) ||
                musicActivityCreatesLiveEvent(musicActivity)) ? (
                <>
                  <Input
                    label="Titel"
                    value={musicTitle}
                    onChange={(e) => setMusicTitle(e.target.value)}
                    placeholder={
                      musicActivityCreatesGig(musicActivity)
                        ? "t.ex. Ekenäsfestivalen, Kvarteret"
                        : "t.ex. Artist / band på scen"
                    }
                    maxLength={120}
                    disabled={pending}
                  />
                  <Input
                    label="Plats (valfritt)"
                    value={musicPlace}
                    onChange={(e) => setMusicPlace(e.target.value)}
                    placeholder={
                      musicActivityCreatesGig(musicActivity)
                        ? "t.ex. Debaser, Malmö"
                        : "t.ex. Annexet, Stockholm"
                    }
                    maxLength={120}
                    disabled={pending}
                  />
                  <Input
                    label="Kommentar (valfritt)"
                    value={taskNote}
                    onChange={(e) => setTaskNote(e.target.value)}
                    placeholder={
                      musicActivityCreatesGig(musicActivity)
                        ? "t.ex. Bra publik, lite nervös i början"
                        : "t.ex. Fantastisk stämning, bra setlista!"
                    }
                    maxLength={280}
                    disabled={pending}
                  />
                  <label className={styles.ratingField}>
                    <span className={styles.ratingLabel}>Betyg</span>
                    <select
                      className={styles.ratingSelect}
                      value={musicRating}
                      onChange={(e) => setMusicRating(e.target.value)}
                      disabled={pending}
                    >
                      <option value="">–</option>
                      {Array.from(
                        { length: GIG_RATING_MAX - GIG_RATING_MIN + 1 },
                        (_, i) => GIG_RATING_MIN + i,
                      ).map((n) => (
                        <option key={n} value={n}>
                          {n}/10
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : null}
              {done && isLoggedMusicEvent ? (
                <Input
                  label="Titel"
                  value={musicTitle}
                  onChange={(e) => setMusicTitle(e.target.value)}
                  placeholder="Titel"
                  maxLength={120}
                  disabled={pending}
                />
              ) : null}
              {(done && !isLoggedMusicEvent) ||
              (!done &&
                !musicActivityCreatesGig(musicActivity) &&
                !musicActivityCreatesLiveEvent(musicActivity)) ? (
                <Input
                  label="Kommentar (valfritt)"
                  value={taskNote}
                  onChange={(e) => setTaskNote(e.target.value)}
                  placeholder="Vad gjorde du?"
                  maxLength={500}
                  disabled={pending}
                />
              ) : null}
            </>
          ) : null}
          {!done ? (
            <Button
              type="button"
              variant="primary"
              size="md"
              fullWidth
              loading={pending && busy}
              disabled={
                pending ||
                ((task.completionKind === "shop" ||
                  task.completionKind === "expense") &&
                  spendKind == null) ||
                (isRing && callPerson == null) ||
                (isCoding && codingActivity == null) ||
                (isGame && !gameSessionReady(gameDraft)) ||
                (showLaundryMode &&
                  laundryMode === "book" &&
                  (!laundryBookDate || !laundryBookTime))
              }
              onClick={complete}
            >
              {showLaundryMode && laundryMode === "book"
                ? "Boka tvätt"
                : "Markera klart"}
            </Button>
          ) : (
            <>
              {completionDirty ? (
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  fullWidth
                  loading={pending && busy}
                  disabled={pending}
                  onClick={saveCompletion}
                >
                  Spara
                </Button>
              ) : null}
              <button
                type="button"
                className={styles.undoBtn}
                onClick={uncomplete}
                disabled={pending}
              >
                Ångra klarmarkering
              </button>
            </>
          )}

          {categories.length > 0 ? (
            <label className={styles.categoryField}>
              <span className={styles.categoryFieldLabel}>Kategori</span>
              <select
                className={styles.categorySelect}
                value={task.categoryId ?? ""}
                disabled={pending}
                onChange={(e) => changeCategory(e.target.value)}
                aria-label={`Kategori för ${task.title}`}
              >
                <option value="">Ingen kategori</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon} {c.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {localDate ? (
            <button
              type="button"
              className={styles.undoBtn}
              onClick={() => reschedule("remove")}
              disabled={pending}
            >
              Ta bort från dagen
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

interface OnHoldSectionProps {
  tasks: WeeklyTaskForWeek[];
  weekStart: string;
  categories: TaskCategory[];
  onDone: () => void;
}

export function WeeklyOnHoldSection({
  tasks,
  weekStart,
  categories,
  onDone,
}: OnHoldSectionProps) {
  if (tasks.length === 0) return null;

  return (
    <section className={styles.onHoldSection}>
      <header className={styles.onHoldHeader}>
        <div>
          <h3 className={styles.onHoldTitle}>På paus</h3>
          <p className={styles.onHoldSub}>Engångsuppgifter som väntar</p>
        </div>
        <span className={styles.onHoldCount}>{tasks.length}</span>
      </header>
      <ul className={styles.onHoldList}>
        {tasks.map((task) => (
          <WeeklyOnHoldTaskRow
            key={task.id}
            task={task}
            weekStart={weekStart}
            category={taskCategory(task, categories)}
            onDone={onDone}
          />
        ))}
      </ul>
    </section>
  );
}

interface OnHoldTaskRowProps {
  task: WeeklyTaskForWeek;
  weekStart: string;
  category: ReturnType<typeof taskCategory>;
  onDone: () => void;
}

function WeeklyOnHoldTaskRow({
  task,
  weekStart,
  category,
  onDone,
}: OnHoldTaskRowProps) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const placeFromHold = (value: string) => {
    if (!value) return;
    setError(null);
    startTransition(async () => {
      const res =
        value === "resume"
          ? await setWeeklyTaskOnHoldAction({
              taskId: task.id,
              weekStart,
              onHold: false,
            })
          : await placeWeeklyTaskAction({
              taskId: task.id,
              weekStart,
              weekday: Number(value) as Weekday,
            });
      if (!res.ok) setError(res.error ?? "Kunde inte uppdatera.");
      onDone();
    });
  };

  const removeFromHold = () => {
    if (
      !window.confirm(
        `Ta bort “${task.title}”? Den försvinner från den här veckan.`,
      )
    ) {
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await archiveWeeklyTaskAction(task.id);
      if (!res.ok) setError(res.error ?? "Kunde inte ta bort.");
      onDone();
    });
  };

  return (
    <li className={styles.onHoldRow}>
      <span
        className={styles.taskIcon}
        aria-hidden
        style={{ borderColor: task.accent }}
      >
        {task.icon}
      </span>
      <span className={styles.onHoldMeta}>
        <span className={styles.taskTitle}>
          {task.title}
          <span className={styles.oneOffBadge}>Engång</span>
        </span>
        {category ? (
          <ActivityCategoryBadge
            icon={category.icon}
            label={category.label}
            accent={category.accent}
          />
        ) : null}
        {error ? <span className={styles.error}>{error}</span> : null}
      </span>
      <select
        className={styles.onHoldSelect}
        value=""
        disabled={pending}
        onChange={(e) => placeFromHold(e.target.value)}
        aria-label={`Placera ${task.title} på en dag`}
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
        aria-label={`Ta bort ${task.title}`}
        title="Ta bort"
      >
        ×
      </button>
    </li>
  );
}

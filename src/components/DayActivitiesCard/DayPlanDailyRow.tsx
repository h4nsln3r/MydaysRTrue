"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  clearMealAction,
  clearSnackAction,
  saveDailyActivityAction,
  saveMealAction,
  saveMealPlanAction,
  saveSnackAction,
  setHabitStatusAction,
} from "@/app/(app)/actions";
import {
  skipDayPlanItemAction,
  unskipDayPlanItemAction,
} from "@/app/(app)/day-plan-actions";
import { isSkippableDayPlanKey } from "@/lib/day-plan-skips";
import {
  clearIntakeAction,
  saveIntakeAction,
} from "@/app/(app)/intake-actions";
import {
  logWorkEndAction,
  logWorkStartAction,
  updateWorkNotesAction,
} from "@/app/(app)/work-actions";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import {
  mealCookedByDisplay,
  mealHasCookingMeta,
  type MealKey,
  type MealRestaurant,
  type MealBoxStockItem,
  type SnackSlot,
} from "@/lib/habits";
import {
  MealCookingMetaFields,
  initialMealCookingMeta,
  validateMealCookingMeta,
} from "@/components/MealCookingMeta/MealCookingMetaFields";
import { listSavedFoodsAction } from "@/app/(app)/food-actions";
import { SavedShakePicker } from "@/components/FoodMacroAssist/FoodMacroAssist";
import { FoodMacroFields, MealLogExtras } from "@/components/MealLogExtras/MealLogExtras";
import {
  foodDrinkSummary,
  foodMacroInput,
  foodMacroLabel,
  foodRatingLabel,
  parseFoodDrink,
  parseFoodMacros,
  parseFoodRating,
} from "@/lib/meal-log";
import { formatInteger } from "@/lib/format";
import { shareOfBatch, type SavedFood } from "@/lib/saved-foods";
import type { DayPlanItem } from "@/lib/day-plan";
import {
  dayPlanItemAccent,
  dayPlanItemIcon,
  dayPlanItemLabel,
} from "@/lib/day-plan";
import { PlanCadenceBadge, type PlanCadence } from "@/components/PlanCadenceBadge/PlanCadenceBadge";
import {
  INTAKE_DESCRIPTION_LABEL,
  INTAKE_DESCRIPTION_PLACEHOLDER,
  INTAKE_HAS_WATER,
  INTAKE_REQUIRES_DESCRIPTION,
  intakeMacroFoodKind,
  intakeTracksMacros,
  type IntakeKind,
} from "@/lib/intake";
import { formatTime } from "@/lib/date";
import { SHAKE_RECIPE_INGREDIENTS } from "@/lib/shake-recipe";
import {
  parseShakeQuantity,
  SHAKE_QUANTITY_MAX,
  SHAKE_QUANTITY_MIN,
  shakeScheduleHint,
} from "@/lib/shake-schedule";
import {
  WORK_KINDS,
  WORK_KIND_FULL_LABEL,
  WORK_KIND_ICON,
  type WorkKind,
} from "@/lib/work";
import { formatMl } from "@/lib/water";
import styles from "@/components/WeeklyTasksDayCard/WeeklyTasksDayCard.module.scss";
import type { PlanSortableProps } from "./usePlanSortable";

function sortableShellProps(props: PlanSortableProps) {
  return {
    dragHandle: props.dragHandle,
    sortableRef: props.sortableRef,
    sortableStyle: props.sortableStyle,
  };
}

const PlanSkipContext = createContext<{
  date: string;
  onError: (msg: string | null) => void;
  onPendingKey: (active: boolean) => void;
  onDone: () => void;
} | null>(null);

interface DailyRowProps extends PlanSortableProps {
  item: DayPlanItem;
  date: string;
  savedRestaurants?: MealRestaurant[];
  mealBoxStock?: MealBoxStockItem[];
  expanded: boolean;
  busy: boolean;
  pending: boolean;
  onToggleExpand: () => void;
  onError: (msg: string | null) => void;
  onPendingKey: (active: boolean) => void;
  onDone: () => void;
  planningMode?: boolean;
}

export function DayPlanDailyRow(props: DailyRowProps) {
  const skipApi = {
    date: props.date,
    onError: props.onError,
    onPendingKey: props.onPendingKey,
    onDone: props.onDone,
  };
  return (
    <PlanSkipContext.Provider value={skipApi}>
      <DayPlanDailyRowInner {...props} />
    </PlanSkipContext.Provider>
  );
}

function DayPlanDailyRowInner(props: DailyRowProps) {
  switch (props.item.kind) {
    case "meal":
      return <MealPlanRow {...props} item={props.item} />;
    case "snack":
      return <SnackPlanRow {...props} item={props.item} />;
    case "intake":
      return <IntakePlanRow {...props} item={props.item} />;
    case "habit":
      return <HabitPlanRow {...props} item={props.item} />;
    case "work_start":
    case "work_end":
      return <WorkPlanRow {...props} item={props.item} />;
    case "steps":
      return <StepsPlanRow {...props} item={props.item} />;
    case "activity_hours":
      return <ActivityPlanRow {...props} item={props.item} />;
    case "media":
      return null;
    default:
      return null;
  }
}

function PlanSkipActions({
  item,
  done,
  pending,
}: {
  item: DayPlanItem;
  done: boolean;
  pending: boolean;
}) {
  const skipApi = useContext(PlanSkipContext);
  const [, startTransition] = useTransition();
  if (!skipApi || done || !isSkippableDayPlanKey(item.itemKey)) return null;

  const run = (skipped: boolean) => {
    skipApi.onError(null);
    skipApi.onPendingKey(true);
    startTransition(async () => {
      const res = skipped
        ? await unskipDayPlanItemAction({
            localDate: skipApi.date,
            itemKey: item.itemKey,
          })
        : await skipDayPlanItemAction({
            localDate: skipApi.date,
            itemKey: item.itemKey,
          });
      if (!res.ok) {
        skipApi.onError(res.error ?? "Kunde inte uppdatera.");
      }
      skipApi.onPendingKey(false);
      skipApi.onDone();
    });
  };

  return (
    <button
      type="button"
      className={styles.undoBtn}
      onClick={() => run(item.skipped)}
      disabled={pending}
    >
      {item.skipped ? "Ångra strykning" : "Stryk"}
    </button>
  );
}

interface ShellProps extends PlanSortableProps {
  item: DayPlanItem;
  done: boolean;
  detail: string | null;
  cadence?: PlanCadence;
  expanded: boolean;
  busy: boolean;
  pending: boolean;
  onToggleExpand: () => void;
  planningMode?: boolean;
  /** Open the row on a future day, for planning fields only. */
  expandInPlanning?: boolean;
  /** Pinned in the top-left corner while the row is collapsed. */
  titleExtra?: ReactNode;
  children?: ReactNode;
}

function PlanRowShell({
  item,
  done,
  detail,
  cadence = "daily",
  expanded,
  busy,
  pending,
  onToggleExpand,
  planningMode = false,
  expandInPlanning = false,
  titleExtra,
  dragHandle,
  sortableRef,
  sortableStyle,
  children,
}: ShellProps) {
  const skipped = item.skipped && !done;
  const locked =
    planningMode && !expandInPlanning && !isSkippableDayPlanKey(item.itemKey);
  const accent = dayPlanItemAccent(item);
  const icon = dayPlanItemIcon(item);
  const label = dayPlanItemLabel(item);
  const shownDetail = skipped ? (detail ?? "Struken") : detail;

  return (
    <li
      ref={sortableRef}
      style={sortableStyle}
      className={[
        styles.task,
        styles.taskDraggable,
        done ? styles.taskDone : "",
        skipped ? styles.taskSkipped : "",
        busy ? styles.taskBusy : "",
        !expanded && titleExtra ? styles.taskWithCookMark : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <PlanCadenceBadge cadence={cadence} done={done} corner />
      {!expanded && titleExtra ? titleExtra : null}
      {dragHandle}
      <span className={styles.taskIcon} aria-hidden style={{ borderColor: accent }}>
        {icon}
      </span>
      <button
        type="button"
        className={[
          styles.checkBtn,
          done ? styles.checkBtnDone : "",
          skipped ? styles.checkBtnSkipped : "",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-label={locked ? undefined : done ? "Klart" : skipped ? "Struken" : "Logga"}
        onClick={locked ? undefined : onToggleExpand}
        disabled={pending || locked}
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
        ) : skipped ? (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M6 6l12 12M18 6 6 18"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <span aria-hidden />
        )}
      </button>

      <button
        type="button"
        className={styles.taskBody}
        onClick={locked ? undefined : onToggleExpand}
        aria-expanded={locked ? undefined : expanded}
        disabled={pending || locked}
      >
        <span className={styles.taskMeta}>
          <span className={styles.taskTitle}>{label}</span>
          {shownDetail ? <span className={styles.taskDetail}>{shownDetail}</span> : null}
        </span>
        {locked ? null : (
          <span
            className={[styles.chevron, expanded ? styles.chevronUp : ""]
              .filter(Boolean)
              .join(" ")}
            aria-hidden
          >
            ▾
          </span>
        )}
      </button>

      {!locked && expanded ? (
        <div className={styles.taskActions}>
          {children}
          <PlanSkipActions item={item} done={done} pending={pending} />
        </div>
      ) : null}
    </li>
  );
}

function MealPlanNote({
  meal,
  date,
  note,
  cooksSelf,
  pending,
  onCooksSelfChange,
  onError,
  onPendingKey,
}: {
  meal: MealKey;
  date: string;
  note: string;
  cooksSelf: boolean;
  pending: boolean;
  onCooksSelfChange: (next: boolean) => void;
  onError: (msg: string | null) => void;
  onPendingKey: (active: boolean) => void;
}) {
  const router = useRouter();
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(note);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!editingNote) setNoteDraft(note);
  }, [editingNote, note]);

  const save = (next: { note: string; cooksSelf: boolean }) => {
    setError(null);
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = await saveMealPlanAction({
        meal,
        localDate: date,
        note: next.note,
        cooksSelf: next.cooksSelf,
      });
      onPendingKey(false);
      if (!res.ok) {
        const message = res.error ?? "Kunde inte spara anteckningen.";
        setError(message);
        onError(message);
        return;
      }
      setEditingNote(false);
      router.refresh();
    });
  };

  const startEdit = () => {
    setNoteDraft(note);
    setError(null);
    setEditingNote(true);
  };

  return (
    <div className={styles.planReadout}>
      <div className={styles.planReadoutHead}>
        <span className={styles.planReadoutLabel}>Anteckning</span>
        {!editingNote ? (
          <button
            type="button"
            className={styles.notePencil}
            onClick={startEdit}
            disabled={pending}
            aria-label="Redigera anteckning"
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
            save({ note: noteDraft, cooksSelf });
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
            placeholder="t.ex. kycklinggryta, tina i tid"
            aria-label="Anteckning"
          />
          {error ? <p className={styles.error}>{error}</p> : null}
          <div className={styles.noteEditActions}>
            <button
              type="button"
              className={styles.noteEditCancel}
              onClick={() => {
                setNoteDraft(note);
                setError(null);
                setEditingNote(false);
              }}
              disabled={pending}
            >
              Avbryt
            </button>
            <button
              type="submit"
              className={styles.noteEditSave}
              disabled={pending || noteDraft.trim() === note}
            >
              Spara
            </button>
          </div>
        </form>
      ) : note ? (
        note
      ) : (
        <button
          type="button"
          className={styles.planNoteEmpty}
          onClick={startEdit}
          disabled={pending}
        >
          Skriv en anteckning
        </button>
      )}
      {!editingNote && error ? <p className={styles.error}>{error}</p> : null}
      <div>
        <button
          type="button"
          className={[
            styles.cookSelfBtn,
            cooksSelf ? styles.cookSelfBtnOn : "",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-pressed={cooksSelf}
          disabled={pending}
          onClick={() => {
            const next = !cooksSelf;
            onCooksSelfChange(next);
            save({ note: editingNote ? noteDraft : note, cooksSelf: next });
          }}
        >
          Jag lagar
        </button>
      </div>
    </div>
  );
}

function MealPlanRow(
  props: DailyRowProps & { item: Extract<DayPlanItem, { kind: "meal" }> },
) {
  const {
    item,
    date,
    savedRestaurants = [],
    mealBoxStock = [],
    expanded,
    busy,
    pending,
    onToggleExpand,
    onError,
    onPendingKey,
    onDone,
  } = props;
  const entry = item.entry;
  const done = Boolean(entry);
  const [description, setDescription] = useState(entry?.description ?? "");
  const [waterMl, setWaterMl] = useState(
    entry?.waterMl ? String(entry.waterMl) : "",
  );
  const [drinkNote, setDrinkNote] = useState(entry?.drinkNote ?? "");
  const [rating, setRating] = useState(
    entry?.rating != null ? String(entry.rating) : "",
  );
  const [calories, setCalories] = useState(foodMacroInput(entry?.calories));
  const [protein, setProtein] = useState(foodMacroInput(entry?.proteinG));
  const [cookingMeta, setCookingMeta] = useState(() => {
    const next = initialMealCookingMeta(entry);
    if (!entry && item.plan?.cooksSelf && mealHasCookingMeta(item.meal)) {
      next.cookedBy = "self";
    }
    return next;
  });
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const entrySyncKey = [
    entry?.id ?? "",
    entry?.description ?? "",
    entry?.waterMl ?? "",
    entry?.drinkNote ?? "",
    entry?.rating ?? "",
    entry?.calories ?? "",
    entry?.proteinG ?? "",
    entry?.cookedBy ?? "",
    entry?.restaurantId ?? "",
    entry?.restaurantName ?? "",
    entry?.cookedByName ?? "",
    entry?.mealBoxes ?? "",
    entry?.fromMealBox ? "1" : "0",
    entry?.mealBoxStockId ?? "",
  ].join("|");

  useEffect(() => {
    setDescription(entry?.description ?? "");
    setWaterMl(entry?.waterMl ? String(entry.waterMl) : "");
    setDrinkNote(entry?.drinkNote ?? "");
    setRating(entry?.rating != null ? String(entry.rating) : "");
    setCalories(foodMacroInput(entry?.calories));
    setProtein(foodMacroInput(entry?.proteinG));
    const next = initialMealCookingMeta(entry);
    if (!entry && item.plan?.cooksSelf && mealHasCookingMeta(item.meal)) {
      next.cookedBy = "self";
    }
    setCookingMeta(next);
    // Keyed on the logged meal, so saving the plan note does not wipe a draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entrySyncKey]);

  const showCookingMeta = mealHasCookingMeta(item.meal);
  const eatingMealBox = showCookingMeta && cookingMeta.cookedBy === "meal_box";

  const planNote = item.plan?.note?.trim() ?? "";
  const cooksSelf = item.plan?.cooksSelf ?? false;
  const detail = entry
    ? [
        entry.description,
        mealCookedByDisplay(
          entry.cookedBy,
          entry.restaurantName,
          entry.cookedByName,
        ),
        foodDrinkSummary(entry.waterMl, entry.drinkNote),
        foodRatingLabel(entry.rating),
        foodMacroLabel(entry.calories, entry.proteinG),
        planNote && planNote !== entry.description.trim() ? planNote : null,
      ]
        .filter(Boolean)
        .join(" · ") || null
    : planNote || null;

  const save = () => {
    onError(null);
    const drink = parseFoodDrink(waterMl, drinkNote);
    if (!drink.ok) {
      setError(drink.error);
      return;
    }
    const foodRating = parseFoodRating(rating);
    if (!foodRating.ok) {
      setError(foodRating.error);
      return;
    }
    const macros = parseFoodMacros(calories, protein);
    if (!macros.ok) {
      setError(macros.error);
      return;
    }
    const cookingResult = showCookingMeta
      ? validateMealCookingMeta(cookingMeta)
      : {
          ok: true as const,
          mealBoxes: null,
          mealBoxStockId: null,
          descriptionFromStock: null,
        };
    if (!cookingResult.ok) {
      setError(cookingResult.error);
      return;
    }
    if (!eatingMealBox && !description.trim()) {
      setError("Skriv vad du åt.");
      return;
    }

    const stockItem =
      eatingMealBox && cookingResult.mealBoxStockId
        ? mealBoxStock.find((s) => s.id === cookingResult.mealBoxStockId)
        : null;

    onPendingKey(true);
    startTransition(async () => {
      const res = await saveMealAction({
        meal: item.meal,
        localDate: date,
        description: stockItem?.description ?? description,
        waterMl: drink.waterMl,
        drinkNote: drink.drinkNote,
        rating: foodRating.rating,
        calories: macros.calories,
        proteinG: macros.proteinG,
        cookedBy: showCookingMeta ? cookingMeta.cookedBy : null,
        mealBoxes: cookingResult.mealBoxes,
        mealBoxStockId: cookingResult.mealBoxStockId,
        restaurantId:
          showCookingMeta && cookingMeta.cookedBy === "restaurant"
            ? cookingMeta.restaurantId
            : null,
        restaurantName:
          showCookingMeta && cookingMeta.cookedBy === "restaurant"
            ? cookingMeta.restaurantName
            : null,
        cookedByName:
          showCookingMeta && cookingMeta.cookedBy === "other"
            ? cookingMeta.cookedByName
            : null,
      });
      if (!res.ok) {
        onError(res.error ?? "Kunde inte spara.");
        setError(res.error ?? "Kunde inte spara.");
      }
      onPendingKey(false);
      onDone();
    });
  };

  const clear = () => {
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = await clearMealAction({ meal: item.meal, localDate: date });
      if (!res.ok) onError(res.error ?? "Kunde inte ta bort.");
      onPendingKey(false);
      onDone();
    });
  };

  return (
    <PlanRowShell
      item={item}
      done={done}
      detail={detail}
      expanded={expanded}
      busy={busy}
      pending={pending}
      onToggleExpand={onToggleExpand}
      {...sortableShellProps(props)}
      planningMode={props.planningMode}
      expandInPlanning
      titleExtra={
        cooksSelf ? (
          <span className={styles.cookMark}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="M17 21a1 1 0 0 0 1-1v-5.35c0-.457.316-.844.727-1.041a4 4 0 0 0-2.134-7.589 5 5 0 0 0-9.186 0 4 4 0 0 0-2.134 7.588c.411.198.727.585.727 1.041V20a1 1 0 0 0 1 1Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M6 17h12"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            <span>I'm chef</span>
          </span>
        ) : null
      }
    >
      <MealPlanNote
        meal={item.meal}
        date={date}
        note={planNote}
        cooksSelf={cooksSelf}
        pending={pending}
        onError={onError}
        onPendingKey={onPendingKey}
        onCooksSelfChange={(next) => {
          if (next && !done && showCookingMeta && !cookingMeta.cookedBy) {
            setCookingMeta((meta) => ({ ...meta, cookedBy: "self" }));
          }
        }}
      />
      {error ? <p className={styles.error}>{error}</p> : null}
      {props.planningMode ? null : !done ? (
        <>
          <Input
            label="Vad åt du?"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="t.ex. yoghurt, banan, två skivor bröd"
            maxLength={280}
            autoFocus={!eatingMealBox}
            disabled={pending || eatingMealBox}
            hint={
              eatingMealBox
                ? "Fylls i automatiskt när du väljer matlåda nedan."
                : undefined
            }
          />
          {showCookingMeta ? (
            <MealCookingMetaFields
              layout="plan"
              meta={cookingMeta}
              savedRestaurants={savedRestaurants}
              mealBoxStock={mealBoxStock}
              pending={pending}
              onChange={setCookingMeta}
              onPickMealBox={setDescription}
            />
          ) : null}
          <MealLogExtras
            waterMl={waterMl}
            drinkNote={drinkNote}
            rating={rating}
            description={description}
            calories={calories}
            protein={protein}
            disabled={pending}
            resetKey={`${date}:${item.meal}:${entry?.id ?? "new"}`}
            onWaterMl={setWaterMl}
            onDrinkNote={setDrinkNote}
            onRating={setRating}
            onCalories={setCalories}
            onProtein={setProtein}
          />
          <Button
            type="button"
            variant="primary"
            size="md"
            fullWidth
            loading={pending && busy}
            disabled={pending || !description.trim()}
            onClick={save}
          >
            Markera äten
          </Button>
        </>
      ) : (
        <>
          <MealLogExtras
            waterMl={waterMl}
            drinkNote={drinkNote}
            rating={rating}
            description={description}
            calories={calories}
            protein={protein}
            disabled={pending}
            resetKey={`${date}:${item.meal}:${entry?.id ?? "new"}`}
            onWaterMl={setWaterMl}
            onDrinkNote={setDrinkNote}
            onRating={setRating}
            onCalories={setCalories}
            onProtein={setProtein}
          />
          {waterMl !== (entry?.waterMl ? String(entry.waterMl) : "") ||
          drinkNote !== (entry?.drinkNote ?? "") ||
          rating !== (entry?.rating != null ? String(entry.rating) : "") ||
          calories !== foodMacroInput(entry?.calories) ||
          protein !== foodMacroInput(entry?.proteinG) ? (
            <Button
              type="button"
              variant="outline"
              size="md"
              fullWidth
              loading={pending && busy}
              disabled={pending}
              onClick={save}
            >
              Spara
            </Button>
          ) : null}
          <button type="button" className={styles.undoBtn} onClick={clear} disabled={pending}>
            Ångra
          </button>
        </>
      )}
    </PlanRowShell>
  );
}

function SnackPlanRow(
  props: DailyRowProps & { item: Extract<DayPlanItem, { kind: "snack" }> },
) {
  const {
    item,
    date,
    expanded,
    busy,
    pending,
    onToggleExpand,
    onError,
    onPendingKey,
    onDone,
  } = props;
  const entry = item.entry;
  const done = Boolean(entry);
  const [description, setDescription] = useState(entry?.description ?? "");
  const [waterMl, setWaterMl] = useState(
    entry?.waterMl ? String(entry.waterMl) : "",
  );
  const [drinkNote, setDrinkNote] = useState(entry?.drinkNote ?? "");
  const [rating, setRating] = useState(
    entry?.rating != null ? String(entry.rating) : "",
  );
  const [calories, setCalories] = useState(foodMacroInput(entry?.calories));
  const [protein, setProtein] = useState(foodMacroInput(entry?.proteinG));
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    setDescription(entry?.description ?? "");
    setWaterMl(entry?.waterMl ? String(entry.waterMl) : "");
    setDrinkNote(entry?.drinkNote ?? "");
    setRating(entry?.rating != null ? String(entry.rating) : "");
    setCalories(foodMacroInput(entry?.calories));
    setProtein(foodMacroInput(entry?.proteinG));
  }, [entry]);

  const save = () => {
    onError(null);
    const drink = parseFoodDrink(waterMl, drinkNote);
    if (!drink.ok) {
      setError(drink.error);
      return;
    }
    const foodRating = parseFoodRating(rating);
    if (!foodRating.ok) {
      setError(foodRating.error);
      return;
    }
    const macros = parseFoodMacros(calories, protein);
    if (!macros.ok) {
      setError(macros.error);
      return;
    }
    onPendingKey(true);
    startTransition(async () => {
      const res = await saveSnackAction({
        slot: item.slot,
        localDate: date,
        description,
        waterMl: drink.waterMl,
        drinkNote: drink.drinkNote,
        rating: foodRating.rating,
        calories: macros.calories,
        proteinG: macros.proteinG,
      });
      if (!res.ok) {
        onError(res.error ?? "Kunde inte spara.");
        setError(res.error ?? "Kunde inte spara.");
      }
      onPendingKey(false);
      onDone();
    });
  };

  const clear = () => {
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = await clearSnackAction({ localDate: date, slot: item.slot });
      if (!res.ok) onError(res.error ?? "Kunde inte ta bort.");
      onPendingKey(false);
      onDone();
    });
  };

  return (
    <PlanRowShell
      item={item}
      done={done}
      detail={
        entry
          ? [
              entry.description,
              foodDrinkSummary(entry.waterMl, entry.drinkNote),
              foodRatingLabel(entry.rating),
              foodMacroLabel(entry.calories, entry.proteinG),
            ]
              .filter(Boolean)
              .join(" · ")
          : null
      }
      expanded={expanded}
      busy={busy}
      pending={pending}
      onToggleExpand={onToggleExpand}
      {...sortableShellProps(props)}
      planningMode={props.planningMode}
    >
      {error ? <p className={styles.error}>{error}</p> : null}
      <Input
        label="Vad innehöll mellanmålet?"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="t.ex. äpple och nötter"
        maxLength={280}
        autoFocus={!done}
        disabled={pending}
      />
      <MealLogExtras
        waterMl={waterMl}
        drinkNote={drinkNote}
        rating={rating}
        description={description}
        calories={calories}
        protein={protein}
        disabled={pending}
        resetKey={`${date}:snack:${item.slot}:${entry?.id ?? "new"}`}
        onWaterMl={setWaterMl}
        onDrinkNote={setDrinkNote}
        onRating={setRating}
        onCalories={setCalories}
        onProtein={setProtein}
      />
      {!done ? (
        <Button
          type="button"
          variant="primary"
          size="md"
          fullWidth
          loading={pending && busy}
          disabled={pending || !description.trim()}
          onClick={save}
        >
          Markera äten
        </Button>
      ) : (
        <>
          {description !== (entry?.description ?? "") ||
          waterMl !== (entry?.waterMl ? String(entry.waterMl) : "") ||
          drinkNote !== (entry?.drinkNote ?? "") ||
          rating !== (entry?.rating != null ? String(entry.rating) : "") ||
          calories !== foodMacroInput(entry?.calories) ||
          protein !== foodMacroInput(entry?.proteinG) ? (
            <Button
              type="button"
              variant="outline"
              size="md"
              fullWidth
              loading={pending && busy}
              disabled={pending || !description.trim()}
              onClick={save}
            >
              Spara
            </Button>
          ) : null}
          <button type="button" className={styles.undoBtn} onClick={clear} disabled={pending}>
            Ångra
          </button>
        </>
      )}
    </PlanRowShell>
  );
}

function IntakePlanRow(
  props: DailyRowProps & { item: Extract<DayPlanItem, { kind: "intake" }> },
) {
  const {
    item,
    date,
    expanded,
    busy,
    pending,
    onToggleExpand,
    onError,
    onPendingKey,
    onDone,
  } = props;
  const entry = item.entry;
  const kind = item.intakeKind;
  const done = Boolean(entry);
  const hasWater = INTAKE_HAS_WATER[kind];
  const requiresDescription = INTAKE_REQUIRES_DESCRIPTION[kind];
  const hasMacros = intakeTracksMacros(kind);
  const [description, setDescription] = useState(entry?.description ?? "");
  const [waterMl, setWaterMl] = useState(
    entry?.waterMl ? String(entry.waterMl) : "",
  );
  const [calories, setCalories] = useState(foodMacroInput(entry?.calories));
  const [protein, setProtein] = useState(foodMacroInput(entry?.proteinG));
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    setDescription(entry?.description ?? "");
    setWaterMl(entry?.waterMl ? String(entry.waterMl) : "");
    setCalories(foodMacroInput(entry?.calories));
    setProtein(foodMacroInput(entry?.proteinG));
  }, [entry]);

  const detail = entry
    ? [
        entry.description,
        entry.waterMl > 0 ? formatMl(entry.waterMl) : null,
        hasMacros ? foodMacroLabel(entry.calories, entry.proteinG) : null,
      ]
        .filter(Boolean)
        .join(" · ") || "Klart"
    : null;

  const save = () => {
    onError(null);
    let parsedWater = 0;
    if (hasWater) {
      parsedWater = waterMl.trim() === "" ? 0 : Number(waterMl);
      if (!Number.isFinite(parsedWater) || parsedWater < 0) {
        setError("Vattnet måste vara ett positivt tal.");
        return;
      }
    }
    const macros = hasMacros
      ? parseFoodMacros(calories, protein)
      : { ok: true as const, calories: null, proteinG: null };
    if (!macros.ok) {
      setError(macros.error);
      return;
    }
    onPendingKey(true);
    startTransition(async () => {
      const res = await saveIntakeAction({
        kind,
        localDate: date,
        description,
        waterMl: hasWater ? Math.round(parsedWater) : 0,
        calories: macros.calories,
        proteinG: macros.proteinG,
      });
      if (!res.ok) {
        onError(res.error ?? "Kunde inte spara.");
        setError(res.error ?? "Kunde inte spara.");
      }
      onPendingKey(false);
      onDone();
    });
  };

  const clear = () => {
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = await clearIntakeAction({ kind, localDate: date });
      if (!res.ok) onError(res.error ?? "Kunde inte ta bort.");
      onPendingKey(false);
      onDone();
    });
  };

  return (
    <PlanRowShell
      item={item}
      done={done}
      detail={detail}
      expanded={expanded}
      busy={busy}
      pending={pending}
      onToggleExpand={onToggleExpand}
      {...sortableShellProps(props)}
      planningMode={props.planningMode}
    >
      {error ? <p className={styles.error}>{error}</p> : null}
      {kind === "shake" ? (
        <SavedShakePicker
          localDate={date}
          disabled={pending}
          selectedName={description}
          onPick={(picked) => {
            setDescription(picked.name);
            setCalories(picked.calories);
            setProtein(picked.protein);
          }}
        />
      ) : null}
      <Input
        label={INTAKE_DESCRIPTION_LABEL[kind]}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder={INTAKE_DESCRIPTION_PLACEHOLDER[kind]}
        maxLength={280}
        autoFocus={!done}
        required={requiresDescription}
        disabled={pending}
      />
      {hasWater ? (
        <Input
          label="Vatten (valfritt)"
          type="number"
          min={0}
          max={5000}
          step={50}
          value={waterMl}
          onChange={(e) => setWaterMl(e.target.value)}
          placeholder="0"
          suffix="ml"
          disabled={pending}
        />
      ) : null}
      {hasMacros ? (
        <FoodMacroFields
          description={description}
          foodKind={intakeMacroFoodKind(kind)}
          localDate={date}
          onDescription={setDescription}
          calories={calories}
          protein={protein}
          disabled={pending}
          resetKey={`${date}:${kind}:${entry?.id ?? "new"}`}
          onCalories={setCalories}
          onProtein={setProtein}
        />
      ) : null}
      {!done ? (
        <Button
          type="button"
          variant="primary"
          size="md"
          fullWidth
          loading={pending && busy}
          disabled={
            pending || (requiresDescription && !description.trim())
          }
          onClick={save}
        >
          Markera klart
        </Button>
      ) : (
        <>
          {description !== (entry?.description ?? "") ||
          (hasWater &&
            waterMl !== (entry?.waterMl ? String(entry.waterMl) : "")) ||
          (hasMacros &&
            (calories !== foodMacroInput(entry?.calories) ||
              protein !== foodMacroInput(entry?.proteinG))) ? (
            <Button
              type="button"
              variant="outline"
              size="md"
              fullWidth
              loading={pending && busy}
              disabled={
                pending || (requiresDescription && !description.trim())
              }
              onClick={save}
            >
              Spara
            </Button>
          ) : null}
          <button type="button" className={styles.undoBtn} onClick={clear} disabled={pending}>
            Ångra
          </button>
        </>
      )}
    </PlanRowShell>
  );
}

function HabitPlanRow(
  props: DailyRowProps & { item: Extract<DayPlanItem, { kind: "habit" }> },
) {
  const {
    item,
    date,
    expanded,
    busy,
    pending,
    onToggleExpand,
    onError,
    onPendingKey,
    onDone,
  } = props;
  const isShake = item.habitKey === "gor_shake";
  const done = item.status === "yes";
  const [note, setNote] = useState(item.note ?? "");
  const [quantity, setQuantity] = useState(
    item.quantity != null ? String(item.quantity) : isShake ? "2" : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [shakeRecipes, setShakeRecipes] = useState<SavedFood[]>([]);
  const [, startTransition] = useTransition();

  useEffect(() => {
    setNote(item.note ?? "");
    setQuantity(
      item.quantity != null ? String(item.quantity) : isShake ? "2" : "",
    );
  }, [item.note, item.quantity, isShake]);

  useEffect(() => {
    if (!isShake) return;
    let cancelled = false;
    listSavedFoodsAction().then((res) => {
      if (cancelled || !res.ok) return;
      setShakeRecipes(res.foods.filter((food) => food.kind === "shake"));
    });
    return () => {
      cancelled = true;
    };
  }, [isShake]);

  const parsedQuantity = parseShakeQuantity(quantity);
  const otherBatches = item.shakeBatches.filter((b) => {
    if (b.madeOn === date) return false;
    if (item.shakeResetOn && b.madeOn < item.shakeResetOn) return false;
    return true;
  });
  const shakeHint =
    isShake && parsedQuantity != null
      ? shakeScheduleHint(
          { weekdays: item.weekdays, shakeResetOn: item.shakeResetOn },
          date,
          parsedQuantity,
          otherBatches,
        )
      : null;
  const portionHint =
    isShake && parsedQuantity != null
      ? shakeRecipes
          .map((recipe) => {
            const label = foodMacroLabel(
              shareOfBatch(recipe.calories, parsedQuantity),
              shareOfBatch(recipe.proteinG, parsedQuantity),
            );
            return label ? `${recipe.name}: ${label} per shake` : null;
          })
          .filter(Boolean)
          .join(" · ")
      : "";
  const detail = [
    isShake && item.quantity != null ? `${item.quantity} st` : null,
    item.note?.trim() || null,
  ]
    .filter(Boolean)
    .join(" · ");

  const save = () => {
    if (isShake && parsedQuantity == null) {
      setError("Ange hur många shakes du gjorde (1–14).");
      return;
    }
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = await setHabitStatusAction({
        habitId: item.id,
        localDate: date,
        status: "yes",
        note: note.trim() || null,
        quantity: isShake ? parsedQuantity : null,
      });
      if (!res.ok) {
        onError(res.error ?? "Kunde inte spara.");
        setError(res.error ?? "Kunde inte spara.");
      }
      onPendingKey(false);
      onDone();
    });
  };

  const clear = () => {
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = await setHabitStatusAction({
        habitId: item.id,
        localDate: date,
        status: null,
      });
      if (!res.ok) onError(res.error ?? "Kunde inte ta bort.");
      onPendingKey(false);
      onDone();
    });
  };

  return (
    <PlanRowShell
      item={item}
      done={done}
      detail={detail}
      cadence="daily"
      expanded={expanded}
      busy={busy}
      pending={pending}
      onToggleExpand={onToggleExpand}
      {...sortableShellProps(props)}
      planningMode={props.planningMode}
    >
      {error ? <p className={styles.error}>{error}</p> : null}
      {item.habitKey === "gor_shake" ? (
        <details className={styles.recipe}>
          <summary className={styles.recipeSummary}>Recept</summary>
          <ul className={styles.recipeList}>
            {SHAKE_RECIPE_INGREDIENTS.map((ingredient) => (
              <li key={ingredient}>{ingredient}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {isShake ? (
        <Input
          label="Antal shakes"
          type="number"
          inputMode="numeric"
          min={SHAKE_QUANTITY_MIN}
          max={SHAKE_QUANTITY_MAX}
          step={1}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          hint={
            [
              portionHint || null,
              shakeHint ??
                "En shake per dryckesdag. Receptet delas på det här antalet när du dricker en.",
            ]
              .filter(Boolean)
              .join(" ")
          }
          autoFocus={!done}
          disabled={pending}
        />
      ) : null}
      <Input
        label="Kommentar (valfritt)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={
          isShake
            ? "t.ex. vanilj"
            : "t.ex. plockade undan i vardagsrummet"
        }
        maxLength={280}
        autoFocus={!done && !isShake}
        disabled={pending}
      />
      {!done ? (
        <Button
          type="button"
          variant="primary"
          size="md"
          fullWidth
          loading={pending && busy}
          disabled={pending || (isShake && parsedQuantity == null)}
          onClick={save}
        >
          Markera klart
        </Button>
      ) : (
        <>
          {note !== (item.note ?? "") ||
          (isShake && parsedQuantity !== item.quantity) ? (
            <Button
              type="button"
              variant="outline"
              size="md"
              fullWidth
              loading={pending && busy}
              disabled={pending || (isShake && parsedQuantity == null)}
              onClick={save}
            >
              Spara
            </Button>
          ) : null}
          <button type="button" className={styles.undoBtn} onClick={clear} disabled={pending}>
            Ångra
          </button>
        </>
      )}
    </PlanRowShell>
  );
}

function WorkPlanRow(
  props: DailyRowProps & {
    item: Extract<DayPlanItem, { kind: "work_start" | "work_end" }>;
  },
) {
  const {
    item,
    date,
    expanded,
    busy,
    pending,
    onToggleExpand,
    onError,
    onPendingKey,
    onDone,
  } = props;
  const isStart = item.kind === "work_start";
  const work = item.work;
  const done = isStart ? Boolean(work.startedAt) : Boolean(work.endedAt);
  const timestamp = isStart ? work.startedAt : work.endedAt;
  const [note, setNote] = useState(
    isStart ? (work.startNote ?? "") : (work.endNote ?? ""),
  );
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    setNote(isStart ? (work.startNote ?? "") : (work.endNote ?? ""));
  }, [isStart, work.startNote, work.endNote]);

  const logStart = (kind: WorkKind) => {
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = await logWorkStartAction({ localDate: date, kind, note });
      if (!res.ok) {
        onError(res.error ?? "Kunde inte spara.");
        setError(res.error ?? "Kunde inte spara.");
      }
      onPendingKey(false);
      onDone();
    });
  };

  const logEnd = () => {
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = await logWorkEndAction({ localDate: date, note });
      if (!res.ok) {
        onError(res.error ?? "Kunde inte spara.");
        setError(res.error ?? "Kunde inte spara.");
      }
      onPendingKey(false);
      onDone();
    });
  };

  const kindDetail = isStart && work.kind ? WORK_KIND_FULL_LABEL[work.kind] : null;
  const timeDetail = timestamp ? formatTime(timestamp) : null;
  const detail = [kindDetail, timeDetail].filter(Boolean).join(" · ") || null;
  const canLogEnd = !isStart && Boolean(work.startedAt) && !done;

  return (
    <PlanRowShell
      item={item}
      done={done}
      detail={detail}
      expanded={expanded}
      busy={busy}
      pending={pending}
      onToggleExpand={onToggleExpand}
      {...sortableShellProps(props)}
      planningMode={props.planningMode}
    >
      {error ? <p className={styles.error}>{error}</p> : null}
      {isStart && !done ? (
        <div className={styles.workKindGrid}>
          {WORK_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              className={styles.workKindBtn}
              disabled={pending}
              onClick={() => logStart(kind)}
            >
              <span className={styles.workKindIcon} aria-hidden>
                {WORK_KIND_ICON[kind]}
              </span>
              {WORK_KIND_FULL_LABEL[kind]}
            </button>
          ))}
        </div>
      ) : null}
      <Input
        label="Kommentar"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={isStart ? "valfritt" : "t.ex. det var lugnt idag"}
        maxLength={500}
        disabled={pending || (!isStart && !work.startedAt)}
      />
      {canLogEnd ? (
        <Button
          type="button"
          variant="primary"
          size="md"
          fullWidth
          loading={pending && busy}
          disabled={pending}
          onClick={logEnd}
        >
          Logga slut
        </Button>
      ) : null}
      {done &&
      note !==
        (isStart ? (work.startNote ?? "") : (work.endNote ?? "")) ? (
        <Button
          type="button"
          variant="outline"
          size="md"
          fullWidth
          loading={pending && busy}
          disabled={pending}
          onClick={() => {
            onError(null);
            onPendingKey(true);
            startTransition(async () => {
              const res = await updateWorkNotesAction({
                localDate: date,
                startNote: isStart ? note : work.startNote ?? "",
                endNote: isStart ? work.endNote ?? "" : note,
              });
              if (!res.ok) onError(res.error ?? "Kunde inte spara.");
              onPendingKey(false);
              onDone();
            });
          }}
        >
          Spara kommentar
        </Button>
      ) : null}
    </PlanRowShell>
  );
}

function StepsPlanRow(
  props: DailyRowProps & { item: Extract<DayPlanItem, { kind: "steps" }> },
) {
  const { item, date, expanded, busy, pending, onToggleExpand, onError, onPendingKey, onDone } =
    props;
  const done = item.steps != null;
  const [stepsVal, setStepsVal] = useState(
    item.steps != null ? String(item.steps) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    setStepsVal(item.steps != null ? String(item.steps) : "");
  }, [item.steps]);

  const detail =
    item.steps != null
      ? `${formatInteger(item.steps)} / ${formatInteger(item.stepsGoal)}`
      : null;

  const save = () => {
    const trimmed = stepsVal.trim();
    const next = trimmed === "" ? null : Math.round(Number(trimmed));
    if (next != null && (!Number.isFinite(next) || next < 0)) {
      setError("Ogiltigt antal steg.");
      return;
    }
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = await saveDailyActivityAction({
        localDate: date,
        steps: next,
      });
      if (!res.ok) {
        onError(res.error ?? "Kunde inte spara.");
        setError(res.error ?? "Kunde inte spara.");
      }
      onPendingKey(false);
      onDone();
    });
  };

  return (
    <PlanRowShell
      item={item}
      done={done}
      detail={detail}
      expanded={expanded}
      busy={busy}
      pending={pending}
      onToggleExpand={onToggleExpand}
      {...sortableShellProps(props)}
      planningMode={props.planningMode}
    >
      {error ? <p className={styles.error}>{error}</p> : null}
      <Input
        label="Antal steg idag"
        type="number"
        min={0}
        max={200000}
        step={100}
        value={stepsVal}
        onChange={(e) => setStepsVal(e.target.value)}
        placeholder={`T.ex. ${formatInteger(item.stepsGoal)}`}
        inputMode="numeric"
        disabled={pending}
      />
      <Button
        type="button"
        variant="primary"
        size="md"
        fullWidth
        loading={pending && busy}
        disabled={pending}
        onClick={save}
      >
        Spara steg
      </Button>
    </PlanRowShell>
  );
}

function ActivityPlanRow(
  props: DailyRowProps & {
    item: Extract<DayPlanItem, { kind: "activity_hours" }>;
  },
) {
  const { item, date, expanded, busy, pending, onToggleExpand, onError, onPendingKey, onDone } =
    props;
  const done = item.activityHours != null;
  const [hoursVal, setHoursVal] = useState(
    item.activityHours != null ? String(item.activityHours) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    setHoursVal(
      item.activityHours != null ? String(item.activityHours) : "",
    );
  }, [item.activityHours]);

  const detail =
    item.activityHours != null
      ? `${item.activityHours} / ${item.activityHoursGoal} tim`
      : null;

  const save = () => {
    const trimmed = hoursVal.trim();
    const next = trimmed === "" ? null : Math.round(Number(trimmed) * 10) / 10;
    if (next != null && (!Number.isFinite(next) || next < 0)) {
      setError("Ogiltigt antal timmar.");
      return;
    }
    onError(null);
    onPendingKey(true);
    startTransition(async () => {
      const res = await saveDailyActivityAction({
        localDate: date,
        activityHours: next,
      });
      if (!res.ok) {
        onError(res.error ?? "Kunde inte spara.");
        setError(res.error ?? "Kunde inte spara.");
      }
      onPendingKey(false);
      onDone();
    });
  };

  return (
    <PlanRowShell
      item={item}
      done={done}
      detail={detail}
      expanded={expanded}
      busy={busy}
      pending={pending}
      onToggleExpand={onToggleExpand}
      {...sortableShellProps(props)}
      planningMode={props.planningMode}
    >
      {error ? <p className={styles.error}>{error}</p> : null}
      <Input
        label="Aktiva timmar idag"
        type="number"
        min={0}
        max={24}
        step={0.5}
        value={hoursVal}
        onChange={(e) => setHoursVal(e.target.value)}
        placeholder={`T.ex. ${item.activityHoursGoal}`}
        inputMode="decimal"
        disabled={pending}
      />
      <Button
        type="button"
        variant="primary"
        size="md"
        fullWidth
        loading={pending && busy}
        disabled={pending}
        onClick={save}
      >
        Spara aktivitet
      </Button>
    </PlanRowShell>
  );
}

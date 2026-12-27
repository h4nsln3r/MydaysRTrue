"use client";

import { useState } from "react";
import { formatDayShort } from "@/lib/date";
import {
  MEAL_ICON,
  MEAL_ORDER,
  SNACK_ICON,
  SNACK_LABEL,
  SNACK_SLOTS,
  formatHabitPoints,
  goalExceeded,
  habitStatusPoints,
  mealCookedByDisplay,
  numericGoalStatus,
  statusOrMissedOnPastDay,
  type Habit,
  type HabitStatus,
  type MealEntry,
  type MealKey,
  type MealRestaurant,
  type SnackEntry,
  type SnackSlot,
} from "@/lib/habits";
import type { WeekHabitSummary } from "@/lib/habits.server";
import {
  INTAKE_ICON,
  INTAKE_LABEL,
  INTAKE_ORDER,
  applicableIntakeKinds,
  type IntakeKind,
} from "@/lib/intake";
import type { MoodKey } from "@/lib/mood";
import { MOBILE_GAME_STEPS } from "@/lib/mobile-games";
import { MOOD_ICON, MOOD_LABEL } from "@/lib/mood";
import { SMOKE_FREE_SUBSTANCES } from "@/lib/smoke-free";
import { dayFoodTotals, foodDrinkSummary, foodMacroLabel, foodRatingLabel } from "@/lib/meal-log";
import type { WeekMealsSummary } from "@/lib/meal-box.server";
import type { WeekMediaSummary } from "@/lib/media.server";
import type { WeekDay, WeekSummary } from "@/lib/water.server";
import { formatMl, waterDayStatus } from "@/lib/water";
import {
  parseDailyRowKey,
  type WeekProgressDailyRowKey,
} from "@/lib/week-progress-layout";
import { WeekMealLogDialog } from "./WeekMealLogDialog";
import { WeekMediaLogDialog } from "./WeekMediaLogDialog";
import { WeekMoodLogDialog } from "./WeekMoodLogDialog";
import { WeekStepsLogDialog } from "./WeekStepsLogDialog";
import {
  WeekActivityLogDialog,
  WeekFoodPickDialog,
  WeekHabitStatusLogDialog,
  WeekIntakeLogDialog,
  WeekMobileGamesLogDialog,
  WeekSmokeFreeLogDialog,
  WeekSnackLogDialog,
  WeekWaterLogDialog,
} from "./WeekDailyLogDialogs";
import styles from "./week-progress.module.scss";

const MEAL_LABEL_SV: Record<MealKey, string> = {
  breakfast: "Frukost",
  lunch: "Lunch",
  dinner: "Middag",
};

const HABIT_STATUS_LABEL: Record<HabitStatus | "empty", string> = {
  yes: "Ja",
  half: "Delvis",
  no: "Inte klarat",
  empty: "Ej ifylld",
};

function mealCellDetail(entry: MealEntry | null): string | undefined {
  if (!entry) return undefined;
  const name = entry.description.trim();
  return name || "Loggad";
}

function snackCellDetail(entry: SnackEntry | null): string | undefined {
  if (!entry) return undefined;
  const name = entry.description.trim();
  return name || "Loggad";
}

function formatMealHover(
  label: string,
  entry: MealEntry | null,
  isFuture: boolean,
): string {
  if (isFuture) return `${label}: Kommande`;
  if (!entry) return `${label}: Ej ifylld`;
  const cooked = mealCookedByDisplay(
    entry.cookedBy,
    entry.restaurantName,
    entry.cookedByName,
  );
  const bits = [entry.description.trim() || "Loggad"];
  if (entry.fromMealBox) bits.push("Matlåda");
  else if (cooked) bits.push(cooked);
  if (!entry.fromMealBox && (entry.mealBoxes ?? 0) > 0) {
    const n = entry.mealBoxes ?? 0;
    bits.push(`+${n} matlåd${n === 1 ? "a" : "or"}`);
  }
  const drink = foodDrinkSummary(entry.waterMl, entry.drinkNote);
  if (drink) bits.push(drink);
  const ratingLabel = foodRatingLabel(entry.rating);
  if (ratingLabel) bits.push(ratingLabel);
  const macroLabel = foodMacroLabel(entry.calories, entry.proteinG);
  if (macroLabel) bits.push(macroLabel);
  return `${label}: ${bits.join(" · ")}`;
}

function formatSnackHover(
  slot: SnackSlot,
  entry: SnackEntry | null,
  isFuture: boolean,
): string {
  if (isFuture) return `${SNACK_LABEL[slot]}: Kommande`;
  if (!entry) return `${SNACK_LABEL[slot]}: Ej ifylld`;
  const bits = [entry.description.trim() || "Loggad"];
  const drink = foodDrinkSummary(entry.waterMl, entry.drinkNote);
  if (drink) bits.push(drink);
  const ratingLabel = foodRatingLabel(entry.rating);
  if (ratingLabel) bits.push(ratingLabel);
  const macroLabel = foodMacroLabel(entry.calories, entry.proteinG);
  if (macroLabel) bits.push(macroLabel);
  return `${SNACK_LABEL[slot]}: ${bits.join(" · ")}`;
}

function mealsCrushed(
  mealDay: WeekMealsSummary["days"][number] | undefined,
): boolean {
  if (!mealDay) return false;
  return (
    MEAL_ORDER.every((key) => Boolean(mealDay.meals[key])) &&
    SNACK_SLOTS.every((slot) => Boolean(mealDay.snacks[slot]))
  );
}

function mealsRollupLabel(
  mealDay: WeekMealsSummary["days"][number] | undefined,
): string {
  if (mealsCrushed(mealDay)) return "Överträffat :D";
  const logged = MEAL_ORDER.filter((key) => mealDay?.meals[key]).length;
  if (logged <= 0) return "Ej ifylld";
  if (logged >= 3) return "Klar";
  if (logged === 2) return "Delvis";
  return "Inte klarat";
}

function withExceedTitle(title: string, exceeded: boolean): string {
  return exceeded ? `${title} · Överträffat :D` : title;
}

function formatMealsDayHover(
  day: WeekDay,
  mealDay: WeekMealsSummary["days"][number] | undefined,
  habitDay: WeekHabitSummary["days"][number] | undefined,
  habitId: string,
): string {
  if (day.isFuture) return "Kommande";
  const nutrition = dayFoodTotals(mealDay?.meals, mealDay?.snacks);
  return [
    mealsRollupLabel(mealDay),
    nutrition
      ? nutrition.missing > 0
        ? `${nutrition.label} (saknas på ${nutrition.missingLabels.join(", ")})`
        : nutrition.label
      : null,
    ...MEAL_ORDER.map((key) =>
      partSkipped(habitDay, habitId, key)
        ? `${MEAL_LABEL_SV[key]}: Struken`
        : formatMealHover(MEAL_LABEL_SV[key], mealDay?.meals[key] ?? null, false),
    ),
    ...SNACK_SLOTS.map((slot) =>
      partSkipped(habitDay, habitId, String(slot))
        ? `${SNACK_LABEL[slot]}: Struken`
        : formatSnackHover(slot, mealDay?.snacks[slot] ?? null, false),
    ),
  ]
    .filter(Boolean)
    .join("\n");
}

interface SubRowDef {
  key: string;
  icon: string;
  label: string;
  renderCell: (ctx: SubRowCellCtx) => SubRowCellContent;
}

interface SubRowCellCtx {
  date: string;
  isFuture: boolean;
  isToday: boolean;
  habitDay: WeekHabitSummary["days"][number] | undefined;
  waterDay: WeekDay;
  mealDay: WeekMealsSummary["days"][number] | undefined;
}

interface SubRowCellContent {
  status: HabitStatus | null;
  title: string;
  detail?: string;
  moodIcon?: string;
  /** Taller wrapping cell for meal/snack names. */
  food?: boolean;
  /** Well above the daily goal — extra green :D. */
  exceeded?: boolean;
  /** If false, day is excluded from ∑ (e.g. weekday-only intake on weekend). */
  countable?: boolean;
  /** Habit is hidden this day by visibility settings. */
  off?: boolean;
}

type OpenLog =
  | { type: "water"; date: string }
  | { type: "food-pick"; date: string }
  | { type: "meal"; date: string; meal: MealKey }
  | { type: "snack"; date: string; slot: SnackSlot }
  | { type: "intake"; date: string; kind?: IntakeKind }
  | { type: "steps"; date: string }
  | { type: "activity"; date: string }
  | { type: "smoke"; date: string }
  | { type: "status"; date: string; habitId: string; label: string }
  | { type: "games"; date: string }
  | { type: "media"; date: string }
  | { type: "mood"; date: string };

interface Props {
  week: WeekSummary;
  habitWeek: WeekHabitSummary;
  mealsWeek: WeekMealsSummary;
  mediaWeek: WeekMediaSummary;
  dailyRows: WeekProgressDailyRowKey[];
  savedRestaurants?: MealRestaurant[];
}

export function WeekDailyHabitRows({
  week,
  habitWeek,
  mealsWeek,
  mediaWeek,
  dailyRows,
  savedRestaurants = [],
}: Props) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [openLog, setOpenLog] = useState<OpenLog | null>(null);
  const pastDays = habitWeek.days.filter((d) => !d.isFuture).length;
  const habitDayByDate = new Map(habitWeek.days.map((d) => [d.date, d]));
  const mealDayByDate = new Map(mealsWeek.days.map((d) => [d.date, d]));
  const mediaDayByDate = new Map(mediaWeek.days.map((d) => [d.date, d]));

  const toggle = (key: string) => {
    setExpandedKey((prev) => (prev === key ? null : key));
  };

  const openHabitLog = (habit: Habit, date: string, subKey?: string) => {
    switch (habit.kind) {
      case "media":
        setOpenLog({ type: "media", date });
        return;
      case "mood":
        setOpenLog({ type: "mood", date });
        return;
      case "steps":
        setOpenLog({ type: "steps", date });
        return;
      case "activity_hours":
        setOpenLog({ type: "activity", date });
        return;
      case "meal": {
        const snackSlot = parseSnackSlot(subKey);
        if (snackSlot) {
          setOpenLog({ type: "snack", date, slot: snackSlot });
          return;
        }
        if (subKey && MEAL_ORDER.includes(subKey as MealKey)) {
          setOpenLog({ type: "meal", date, meal: subKey as MealKey });
          return;
        }
        setOpenLog({ type: "food-pick", date });
        return;
      }
      case "intake":
        setOpenLog({
          type: "intake",
          date,
          kind: isIntakeKind(subKey) ? subKey : undefined,
        });
        return;
      case "smoke_free":
        setOpenLog({ type: "smoke", date });
        return;
      case "mobile_games":
        setOpenLog({ type: "games", date });
        return;
      case "tri_state":
        setOpenLog({
          type: "status",
          date,
          habitId: habit.id,
          label: habit.label,
        });
        return;
      default:
        return;
    }
  };

  const habitByKey = new Map(habitWeek.habits.map((h) => [h.key, h]));

  return (
    <>
      {dailyRows.map((rowKey) => {
        const parsed = parseDailyRowKey(rowKey);
        if (parsed.type === "water") {
          return (
            <HabitRowGroup
              key="water"
              rowKey="water"
              icon="💧"
              label="Vatten"
              expandedKey={expandedKey}
              onToggle={toggle}
              subRows={waterSubRows()}
              week={week}
              habitWeek={habitWeek}
              mealsWeek={mealsWeek}
              habitDayByDate={habitDayByDate}
              mealDayByDate={mealDayByDate}
              renderSummary={(d) => {
                if (habitDayByDate.get(d.date)?.hideWater) {
                  return {
                    status: null,
                    off: true,
                    title: `${formatDayShort(d.date)}: Visas inte`,
                  };
                }
                return {
                  status: null,
                  waterStatus: waterDayStatus(d),
                  exceeded: goalExceeded(d.totalMl, d.goalMl),
                  title: withExceedTitle(
                    `${formatDayShort(d.date)}: ${formatMl(d.totalMl)} / ${formatMl(d.goalMl)}`,
                    goalExceeded(d.totalMl, d.goalMl),
                  ),
                };
              }}
              total={(() => {
                const shown = week.days.filter(
                  (d) => !d.isFuture && !habitDayByDate.get(d.date)?.hideWater,
                );
                const hits = shown.filter(
                  (d) => waterDayStatus(d) === "good",
                ).length;
                return {
                  value: hits,
                  total: shown.length,
                  highlight: hits === shown.length && shown.length > 0,
                };
              })()}
              isWater
              onCellActivate={(date) => setOpenLog({ type: "water", date })}
            />
          );
        }

        const habit = habitByKey.get(parsed.habitKey);
        if (!habit) return null;

        return (
          <HabitRowGroup
            key={habit.id}
            rowKey={habit.id}
            icon={habit.icon}
            label={habit.label}
            expandedKey={expandedKey}
            onToggle={toggle}
            subRows={subRowsForHabit(habit)}
            week={week}
            habitWeek={habitWeek}
            mealsWeek={mealsWeek}
            habitDayByDate={habitDayByDate}
            mealDayByDate={mealDayByDate}
            habit={habit}
            onCellActivate={
              canLogHabit(habit.kind)
                ? (date, subKey) => openHabitLog(habit, date, subKey)
                : undefined
            }
            renderSummary={(d) => {
              const habitDay = habitDayByDate.get(d.date);
              if (habitDay?.skippedHabitIds.includes(habit.id)) {
                return {
                  status: null,
                  off: true,
                  title: `${habit.label}, ${formatDayShort(d.date)}: Struken`,
                };
              }
              if (habitDay?.hiddenHabitIds.includes(habit.id)) {
                return {
                  status: null,
                  off: true,
                  title: `${habit.label}, ${formatDayShort(d.date)}: Visas inte`,
                };
              }
              const status = habitDay?.statuses[habit.id] ?? null;
              const moodKey =
                habit.kind === "mood" ? (habitDay?.mood ?? null) : null;
              const mediaDay =
                habit.kind === "media" ? mediaDayByDate.get(d.date) : null;
              const mediaCount =
                (mediaDay?.context.loggedToday.length ?? 0) +
                (mediaDay?.context.otherLogs.length ?? 0) +
                (mediaDay?.context.cinemaVisits.length ?? 0);
              const mealDay = mealDayByDate.get(d.date);
              const exceeded =
                habit.kind === "meal"
                  ? mealsCrushed(mealDay)
                  : habit.kind === "steps"
                    ? goalExceeded(
                        habitDay?.details.steps?.value ?? 0,
                        habitDay?.details.steps?.goal ?? 0,
                      )
                    : habit.kind === "activity_hours"
                      ? goalExceeded(
                          habitDay?.details.activity?.value ?? 0,
                          habitDay?.details.activity?.goal ?? 0,
                        )
                      : false;
              const mealSummary =
                habit.kind === "meal"
                  ? formatMealsDayHover(d, mealDay, habitDay, habit.id)
                  : null;
              const stepsDetail = habitDay?.details.steps;
              const stepsTitle =
                habit.kind === "steps" && stepsDetail
                  ? `${stepsDetail.value.toLocaleString("sv-SE")} / ${stepsDetail.goal.toLocaleString("sv-SE")} steg`
                  : null;
              const activityDetail = habitDay?.details.activity;
              const activityTitle =
                habit.kind === "activity_hours" && activityDetail
                  ? `${activityDetail.value} / ${activityDetail.goal} h`
                  : null;
              const baseTitle = mealSummary
                ? `${habit.label}, ${formatDayShort(d.date)}\n${mealSummary}`
                : `${habit.label}, ${formatDayShort(d.date)}: ${
                    d.isFuture
                      ? "Kommande"
                      : moodKey
                        ? MOOD_LABEL[moodKey]
                        : mediaDay?.summary
                          ? mediaDay.summary
                          : stepsTitle
                            ? stepsTitle
                            : activityTitle
                              ? activityTitle
                              : HABIT_STATUS_LABEL[status ?? "empty"]
                  }`;
              return {
                status,
                moodKey,
                mediaCount: habit.kind === "media" ? mediaCount : undefined,
                exceeded,
                title: withExceedTitle(baseTitle, exceeded),
              };
            }}
            total={(() => {
              const shown = habitWeek.days.filter(
                (d) => !d.isFuture && !d.hiddenHabitIds.includes(habit.id),
              ).length;
              const value = habitWeek.yesByHabit[habit.id] ?? 0;
              return {
                value,
                total: shown,
                highlight: value === shown && shown > 0,
              };
            })()}
          />
        );
      })}

      <DailySectionTotalRow
        week={week}
        habitWeek={habitWeek}
        dailyRows={dailyRows}
        pastDays={pastDays}
      />

      {openLog?.type === "water" ? (
        <WeekWaterLogDialog
          date={openLog.date}
          totalMl={week.days.find((d) => d.date === openLog.date)?.totalMl ?? 0}
          goalMl={week.days.find((d) => d.date === openLog.date)?.goalMl ?? 2500}
          onClose={() => setOpenLog(null)}
        />
      ) : null}

      {openLog?.type === "food-pick" ? (
        <WeekFoodPickDialog
          date={openLog.date}
          mealDay={mealDayByDate.get(openLog.date)}
          onPickMeal={(meal) =>
            setOpenLog({ type: "meal", date: openLog.date, meal })
          }
          onPickSnack={(slot) =>
            setOpenLog({ type: "snack", date: openLog.date, slot })
          }
          onClose={() => setOpenLog(null)}
        />
      ) : null}

      {openLog?.type === "meal" ? (
        <WeekMealLogDialog
          date={openLog.date}
          meal={openLog.meal}
          initial={mealDayByDate.get(openLog.date)?.meals[openLog.meal] ?? null}
          savedRestaurants={savedRestaurants}
          mealBoxStock={mealsWeek.stock}
          onClose={() => setOpenLog(null)}
        />
      ) : null}

      {openLog?.type === "snack" ? (
        <WeekSnackLogDialog
          date={openLog.date}
          slot={openLog.slot}
          initial={mealDayByDate.get(openLog.date)?.snacks[openLog.slot] ?? null}
          onClose={() => setOpenLog(null)}
        />
      ) : null}

      {openLog?.type === "intake" ? (
        <WeekIntakeLogDialog
          date={openLog.date}
          kind={openLog.kind}
          loggedByKind={habitDayByDate.get(openLog.date)?.details.intake ?? {}}
          onClose={() => setOpenLog(null)}
        />
      ) : null}

      {openLog?.type === "steps" ? (
        <WeekStepsLogDialog
          date={openLog.date}
          currentSteps={
            (habitDayByDate.get(openLog.date)?.details.steps?.value ?? 0) > 0
              ? (habitDayByDate.get(openLog.date)?.details.steps?.value ?? 0)
              : null
          }
          stepsGoal={
            habitDayByDate.get(openLog.date)?.details.steps?.goal ?? 8000
          }
          onClose={() => setOpenLog(null)}
        />
      ) : null}

      {openLog?.type === "activity" ? (
        <WeekActivityLogDialog
          date={openLog.date}
          currentHours={
            (habitDayByDate.get(openLog.date)?.details.activity?.value ?? 0) > 0
              ? (habitDayByDate.get(openLog.date)?.details.activity?.value ?? 0)
              : null
          }
          hoursGoal={
            habitDayByDate.get(openLog.date)?.details.activity?.goal ?? 12
          }
          onClose={() => setOpenLog(null)}
        />
      ) : null}

      {openLog?.type === "smoke" ? (
        <WeekSmokeFreeLogDialog
          date={openLog.date}
          nicotine={
            habitDayByDate.get(openLog.date)?.details.smokeFree?.nicotine ?? null
          }
          cannabis={
            habitDayByDate.get(openLog.date)?.details.smokeFree?.cannabis ?? null
          }
          onClose={() => setOpenLog(null)}
        />
      ) : null}

      {openLog?.type === "status" ? (
        <WeekHabitStatusLogDialog
          date={openLog.date}
          habitId={openLog.habitId}
          label={openLog.label}
          currentStatus={
            habitDayByDate.get(openLog.date)?.statuses[openLog.habitId] ?? null
          }
          onClose={() => setOpenLog(null)}
        />
      ) : null}

      {openLog?.type === "games" ? (
        <WeekMobileGamesLogDialog
          date={openLog.date}
          games={{
            localDate: openLog.date,
            chess:
              habitDayByDate.get(openLog.date)?.details.mobileGames?.chess ??
              false,
            duolingo:
              habitDayByDate.get(openLog.date)?.details.mobileGames?.duolingo ??
              false,
            pokemonGo:
              habitDayByDate.get(openLog.date)?.details.mobileGames?.pokemonGo ??
              false,
            hasLog:
              habitDayByDate.get(openLog.date)?.details.mobileGames != null,
          }}
          onClose={() => setOpenLog(null)}
        />
      ) : null}

      {openLog?.type === "media" && mediaDayByDate.get(openLog.date) ? (
        <WeekMediaLogDialog
          date={openLog.date}
          context={mediaDayByDate.get(openLog.date)!.context}
          onClose={() => setOpenLog(null)}
        />
      ) : null}

      {openLog?.type === "mood" ? (
        <WeekMoodLogDialog
          date={openLog.date}
          currentMood={habitDayByDate.get(openLog.date)?.mood ?? null}
          currentNote={habitDayByDate.get(openLog.date)?.moodNote ?? null}
          onClose={() => setOpenLog(null)}
        />
      ) : null}
    </>
  );
}

function canLogHabit(kind: Habit["kind"]): boolean {
  return (
    kind === "media" ||
    kind === "mood" ||
    kind === "steps" ||
    kind === "activity_hours" ||
    kind === "meal" ||
    kind === "intake" ||
    kind === "smoke_free" ||
    kind === "mobile_games" ||
    kind === "tri_state"
  );
}

function isIntakeKind(key: string | undefined): key is IntakeKind {
  return Boolean(key && INTAKE_ORDER.includes(key as IntakeKind));
}

function parseSnackSlot(key: string | undefined): SnackSlot | null {
  if (key === "snack-1") return 1;
  if (key === "snack-2") return 2;
  return null;
}

function DailySectionTotalRow({
  week,
  habitWeek,
  dailyRows,
  pastDays,
}: {
  week: WeekSummary;
  habitWeek: WeekHabitSummary;
  dailyRows: WeekProgressDailyRowKey[];
  pastDays: number;
}) {
  const habitByKey = new Map(habitWeek.habits.map((h) => [h.key, h]));
  const habitDayByDate = new Map(habitWeek.days.map((d) => [d.date, d]));

  const countedHabits = dailyRows
    .map((key) => parseDailyRowKey(key))
    .filter((p): p is { type: "habit"; habitKey: string } => p.type === "habit")
    .map((p) => habitByKey.get(p.habitKey))
    .filter((h): h is Habit => Boolean(h));
  const includeWater = dailyRows.some((key) => parseDailyRowKey(key).type === "water");
  const rowsPerDay = (includeWater ? 1 : 0) + countedHabits.length;

  let weekHit = 0;
  let weekTotal = 0;

  const dayScores = week.days.map((d) => {
    if (d.isFuture || rowsPerDay === 0) {
      return null;
    }

    const habitDay = habitDayByDate.get(d.date);
    let hit = 0;
    let total = 0;
    if (includeWater && !habitDay?.hideWater) {
      total += 1;
      const w = waterDayStatus(d);
      if (w === "good") hit += 1;
      else if (w === "almost") hit += 0.5;
    }
    for (const habit of countedHabits) {
      if (habitDay?.hiddenHabitIds.includes(habit.id)) continue;
      total += 1;
      hit += habitStatusPoints(habitDay?.statuses[habit.id] ?? null);
    }

    weekHit += hit;
    weekTotal += total;
    return { hit, total };
  });

  if (rowsPerDay === 0) return null;

  return (
    <tr className={styles.sectionTotalRow}>
      <th
        className={[styles.rowLabel, styles.stickyCol, styles.sectionTotalLabel].join(
          " ",
        )}
        scope="row"
      >
        <span className={styles.rowText}>Dagligt total</span>
      </th>
      {week.days.map((d, i) => {
        const score = dayScores[i];
        return (
          <td
            key={d.date}
            className={cellClass(
              styles.dataCell,
              styles.sectionTotalCell,
              d.isFuture && styles.cellFuture,
              d.isToday && styles.cellToday,
            )}
          >
            {score && score.total > 0 ? (
              <span
                className={styles.totalFraction}
                title={`${formatHabitPoints(score.hit)} av ${score.total} dagliga (½ = 0,5)`}
              >
                <span className={styles.totalValue}>
                  {formatHabitPoints(score.hit)}
                </span>
                <span className={styles.totalSlash}>/{score.total}</span>
              </span>
            ) : (
              <span className={styles.emptyMark}>—</span>
            )}
          </td>
        );
      })}
      <TotalCell
        value={weekHit}
        total={weekTotal || pastDays * rowsPerDay}
        highlight={weekTotal > 0 && weekHit === weekTotal}
      />
    </tr>
  );
}

function HabitRowGroup({
  rowKey,
  icon,
  label,
  expandedKey,
  onToggle,
  subRows,
  week,
  habitDayByDate,
  mealDayByDate,
  renderSummary,
  total,
  habit,
  isWater,
  onCellActivate,
}: {
  rowKey: string;
  icon: string;
  label: string;
  expandedKey: string | null;
  onToggle: (key: string) => void;
  subRows: SubRowDef[];
  week: WeekSummary;
  habitWeek: WeekHabitSummary;
  mealsWeek: WeekMealsSummary;
  habitDayByDate: Map<string, WeekHabitSummary["days"][number]>;
  mealDayByDate: Map<string, WeekMealsSummary["days"][number]>;
  renderSummary: (d: WeekDay) => {
    status: HabitStatus | null;
    moodKey?: MoodKey | null;
    mediaCount?: number;
    waterStatus?: ReturnType<typeof waterDayStatus>;
    exceeded?: boolean;
    off?: boolean;
    title: string;
  };
  total: { value: number; total: number; highlight?: boolean };
  habit?: Habit;
  isWater?: boolean;
  /** When set, double-clicking a non-future cell logs that day directly. */
  onCellActivate?: (date: string, subKey?: string) => void;
}) {
  const expanded = expandedKey === rowKey;
  const canExpand = subRows.length > 0;

  return (
    <>
      <tr className={expanded ? styles.rowExpanded : undefined}>
        <ExpandableRowLabel
          icon={icon}
          label={label}
          expandable={canExpand}
          expanded={expanded}
          onToggle={() => onToggle(rowKey)}
        />
        {week.days.map((d) => {
          const summary = renderSummary(d);
          const off = summary.off === true;
          const interactive = Boolean(onCellActivate) && !d.isFuture && !off;
          return (
            <td
              key={d.date}
              className={cellClass(
                styles.dataCell,
                d.isFuture && styles.cellFuture,
                d.isToday && styles.cellToday,
                off && !d.isFuture && styles.cellOff,
                interactive && styles.cellInteractive,
                !off &&
                  isWater &&
                  !d.isFuture &&
                  (summary.exceeded
                    ? styles.waterCell_crush
                    : styles[`waterCell_${summary.waterStatus}`]),
                !off &&
                  !isWater &&
                  habit &&
                  !d.isFuture &&
                  (summary.exceeded
                    ? styles.habitCell_crush
                    : styles[`habitCell_${summary.status ?? "empty"}`]),
              )}
              title={
                interactive
                  ? `${summary.title} · Dubbelklicka för att logga`
                  : summary.title
              }
              onDoubleClick={
                interactive ? () => onCellActivate!(d.date) : undefined
              }
            >
              {!d.isFuture ? (
                off ? (
                  <span className={styles.emptyMark}>–</span>
                ) : isWater && summary.waterStatus ? (
                  <WaterMark
                    status={summary.waterStatus}
                    exceeded={summary.exceeded}
                  />
                ) : summary.moodKey ? (
                  <span
                    className={styles.moodMark}
                    aria-label={MOOD_LABEL[summary.moodKey]}
                  >
                    {MOOD_ICON[summary.moodKey]}
                  </span>
                ) : summary.mediaCount != null && summary.mediaCount > 1 ? (
                  <span
                    className={styles.mediaCountMark}
                    aria-label={`${summary.mediaCount} titlar`}
                  >
                    {summary.mediaCount}
                  </span>
                ) : (
                  <StatusMark
                    status={summary.status}
                    exceeded={summary.exceeded}
                  />
                )
              ) : null}
            </td>
          );
        })}
        <TotalCell
          value={total.value}
          total={total.total}
          highlight={total.highlight}
        />
      </tr>

      {expanded
        ? subRows.map((sub) => {
            const subTotal = computeSubRowTotal(
              sub,
              week.days,
              habitDayByDate,
              mealDayByDate,
            );
            return (
            <tr key={`${rowKey}-${sub.key}`} className={styles.subRow}>
              <SubRowLabel icon={sub.icon} label={sub.label} />
              {week.days.map((d) => {
                const habitDay = habitDayByDate.get(d.date);
                const parentOff =
                  !d.isFuture &&
                  (isWater
                    ? habitDay?.hideWater === true
                    : Boolean(
                        habit && habitDay?.hiddenHabitIds.includes(habit.id),
                      ));
                const content = parentOff
                  ? {
                      status: null,
                      title: "Visas inte",
                      countable: false,
                      off: true,
                    }
                  : sub.renderCell({
                      date: d.date,
                      isFuture: d.isFuture,
                      isToday: d.isToday,
                      habitDay,
                      waterDay: d,
                      mealDay: mealDayByDate.get(d.date),
                    });
                const interactive =
                  Boolean(onCellActivate) &&
                  !d.isFuture &&
                  !content.off &&
                  content.countable !== false;
                return (
                  <td
                    key={d.date}
                    className={cellClass(
                      styles.dataCell,
                      styles.subCell,
                      content.food && styles.subCellFood,
                      d.isFuture && styles.cellFuture,
                      d.isToday && styles.cellToday,
                      content.off && styles.cellOff,
                      interactive && styles.cellInteractive,
                      !d.isFuture &&
                        !content.off &&
                        (content.exceeded
                          ? styles.habitCell_crush
                          : styles[`habitCell_${content.status ?? "empty"}`]),
                    )}
                    title={
                      interactive
                        ? `${content.title} · Dubbelklicka för att logga`
                        : content.title
                    }
                    onDoubleClick={
                      interactive
                        ? () => onCellActivate!(d.date, sub.key)
                        : undefined
                    }
                  >
                    {!d.isFuture ? (
                      <SubRowCellMark content={content} />
                    ) : null}
                  </td>
                );
              })}
              <TotalCell
                value={subTotal.value}
                total={subTotal.total}
                highlight={subTotal.highlight}
              />
            </tr>
            );
          })
        : null}
    </>
  );
}

function computeSubRowTotal(
  sub: SubRowDef,
  days: WeekDay[],
  habitDayByDate: Map<string, WeekHabitSummary["days"][number]>,
  mealDayByDate: Map<string, WeekMealsSummary["days"][number]>,
): { value: number; total: number; highlight: boolean } {
  let value = 0;
  let total = 0;

  for (const d of days) {
    if (d.isFuture) continue;
    const content = sub.renderCell({
      date: d.date,
      isFuture: d.isFuture,
      isToday: d.isToday,
      habitDay: habitDayByDate.get(d.date),
      waterDay: d,
      mealDay: mealDayByDate.get(d.date),
    });
    if (content.countable === false) continue;
    total += 1;
    value += habitStatusPoints(content.status);
  }

  return {
    value,
    total,
    highlight: total > 0 && value === total,
  };
}

function SubRowCellMark({ content }: { content: SubRowCellContent }) {
  if (content.off) {
    return <span className={styles.emptyMark}>–</span>;
  }
  if (content.moodIcon) {
    return (
      <span className={styles.subMoodMark} aria-hidden>
        {content.moodIcon}
      </span>
    );
  }

  // Missed or not yet filled in → always show ✓ / ½ / ✗ / ·
  if (content.status === "no" || content.status === null) {
    return <StatusMark status={content.status} small />;
  }

  if (
    content.detail &&
    (content.status === "yes" || content.status === "half")
  ) {
    return (
      <span
        className={cellClass(
          styles.subDetail,
          content.food && styles.subFoodDetail,
          content.exceeded
            ? styles.subDetail_crush
            : styles[`subDetail_${content.status}`],
        )}
      >
        {content.detail}
      </span>
    );
  }

  return (
    <StatusMark
      status={content.status}
      small
      exceeded={content.exceeded}
    />
  );
}

function withPastDayMissed(
  status: HabitStatus | null,
  day: { isFuture: boolean; isToday: boolean },
): HabitStatus | null {
  return statusOrMissedOnPastDay(status, day);
}

function waterSubRows(): SubRowDef[] {
  return [
    {
      key: "amount",
      icon: "💧",
      label: "Mängd",
      renderCell: ({ isFuture, isToday, waterDay }) => {
        const day = { isFuture, isToday };
        if (isFuture) {
          return { status: null, title: "Kommande" };
        }
        const { totalMl, goalMl } = waterDay;
        const wStatus = waterDayStatus(waterDay);
        const status: HabitStatus =
          wStatus === "good" ? "yes" : wStatus === "almost" ? "half" : "no";
        const exceeded = goalExceeded(totalMl, goalMl);
        return {
          status: withPastDayMissed(totalMl > 0 ? status : null, day),
          title: withExceedTitle(
            `${formatMl(totalMl)} / ${formatMl(goalMl)}`,
            exceeded,
          ),
          detail: `${formatMl(totalMl)}`,
          exceeded,
        };
      },
    },
  ];
}

function partHidden(
  habitDay: WeekHabitSummary["days"][number] | undefined,
  habitId: string,
  partKey: string,
): boolean {
  return habitDay?.hiddenParts[habitId]?.includes(partKey) ?? false;
}

function partSkipped(
  habitDay: WeekHabitSummary["days"][number] | undefined,
  habitId: string,
  partKey: string,
): boolean {
  return habitDay?.skippedParts[habitId]?.includes(partKey) ?? false;
}

function hiddenPartCell(label: string): SubRowCellContent {
  return {
    status: null,
    title: `${label}: Visas inte`,
    countable: false,
    off: true,
  };
}

function skippedPartCell(label: string): SubRowCellContent {
  return {
    status: null,
    title: `${label}: Struken`,
    countable: false,
    off: true,
  };
}

function subRowsForHabit(habit: Habit): SubRowDef[] {
  switch (habit.kind) {
    case "meal":
      return [
        ...MEAL_ORDER.map((mealKey) => ({
          key: mealKey,
          icon: MEAL_ICON[mealKey],
          label: MEAL_LABEL_SV[mealKey],
          renderCell: ({ isFuture, mealDay, habitDay }: SubRowCellCtx) => {
            if (partSkipped(habitDay, habit.id, mealKey)) {
              return skippedPartCell(MEAL_LABEL_SV[mealKey]);
            }
            if (partHidden(habitDay, habit.id, mealKey)) {
              return hiddenPartCell(MEAL_LABEL_SV[mealKey]);
            }
            if (isFuture) {
              return { status: null, title: `${MEAL_LABEL_SV[mealKey]}: Kommande` };
            }
            const entry = mealDay?.meals[mealKey] ?? null;
            const logged = Boolean(entry);
            const status: HabitStatus | null = logged ? "yes" : null;
            return {
              status,
              title: formatMealHover(MEAL_LABEL_SV[mealKey], entry, false),
              detail: mealCellDetail(entry),
              food: true,
            };
          },
        })),
        ...SNACK_SLOTS.map((slot) => ({
          key: `snack-${slot}`,
          icon: SNACK_ICON[slot],
          label: SNACK_LABEL[slot],
          renderCell: ({ isFuture, mealDay, habitDay }: SubRowCellCtx) => {
            if (partSkipped(habitDay, habit.id, String(slot))) {
              return skippedPartCell(SNACK_LABEL[slot]);
            }
            if (partHidden(habitDay, habit.id, String(slot))) {
              return hiddenPartCell(SNACK_LABEL[slot]);
            }
            if (isFuture) {
              return { status: null, title: `${SNACK_LABEL[slot]}: Kommande` };
            }
            const entry = mealDay?.snacks[slot] ?? null;
            const logged = Boolean(entry);
            const status: HabitStatus | null = logged ? "yes" : null;
            return {
              status,
              title: formatSnackHover(slot, entry, false),
              detail: snackCellDetail(entry),
              food: true,
            };
          },
        })),
      ];

    case "intake":
      return INTAKE_ORDER.map((kind) => ({
        key: kind,
        icon: INTAKE_ICON[kind],
        label: INTAKE_LABEL[kind],
        renderCell: ({ isFuture, isToday, date, habitDay }) => {
          if (partSkipped(habitDay, habit.id, kind)) {
            return skippedPartCell(INTAKE_LABEL[kind]);
          }
          if (partHidden(habitDay, habit.id, kind)) {
            return hiddenPartCell(INTAKE_LABEL[kind]);
          }
          const day = { isFuture, isToday };
          if (isFuture) return { status: null, title: "Kommande" };
          const applicable = applicableIntakeKinds(date);
          if (!applicable.includes(kind)) {
            return {
              status: null,
              title: `${INTAKE_LABEL[kind]}: Ej denna dag`,
              detail: "—",
              countable: false,
            };
          }
          const done = habitDay?.details.intake?.[kind] ?? false;
          return {
            status: withPastDayMissed(done ? "yes" : "no", day),
            title: `${INTAKE_LABEL[kind]}: ${done ? "Ja" : "Nej"}`,
          };
        },
      }));

    case "steps":
      return [
        {
          key: "steps",
          icon: "👟",
          label: "Steg",
          renderCell: ({ isFuture, isToday, habitDay }) => {
            const day = { isFuture, isToday };
            if (isFuture) return { status: null, title: "Kommande" };
            const { value = 0, goal = 0 } = habitDay?.details.steps ?? {};
            const status = withPastDayMissed(
              numericGoalStatus(value, goal),
              day,
            );
            const exceeded = goalExceeded(value, goal);
            return {
              status,
              title: withExceedTitle(
                `${value.toLocaleString("sv-SE")} / ${goal.toLocaleString("sv-SE")} steg`,
                exceeded,
              ),
              detail:
                value > 0
                  ? value >= 1000
                    ? `${(value / 1000).toFixed(1)}k`
                    : String(value)
                  : "0",
              exceeded,
            };
          },
        },
      ];

    case "activity_hours":
      return [
        {
          key: "activity",
          icon: "⏱️",
          label: "Timmar",
          renderCell: ({ isFuture, isToday, habitDay }) => {
            const day = { isFuture, isToday };
            if (isFuture) return { status: null, title: "Kommande" };
            const { value = 0, goal = 0 } = habitDay?.details.activity ?? {};
            const status = withPastDayMissed(
              numericGoalStatus(value, goal),
              day,
            );
            const exceeded = goalExceeded(value, goal);
            return {
              status,
              title: withExceedTitle(
                `${value} / ${goal} h aktivitet`,
                exceeded,
              ),
              detail: value > 0 ? `${value}h` : "0h",
              exceeded,
            };
          },
        },
      ];

    case "smoke_free":
      return SMOKE_FREE_SUBSTANCES.map((sub) => ({
        key: sub.key,
        icon: sub.icon,
        label: sub.label,
        renderCell: ({ isFuture, isToday, habitDay }) => {
          if (partHidden(habitDay, habit.id, sub.key)) {
            return hiddenPartCell(sub.label);
          }
          const day = { isFuture, isToday };
          if (isFuture) return { status: null, title: "Kommande" };
          const raw =
            habitDay?.details.smokeFree?.[
              sub.key === "nicotine" ? "nicotine" : "cannabis"
            ] ?? null;
          const status = withPastDayMissed(raw, day);
          return {
            status,
            title: `${sub.label}: ${status ? HABIT_STATUS_LABEL[status] : "Ej loggad"}`,
          };
        },
      }));

    case "tri_state":
      return [];

    case "mobile_games":
      return MOBILE_GAME_STEPS.map((game) => ({
        key: game.key,
        icon: game.icon,
        label: game.label,
        renderCell: ({ isFuture, isToday, habitDay }) => {
          if (partHidden(habitDay, habit.id, game.key)) {
            return hiddenPartCell(game.label);
          }
          const day = { isFuture, isToday };
          if (isFuture) return { status: null, title: "Kommande" };
          const games = habitDay?.details.mobileGames;
          const done =
            game.key === "chess"
              ? games?.chess
              : game.key === "duolingo"
                ? games?.duolingo
                : games?.pokemonGo;
          const hasLog = games != null;
          const status = withPastDayMissed(
            hasLog ? (done ? "yes" : "no") : null,
            day,
          );
          return {
            status,
            title: `${game.label}: ${hasLog ? (done ? "Klar" : "Ej klar") : "Ej loggad"}`,
          };
        },
      }));

    case "mood":
      return [];

    default:
      return [];
  }
}

function ExpandableRowLabel({
  icon,
  label,
  expandable,
  expanded,
  onToggle,
}: {
  icon: string;
  label: string;
  expandable: boolean;
  expanded: boolean;
  onToggle: () => void;
}) {
  if (!expandable) {
    return (
      <th className={[styles.rowLabel, styles.stickyCol].join(" ")} scope="row">
        <span className={styles.rowIcon} aria-hidden>
          {icon}
        </span>
        <span className={styles.rowText}>{label}</span>
      </th>
    );
  }

  return (
    <th className={[styles.rowLabel, styles.stickyCol].join(" ")} scope="row">
      <button
        type="button"
        className={styles.expandBtn}
        onClick={onToggle}
        aria-expanded={expanded}
        aria-label={`${expanded ? "Dölj" : "Visa"} detaljer för ${label}`}
      >
        <span
          className={cellClass(styles.chevron, expanded && styles.chevronUp)}
          aria-hidden
        >
          ▾
        </span>
        <span className={styles.rowIcon} aria-hidden>
          {icon}
        </span>
        <span className={styles.rowText}>{label}</span>
      </button>
    </th>
  );
}

function SubRowLabel({ icon, label }: { icon: string; label: string }) {
  return (
    <th
      className={[styles.rowLabel, styles.subRowLabel, styles.stickyCol].join(
        " ",
      )}
      scope="row"
    >
      <span className={styles.subRowIndent} aria-hidden />
      <span className={styles.rowIcon} aria-hidden>
        {icon}
      </span>
      <span className={styles.subRowText}>{label}</span>
    </th>
  );
}

function TotalCell({
  value,
  total,
  highlight,
}: {
  value: number;
  total: number;
  highlight?: boolean;
}) {
  return (
    <td
      className={cellClass(
        styles.totalCell,
        highlight && styles.totalCellDone,
      )}
    >
      <span className={styles.totalFraction}>
        <span className={styles.totalValue}>{formatHabitPoints(value)}</span>
        <span className={styles.totalSlash}>/{total}</span>
      </span>
    </td>
  );
}

function StatusMark({
  status,
  small,
  exceeded,
}: {
  status: HabitStatus | null;
  small?: boolean;
  exceeded?: boolean;
}) {
  const resolved = status ?? "empty";
  const crush = Boolean(exceeded && resolved === "yes");
  const label = crush ? "Överträffat" : HABIT_STATUS_LABEL[resolved];
  return (
    <span
      className={cellClass(
        styles.statusMark,
        small && styles.statusMarkSmall,
        crush ? styles.statusMark_crush : styles[`statusMark_${resolved}`],
      )}
      aria-label={label}
    >
      {crush
        ? ":D"
        : resolved === "yes"
          ? "✓"
          : resolved === "half"
            ? "½"
            : resolved === "no"
              ? "✗"
              : "·"}
    </span>
  );
}

function WaterMark({
  status,
  exceeded,
}: {
  status: ReturnType<typeof waterDayStatus>;
  exceeded?: boolean;
}) {
  if (status === "future") return null;
  const crush = Boolean(exceeded && status === "good");
  return (
    <span
      className={cellClass(
        styles.waterMark,
        crush ? styles.waterMark_crush : styles[`waterMark_${status}`],
      )}
      aria-hidden
    >
      {crush ? ":D" : status === "good" ? "✓" : status === "almost" ? "~" : "!"}
    </span>
  );
}

function cellClass(...parts: (string | false | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

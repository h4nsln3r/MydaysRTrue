import { IntakeCard } from "@/components/IntakeCard/IntakeCard";
import { MissingFoodNote } from "@/components/MissingFoodNote/MissingFoodNote";
import { MealsCard } from "@/components/MealsCard/MealsCard";
import type { DailySnacks, MealBoxStockItem, MealEntry, MealKey, MealRestaurant } from "@/lib/habits";
import { INTAKE_LABEL, type IntakeEntry, type IntakeKind } from "@/lib/intake";
import { dayFoodTotals } from "@/lib/meal-log";
import styles from "./NutritionBoard.module.scss";

interface Props {
  date: string;
  showMeals: boolean;
  showSnacks: boolean;
  showIntake: boolean;
  meals: Record<MealKey, MealEntry | null>;
  snacks: DailySnacks;
  savedRestaurants?: MealRestaurant[];
  mealBoxStock?: MealBoxStockItem[];
  intake: Record<IntakeKind, IntakeEntry | null>;
}

export function NutritionBoard({
  date,
  showMeals,
  showSnacks,
  showIntake,
  meals,
  snacks,
  savedRestaurants = [],
  mealBoxStock = [],
  intake,
}: Props) {
  if (!showMeals && !showSnacks && !showIntake) return null;

  const macroIntake = showIntake
    ? [
        intake.shake ? { ...intake.shake, label: INTAKE_LABEL.shake } : null,
        intake.fruit ? { ...intake.fruit, label: INTAKE_LABEL.fruit } : null,
      ]
    : [];
  const nutrition = dayFoodTotals(
    showMeals ? meals : null,
    showSnacks ? snacks : null,
    macroIntake,
  );
  const intakeHasNumbers = macroIntake.some(
    (entry) => entry != null && (entry.calories != null || entry.proteinG != null),
  );
  const showDayTotal =
    nutrition != null && (intakeHasNumbers || (!showMeals && !showSnacks));

  return (
    <div className={styles.board}>
      {showDayTotal ? (
        <p className={styles.dayTotal}>
          <span className={styles.dayTotalLabel}>Idag</span>
          <span>{nutrition.label}</span>
          {nutrition.missing > 0 ? (
            <span className={styles.dayTotalMissing}>
              <MissingFoodNote
                count={nutrition.missing}
                labels={nutrition.missingLabels}
              />
            </span>
          ) : null}
        </p>
      ) : null}
      {showMeals || showSnacks ? (
        <MealsCard
          date={date}
          meals={meals}
          snacks={snacks}
          savedRestaurants={savedRestaurants}
          mealBoxStock={mealBoxStock}
          showMeals={showMeals}
          showSnacks={showSnacks}
        />
      ) : null}
      {showIntake ? <IntakeCard date={date} intake={intake} /> : null}
    </div>
  );
}

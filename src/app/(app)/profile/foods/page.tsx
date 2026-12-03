import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@/components/Card/Card";
import { latestShakeServingAction } from "@/app/(app)/food-actions";
import { createClient } from "@/lib/supabase/server";
import { todayLocalISO } from "@/lib/date";
import type { SavedFood, SavedFoodIngredient, SavedFoodKind } from "@/lib/saved-foods";
import { SavedFoodLibrary } from "./SavedFoodLibrary";
import styles from "../profile.module.scss";

export const dynamic = "force-dynamic";

function isKind(value: string): value is SavedFoodKind {
  return value === "food" || value === "shake";
}

export default async function SavedFoodsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: foodRows }, { data: ingredientRows }, serving] = await Promise.all([
    supabase
      .from("saved_foods")
      .select("id, name, kind, calories, protein_g")
      .eq("user_id", user.id)
      .order("name"),
    supabase
      .from("saved_food_ingredients")
      .select("id, saved_food_id, name, amount, unit, calories, protein_g, sort_order")
      .eq("user_id", user.id)
      .order("sort_order"),
    latestShakeServingAction({ localDate: todayLocalISO() }),
  ]);

  const foods: SavedFood[] = (foodRows ?? []).flatMap((row) =>
    isKind(row.kind)
      ? [
          {
            id: row.id,
            name: row.name,
            kind: row.kind,
            calories: row.calories,
            proteinG: row.protein_g,
          },
        ]
      : [],
  );
  const ingredients: SavedFoodIngredient[] = (ingredientRows ?? []).map((row) => ({
    id: row.id,
    savedFoodId: row.saved_food_id,
    name: row.name,
    amount: row.amount == null ? null : Number(row.amount),
    unit: row.unit,
    calories: row.calories,
    proteinG: row.protein_g,
    sortOrder: row.sort_order,
  }));

  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <Link href="/settings" className={styles.backLink}>
          ← Inställningar
        </Link>
        <p className={styles.eyebrow}>Mat</p>
        <h1 className={styles.title}>Sparad mat</h1>
        <p className={styles.muted}>
          Shaken och maten du använder ofta. Siffrorna följer med när du loggar.
        </p>
      </header>

      <Card>
        <SavedFoodLibrary
          foods={foods}
          ingredients={ingredients}
          servings={serving.ok ? serving.servings : null}
        />
      </Card>
    </main>
  );
}

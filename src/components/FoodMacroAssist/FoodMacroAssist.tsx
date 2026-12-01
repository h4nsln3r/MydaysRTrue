"use client";

import { useEffect, useRef, useState } from "react";
import {
  deleteSavedFoodAction,
  listSavedFoodsAction,
  saveSavedFoodAction,
  suggestFoodMacrosAction,
} from "@/app/(app)/food-actions";
import {
  matchSavedFoods,
  type FoodEstimate,
  type FoodEstimateItem,
  type SavedFood,
  type SavedFoodKind,
} from "@/lib/saved-foods";
import styles from "./FoodMacroAssist.module.scss";

interface FoodMacroAssistProps {
  description: string;
  kind: SavedFoodKind;
  calories: string;
  protein: string;
  disabled?: boolean;
  /** True after the user changes the description, so existing logs are left alone. */
  armed: boolean;
  /** False after the user types their own kcal or protein. */
  allowAuto: boolean;
  suggestNonce: number;
  onCalories: (value: string) => void;
  onProtein: (value: string) => void;
  onDescription?: (value: string) => void;
}

function asField(value: number | null): string {
  return value == null ? "" : String(value);
}

function perUnit(total: string, quantity: number): number | null {
  if (total.trim() === "" || quantity <= 0) return null;
  const n = Number(total);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n / quantity);
}

function eachLabel(calories: number | null, protein: number | null): string {
  const bits: string[] = [];
  if (calories != null) bits.push(`${calories} kcal`);
  if (protein != null) bits.push(`${protein} g`);
  return bits.join(", ");
}

export function FoodMacroAssist({
  description,
  kind,
  calories,
  protein,
  disabled = false,
  armed,
  allowAuto,
  suggestNonce,
  onCalories,
  onProtein,
  onDescription,
}: FoodMacroAssistProps) {
  const [foods, setFoods] = useState<SavedFood[]>([]);
  const [estimate, setEstimate] = useState<FoodEstimate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"suggest" | "save" | null>(null);
  const descriptionRef = useRef(description);
  descriptionRef.current = description;
  const lastNonce = useRef(0);

  useEffect(() => {
    let cancelled = false;
    listSavedFoodsAction().then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setFoods(res.foods);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!armed || !allowAuto) return;
    const match = matchSavedFoods(description, foods, kind);
    if (!match) return;
    onCalories(asField(match.calories));
    onProtein(asField(match.proteinG));
    setEstimate(match);
    setError(null);
  }, [allowAuto, armed, description, foods, kind, onCalories, onProtein]);

  useEffect(() => {
    if (suggestNonce === 0 || suggestNonce === lastNonce.current) return;
    lastNonce.current = suggestNonce;
    const text = descriptionRef.current.trim();
    if (text.length < 2) return;

    let cancelled = false;
    setBusy("suggest");
    setError(null);
    suggestFoodMacrosAction({ description: text, kind }).then((res) => {
      if (cancelled) return;
      setBusy(null);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onCalories(asField(res.estimate.calories));
      onProtein(asField(res.estimate.proteinG));
      setEstimate(res.estimate);
    });
    return () => {
      cancelled = true;
    };
  }, [kind, onCalories, onProtein, suggestNonce]);

  const applyFood = (food: SavedFood) => {
    setFoods((current) => {
      const without = current.filter((item) => item.id !== food.id);
      return [...without, food].sort((a, b) => a.name.localeCompare(b.name, "sv"));
    });
  };

  const saveItem = async (item: FoodEstimateItem, perServing: boolean) => {
    const caloriesEach = perServing
      ? perUnit(calories, item.quantity)
      : item.caloriesEach;
    const proteinEach = perServing
      ? perUnit(protein, item.quantity)
      : item.proteinEach;
    setBusy("save");
    setError(null);
    const res = await saveSavedFoodAction({
      name: item.name,
      kind,
      calories: caloriesEach,
      proteinG: proteinEach,
    });
    setBusy(null);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    applyFood(res.food);
    setEstimate((current) =>
      current
        ? {
            ...current,
            items: current.items.map((row) =>
              row.name === item.name ? { ...row, savedId: res.food.id } : row,
            ),
          }
        : current,
    );
  };

  const saveShake = async () => {
    const name = description.trim();
    setBusy("save");
    setError(null);
    const res = await saveSavedFoodAction({
      name,
      kind: "shake",
      calories: calories.trim() === "" ? null : Number(calories),
      proteinG: protein.trim() === "" ? null : Number(protein),
    });
    setBusy(null);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    applyFood(res.food);
  };

  const removeFood = async (id: string) => {
    setBusy("save");
    setError(null);
    const res = await deleteSavedFoodAction({ id });
    setBusy(null);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setFoods((current) => current.filter((food) => food.id !== id));
  };

  const shakes = foods.filter((food) => food.kind === "shake");
  const single = estimate?.items.length === 1 ? estimate.items[0] : null;
  const canSaveShake =
    kind === "shake" &&
    description.trim().length > 0 &&
    description.trim().length <= 80 &&
    (calories.trim() !== "" || protein.trim() !== "");

  const visible =
    (kind === "shake" && shakes.length > 0) ||
    busy === "suggest" ||
    error != null ||
    estimate != null ||
    canSaveShake;
  if (!visible) return null;

  return (
    <div className={styles.assist}>
      {kind === "shake" && shakes.length > 0 ? (
        <div className={styles.chips}>
          {shakes.map((food) => (
            <span key={food.id} className={styles.chip}>
              <button
                type="button"
                className={styles.chipMain}
                disabled={disabled || busy != null}
                onClick={() => {
                  onDescription?.(food.name);
                  onCalories(asField(food.calories));
                  onProtein(asField(food.proteinG));
                  setEstimate(null);
                  setError(null);
                }}
              >
                {food.name}
                <span className={styles.chipMeta}>
                  {eachLabel(food.calories, food.proteinG)}
                </span>
              </button>
              <button
                type="button"
                className={styles.chipRemove}
                disabled={disabled || busy != null}
                aria-label={`Ta bort ${food.name}`}
                onClick={() => removeFood(food.id)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {busy === "suggest" ? <p className={styles.hint}>Räknar…</p> : null}
      {estimate && busy !== "suggest" ? (
        <p className={styles.hint}>{estimate.note}</p>
      ) : null}
      {error ? <p className={styles.error}>{error}</p> : null}

      {kind === "food" && single ? (
        <button
          type="button"
          className={styles.save}
          disabled={disabled || busy != null}
          onClick={() => saveItem(single, true)}
        >
          {single.savedId ? "Uppdatera" : "Spara"} {single.name}
          {eachLabel(
            perUnit(calories, single.quantity),
            perUnit(protein, single.quantity),
          )
            ? ` · ${eachLabel(
                perUnit(calories, single.quantity),
                perUnit(protein, single.quantity),
              )} per st`
            : ""}
        </button>
      ) : null}

      {kind === "food" && !single && estimate
        ? estimate.items
            .filter((item) => !item.savedId)
            .map((item) => (
              <button
                key={item.name}
                type="button"
                className={styles.save}
                disabled={disabled || busy != null}
                onClick={() => saveItem(item, false)}
              >
                Spara {item.name}
                {eachLabel(item.caloriesEach, item.proteinEach)
                  ? ` · ${eachLabel(item.caloriesEach, item.proteinEach)} per st`
                  : ""}
              </button>
            ))
        : null}

      {canSaveShake ? (
        <button
          type="button"
          className={styles.save}
          disabled={disabled || busy != null}
          onClick={saveShake}
        >
          Spara den här shaken
        </button>
      ) : null}
    </div>
  );
}

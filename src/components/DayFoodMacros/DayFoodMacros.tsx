"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button/Button";
import { Card } from "@/components/Card/Card";
import { Input } from "@/components/Input/Input";
import {
  saveDayFoodMacrosAction,
  suggestDayFoodMacrosAction,
} from "@/app/(app)/food-actions";
import {
  collectDayFoodItems,
  dayFoodDraftTotals,
  dayFoodField,
  type DayFoodItem,
} from "@/lib/day-food-macros";
import type { DailySnacks, MealEntry, MealKey } from "@/lib/habits";
import type { IntakeEntry, IntakeKind } from "@/lib/intake";
import { parseFoodMacros } from "@/lib/meal-log";
import styles from "./DayFoodMacros.module.scss";

interface DraftRow {
  id: string;
  label: string;
  description: string;
  calories: string;
  protein: string;
  note: string;
}

interface Props {
  date: string;
  meals: Record<MealKey, MealEntry | null>;
  snacks: DailySnacks;
  intake: Record<IntakeKind, IntakeEntry | null>;
}

const SUGGEST_TIMEOUT_MS = 45_000;

function draftsFromItems(items: DayFoodItem[]): DraftRow[] {
  return items.map((item) => ({
    id: item.id,
    label: item.label,
    description: item.description,
    calories: dayFoodField(item.calories),
    protein: dayFoodField(item.proteinG),
    note: "",
  }));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error("timeout"));
    }, ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function DayFoodMacros({ date, meals, snacks, intake }: Props) {
  const items = useMemo(
    () => collectDayFoodItems(meals, snacks, intake),
    [meals, snacks, intake],
  );
  const [open, setOpen] = useState(false);

  if (items.length === 0) return null;

  return (
    <div className={styles.wrap}>
      <button
        type="button"
        className={styles.launch}
        onClick={() => setOpen(true)}
      >
        Räkna protein och kalorier
      </button>
      {open ? (
        <DayFoodMacrosBox
          date={date}
          items={items}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}

function DayFoodMacrosBox({
  date,
  items,
  onClose,
}: {
  date: string;
  items: DayFoodItem[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<DraftRow[]>(() => draftsFromItems(items));
  const needsEstimate = items.some(
    (item) => item.calories == null && item.proteinG == null,
  );
  const [busy, setBusy] = useState<"suggest" | "save" | null>(
    needsEstimate ? "suggest" : null,
  );
  const [error, setError] = useState<string | null>(null);

  const applyEstimates = useCallback(async () => {
    setBusy("suggest");
    setError(null);
    try {
      const res = await withTimeout(
        suggestDayFoodMacrosAction({ localDate: date }),
        SUGGEST_TIMEOUT_MS,
      );
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const byId = new Map(res.estimates.map((row) => [row.id, row]));
      setRows((current) =>
        current.map((row) => {
          const estimate = byId.get(row.id);
          if (!estimate) return row;
          return {
            ...row,
            calories: dayFoodField(estimate.calories),
            protein: dayFoodField(estimate.proteinG),
            note: estimate.note,
          };
        }),
      );
    } catch {
      setError("Beräkningen tog för lång tid. Försök igen.");
    } finally {
      setBusy(null);
    }
  }, [date]);

  useEffect(() => {
    if (!needsEstimate) return;
    void applyEstimates();
  }, [applyEstimates, needsEstimate]);

  const totals = dayFoodDraftTotals(rows);

  const updateRow = (id: string, patch: Partial<DraftRow>) => {
    setRows((current) =>
      current.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  };

  const save = async () => {
    const payload: Array<{
      id: string;
      calories: number | null;
      proteinG: number | null;
    }> = [];
    for (const row of rows) {
      const macros = parseFoodMacros(row.calories, row.protein);
      if (!macros.ok) {
        setError(`${row.label}: ${macros.error}`);
        return;
      }
      payload.push({
        id: row.id,
        calories: macros.calories,
        proteinG: macros.proteinG,
      });
    }

    setBusy("save");
    setError(null);
    const res = await saveDayFoodMacrosAction({ localDate: date, items: payload });
    setBusy(null);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    router.refresh();
  };

  return (
    <Card className={styles.box} aria-labelledby="day-food-macros-title">
      <header className={styles.header}>
        <div className={styles.headerText}>
          <p className={styles.kicker}>Dagen</p>
          <h2 id="day-food-macros-title" className={styles.title}>
            Protein och kalorier
          </h2>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="Stäng"
        >
          ×
        </button>
      </header>

      {busy === "suggest" ? (
        <p className={styles.hint}>Räknar dagens måltider…</p>
      ) : (
        <p className={styles.hint}>
          Ändra siffrorna om något ser fel ut, och spara sedan.
        </p>
      )}
      {error ? <p className={styles.error}>{error}</p> : null}

      <ul className={styles.list}>
        {rows.map((row) => (
          <li key={row.id} className={styles.row}>
            <p className={styles.rowLabel}>{row.label}</p>
            <p className={styles.rowDesc}>{row.description}</p>
            <div className={styles.fields}>
              <Input
                label="Kalorier"
                inputMode="numeric"
                suffix="kcal"
                value={row.calories}
                disabled={busy != null}
                onChange={(event) =>
                  updateRow(row.id, { calories: event.target.value })
                }
              />
              <Input
                label="Protein"
                inputMode="numeric"
                suffix="g"
                value={row.protein}
                disabled={busy != null}
                onChange={(event) =>
                  updateRow(row.id, { protein: event.target.value })
                }
              />
            </div>
            {row.note ? <p className={styles.note}>{row.note}</p> : null}
          </li>
        ))}
      </ul>

      <div className={styles.total}>
        <p className={styles.totalLabel}>Totalt för dagen</p>
        <p className={styles.totalValue}>
          {totals.label ?? "Inga siffror än"}
        </p>
      </div>

      <footer className={styles.footer}>
        <Button
          type="button"
          variant="ghost"
          disabled={busy != null}
          onClick={() => void applyEstimates()}
        >
          Räkna om
        </Button>
        <Button
          type="button"
          disabled={busy === "suggest"}
          loading={busy === "save"}
          onClick={() => void save()}
        >
          Spara
        </Button>
      </footer>
    </Card>
  );
}

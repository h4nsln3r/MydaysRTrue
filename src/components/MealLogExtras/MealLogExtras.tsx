"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/Input/Input";
import { FoodMacroAssist } from "@/components/FoodMacroAssist/FoodMacroAssist";
import { DRINK_NOTE_MAX, FOOD_RATING_MAX, FOOD_RATING_MIN } from "@/lib/meal-log";
import type { SavedFoodKind } from "@/lib/saved-foods";
import styles from "./MealLogExtras.module.scss";

const WATER_PRESETS = [200, 330, 500];
const RATING_OPTIONS = Array.from(
  { length: FOOD_RATING_MAX - FOOD_RATING_MIN + 1 },
  (_, i) => FOOD_RATING_MIN + i,
);

interface MealLogExtrasProps {
  waterMl: string;
  drinkNote: string;
  rating: string;
  calories: string;
  protein: string;
  disabled?: boolean;
  /** Remount-style reset when the logged meal or day changes. */
  resetKey: string;
  /** When set, saved foods and Gemini can fill calories and protein. */
  description?: string;
  foodKind?: SavedFoodKind;
  onDescription?: (value: string) => void;
  onWaterMl: (value: string) => void;
  onDrinkNote: (value: string) => void;
  onRating: (value: string) => void;
  onCalories: (value: string) => void;
  onProtein: (value: string) => void;
}

export function MealLogExtras({
  waterMl,
  drinkNote,
  rating,
  calories,
  protein,
  disabled = false,
  resetKey,
  description,
  foodKind = "food",
  onDescription,
  onWaterMl,
  onDrinkNote,
  onRating,
  onCalories,
  onProtein,
}: MealLogExtrasProps) {
  const [drinkOpen, setDrinkOpen] = useState(
    () => waterMl.trim() !== "" || drinkNote.trim() !== "",
  );
  const [ratingOpen, setRatingOpen] = useState(() => rating !== "");

  useEffect(() => {
    setDrinkOpen(waterMl.trim() !== "" || drinkNote.trim() !== "");
    setRatingOpen(rating !== "");
    // Only reopen when switching entry. Typing should not collapse the section.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  return (
    <div className={styles.extras}>
      <section className={styles.extra}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={drinkOpen}
          onClick={() => setDrinkOpen((open) => !open)}
          disabled={disabled}
        >
          <span>Drack du något?</span>
          <span className={styles.chevron} aria-hidden>
            {drinkOpen ? "▴" : "▾"}
          </span>
        </button>
        {drinkOpen ? (
          <div className={styles.body}>
            <div className={styles.waterRow}>
              <Input
                label="Mängd"
                type="number"
                min={0}
                max={5000}
                step={50}
                inputMode="numeric"
                value={waterMl}
                onChange={(e) => onWaterMl(e.target.value)}
                placeholder="0"
                suffix="ml"
                disabled={disabled}
              />
              <div className={styles.presets}>
                {WATER_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={styles.preset}
                    aria-pressed={Number(waterMl) === preset}
                    onClick={() => onWaterMl(String(preset))}
                    disabled={disabled}
                  >
                    {preset}
                  </button>
                ))}
                {waterMl ? (
                  <button
                    type="button"
                    className={[styles.preset, styles.clear].join(" ")}
                    onClick={() => onWaterMl("")}
                    aria-label="Rensa mängd"
                    disabled={disabled}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            </div>
            <Input
              label="Vad drack du?"
              value={drinkNote}
              onChange={(e) => onDrinkNote(e.target.value)}
              placeholder="t.ex. vatten, kaffe, juice"
              maxLength={DRINK_NOTE_MAX}
              disabled={disabled}
            />
            <p className={styles.hint}>
              Valfritt. Mängden hamnar i drycklistan och räknas mot dagens vatten.
            </p>
          </div>
        ) : null}
      </section>

      <section className={styles.extra}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={ratingOpen}
          onClick={() => setRatingOpen((open) => !open)}
          disabled={disabled}
        >
          <span>Betyg på maten</span>
          <span className={styles.chevron} aria-hidden>
            {ratingOpen ? "▴" : "▾"}
          </span>
        </button>
        {ratingOpen ? (
          <div className={styles.body}>
            <label className={styles.ratingField}>
              <span className={styles.ratingLabel}>Betyg</span>
              <select
                className={styles.ratingSelect}
                value={rating}
                onChange={(e) => onRating(e.target.value)}
                disabled={disabled}
              >
                <option value="">Inget betyg</option>
                {RATING_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}/10
                  </option>
                ))}
              </select>
            </label>
            <p className={styles.hint}>Valfritt. Du behöver inte betygsätta.</p>
          </div>
        ) : null}
      </section>

      <FoodMacroFields
        calories={calories}
        protein={protein}
        disabled={disabled}
        resetKey={resetKey}
        description={description}
        foodKind={foodKind}
        onDescription={onDescription}
        onCalories={onCalories}
        onProtein={onProtein}
      />
    </div>
  );
}

interface FoodMacroFieldsProps {
  calories: string;
  protein: string;
  disabled?: boolean;
  resetKey: string;
  description?: string;
  foodKind?: SavedFoodKind;
  /** Used to split a saved shake batch into the one drink being logged. */
  localDate?: string;
  onDescription?: (value: string) => void;
  onCalories: (value: string) => void;
  onProtein: (value: string) => void;
}

/** Optional calories and protein. Either field, both, or neither may be filled in. */
export function FoodMacroFields({
  calories,
  protein,
  disabled = false,
  resetKey,
  description,
  foodKind = "food",
  localDate,
  onDescription,
  onCalories,
  onProtein,
}: FoodMacroFieldsProps) {
  const [open, setOpen] = useState(
    () => calories.trim() !== "" || protein.trim() !== "",
  );
  const [suggestNonce, setSuggestNonce] = useState(0);
  const edited = useRef(false);
  const resetSeen = useRef(resetKey);
  const baselineDescription = useRef(description ?? "");
  const trackedDescription = useRef(description ?? "");
  const assist = description != null;

  if (resetSeen.current !== resetKey) {
    resetSeen.current = resetKey;
    baselineDescription.current = description ?? "";
    trackedDescription.current = description ?? "";
    edited.current = false;
  }
  if ((description ?? "") !== trackedDescription.current) {
    trackedDescription.current = description ?? "";
    edited.current = false;
  }
  const armed = (description ?? "") !== baselineDescription.current;

  useEffect(() => {
    setOpen(calories.trim() !== "" || protein.trim() !== "");
    // Only reopen when switching entry. Typing should not collapse the section.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  useEffect(() => {
    if (calories.trim() !== "" || protein.trim() !== "") setOpen(true);
  }, [calories, protein]);

  const canSuggest = assist && description.trim().length >= 2;

  return (
    <section className={styles.extra}>
      <div className={styles.toggleRow}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          onClick={() => setOpen((next) => !next)}
          disabled={disabled}
        >
          <span>Kalorier och protein</span>
          <span className={styles.chevron} aria-hidden>
            {open ? "▴" : "▾"}
          </span>
        </button>
        {canSuggest ? (
          <button
            type="button"
            className={styles.suggest}
            disabled={disabled}
            onClick={() => {
              setOpen(true);
              setSuggestNonce((nonce) => nonce + 1);
            }}
          >
            Föreslå
          </button>
        ) : null}
      </div>
      {assist || open ? (
        <div className={open ? styles.body : styles.assistHidden}>
          {assist ? (
            <FoodMacroAssist
              description={description}
              kind={foodKind}
              calories={calories}
              protein={protein}
              disabled={disabled}
              localDate={localDate}
              armed={armed}
              allowAuto={!edited.current}
              suggestNonce={suggestNonce}
              onCalories={onCalories}
              onProtein={onProtein}
              onDescription={onDescription}
            />
          ) : null}
          {open ? (
            <>
              <div className={styles.macroRow}>
                <Input
                  label="Kalorier"
                  type="number"
                  min={0}
                  max={20000}
                  step={1}
                  inputMode="numeric"
                  value={calories}
                  onChange={(e) => {
                    edited.current = true;
                    onCalories(e.target.value);
                  }}
                  placeholder="0"
                  suffix="kcal"
                  disabled={disabled}
                />
                <Input
                  label="Protein"
                  type="number"
                  min={0}
                  max={1000}
                  step={1}
                  inputMode="numeric"
                  value={protein}
                  onChange={(e) => {
                    edited.current = true;
                    onProtein(e.target.value);
                  }}
                  placeholder="0"
                  suffix="g"
                  disabled={disabled}
                />
              </div>
              <p className={styles.hint}>
                {assist
                  ? "Sparade saker fylls i av sig själva. Föreslå frågar Gemini."
                  : "Valfritt. Fyll i en, båda eller ingen."}
              </p>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

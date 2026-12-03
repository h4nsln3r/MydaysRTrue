"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  deleteSavedFoodAction,
  deleteShakeIngredientAction,
  saveSavedFoodAction,
  saveShakeIngredientAction,
  suggestIngredientMacrosAction,
} from "@/app/(app)/food-actions";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { foodMacroLabel } from "@/lib/meal-log";
import {
  FOOD_AMOUNT_UNITS,
  formatFoodAmount,
  shareOfBatch,
  type SavedFood,
  type SavedFoodIngredient,
} from "@/lib/saved-foods";
import styles from "../profile.module.scss";

interface Props {
  foods: SavedFood[];
  ingredients: SavedFoodIngredient[];
  servings: number | null;
}

function asNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asAmount(value: string): number | null {
  const trimmed = value.trim().replace(",", ".");
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function SavedFoodLibrary({ foods, ingredients, servings }: Props) {
  const shakes = foods.filter((food) => food.kind === "shake");
  const other = foods.filter((food) => food.kind === "food");

  return (
    <div className={styles.stack}>
      <section className={styles.stack}>
        <div>
          <h2 className={styles.h3}>Veckans shake</h2>
          <p className={styles.muted}>
            Bygg receptet en rad i taget. När du gör shaken och skriver hur
            många det blev delas hela satsen på det antalet. En shake du
            dricker får den delen.
          </p>
        </div>
        {shakes.length === 0 ? <NewShakeForm /> : null}
        {shakes.map((shake) => (
          <ShakeRecipe
            key={shake.id}
            shake={shake}
            servings={servings}
            ingredients={ingredients.filter((item) => item.savedFoodId === shake.id)}
          />
        ))}
      </section>

      <section className={styles.stack}>
        <div>
          <h2 className={styles.h3}>Annan mat</h2>
          <p className={styles.muted}>
            Det här är maten som sparas när du trycker Spara på en måltid, och
            mat du lägger in själv. Den ligger på ditt konto. Nästa gång du
            skriver samma namn fylls kalorier och protein i automatiskt.
          </p>
        </div>
        <FoodList foods={other} />
      </section>
    </div>
  );
}

function NewShakeForm() {
  const router = useRouter();
  const [name, setName] = useState("Veckans shake");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const create = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveSavedFoodAction({
        name,
        kind: "shake",
        calories: 0,
        proteinG: 0,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <form className={styles.foodAddForm} onSubmit={create}>
      {error ? <p className={styles.error}>{error}</p> : null}
      <Input
        label="Namn"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={80}
        required
        disabled={pending}
      />
      <Button type="submit" variant="primary" size="md" loading={pending}>
        Skapa shaken
      </Button>
    </form>
  );
}

function ShakeRecipe({
  shake,
  ingredients,
  servings,
}: {
  shake: SavedFood;
  ingredients: SavedFoodIngredient[];
  servings: number | null;
}) {
  const router = useRouter();
  const [name, setName] = useState(shake.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const batchCalories =
    ingredients.length > 0
      ? ingredients.some((item) => item.calories != null)
        ? ingredients.reduce((sum, item) => sum + (item.calories ?? 0), 0)
        : null
      : shake.calories;
  const batchProtein =
    ingredients.length > 0
      ? ingredients.some((item) => item.proteinG != null)
        ? ingredients.reduce((sum, item) => sum + (item.proteinG ?? 0), 0)
        : null
      : shake.proteinG;
  const total = foodMacroLabel(batchCalories, batchProtein);
  const portion =
    servings != null
      ? foodMacroLabel(
          shareOfBatch(batchCalories, servings),
          shareOfBatch(batchProtein, servings),
        )
      : null;

  const rename = (event: React.FormEvent) => {
    event.preventDefault();
    if (name.trim() === shake.name) return;
    setError(null);
    startTransition(async () => {
      const res = await saveSavedFoodAction({
        id: shake.id,
        name,
        kind: "shake",
        calories: shake.calories,
        proteinG: shake.proteinG,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  };

  const remove = () => {
    setError(null);
    startTransition(async () => {
      const res = await deleteSavedFoodAction({ id: shake.id });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className={styles.foodCard}>
      <form className={styles.foodRename} onSubmit={rename}>
        <Input
          label="Namn på shaken"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={80}
          disabled={pending}
        />
        {name.trim() !== shake.name ? (
          <Button type="submit" variant="outline" size="md" loading={pending}>
            Spara namn
          </Button>
        ) : null}
      </form>
      {error ? <p className={styles.error}>{error}</p> : null}
      <p className={styles.foodTotal}>
        {total ? `${total} hela satsen` : "Inga siffror än"}
      </p>
      {portion ? (
        <p className={styles.muted}>1 av {servings}: {portion}</p>
      ) : (
        <p className={styles.muted}>
          Antalet du skriver på Gör shake delar satsen när du dricker en.
        </p>
      )}
      {ingredients.length > 0 ? (
        <ol className={styles.recipeList}>
          {ingredients.map((item, index) => (
            <RecipeLine key={item.id} index={index} shakeId={shake.id} item={item} />
          ))}
        </ol>
      ) : (
        <p className={styles.muted}>Inga rader än. Börja med första saken.</p>
      )}
      <IngredientForm shakeId={shake.id} lineNumber={ingredients.length + 1} />
      <button type="button" className={styles.mealBoxStockRemove} onClick={remove} disabled={pending}>
        Ta bort shaken
      </button>
    </div>
  );
}

function RecipeLine({
  index,
  shakeId,
  item,
}: {
  index: number;
  shakeId: string;
  item: SavedFoodIngredient;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const amount =
    item.amount != null && item.unit
      ? `${formatFoodAmount(item.amount)} ${item.unit}`
      : null;
  const macros = foodMacroLabel(item.calories, item.proteinG, "compact");
  const detail = [amount, macros].filter(Boolean).join(" · ");

  const remove = () => {
    setError(null);
    startTransition(async () => {
      const res = await deleteShakeIngredientAction({ id: item.id, shakeId });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  };

  if (editing) {
    return (
      <li className={styles.recipeEdit}>
        <p className={styles.recipeStep}>Rad {index + 1}</p>
        <IngredientRow
          shakeId={shakeId}
          item={item}
          onSaved={() => setEditing(false)}
          onCancel={() => setEditing(false)}
        />
      </li>
    );
  }

  return (
    <li className={styles.recipeLine}>
      <span className={styles.recipeIndex}>{index + 1}</span>
      <span className={styles.recipeBody}>
        <span className={styles.recipeName}>{item.name}</span>
        {detail ? <span className={styles.muted}>{detail}</span> : null}
        {error ? <span className={styles.error}>{error}</span> : null}
      </span>
      <span className={styles.recipeActions}>
        <button
          type="button"
          className={styles.recipeAction}
          onClick={() => setEditing(true)}
          disabled={pending}
        >
          Ändra
        </button>
        <button
          type="button"
          className={styles.mealBoxStockRemove}
          onClick={remove}
          disabled={pending}
        >
          Ta bort
        </button>
      </span>
    </li>
  );
}

function IngredientRow({
  shakeId,
  item,
  onSaved,
  onCancel,
}: {
  shakeId: string;
  item: SavedFoodIngredient;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(item.name);
  const [amount, setAmount] = useState(item.amount == null ? "" : formatFoodAmount(item.amount));
  const [unit, setUnit] = useState(item.unit ?? "");
  const [calories, setCalories] = useState(item.calories == null ? "" : String(item.calories));
  const [protein, setProtein] = useState(item.proteinG == null ? "" : String(item.proteinG));
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [suggesting, setSuggesting] = useState(false);
  const dirty =
    name !== item.name ||
    amount !== (item.amount == null ? "" : formatFoodAmount(item.amount)) ||
    unit !== (item.unit ?? "") ||
    calories !== (item.calories == null ? "" : String(item.calories)) ||
    protein !== (item.proteinG == null ? "" : String(item.proteinG));

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveShakeIngredientAction({
        id: item.id,
        shakeId,
        name,
        amount: asAmount(amount),
        unit,
        calories: asNumber(calories),
        proteinG: asNumber(protein),
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onSaved();
      router.refresh();
    });
  };

  const suggest = () => {
    setError(null);
    setSuggesting(true);
    void suggestIngredientMacrosAction({
      name,
      amount: asAmount(amount),
      unit,
    }).then((res) => {
      setSuggesting(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setCalories(res.calories == null ? "" : String(res.calories));
      setProtein(res.proteinG == null ? "" : String(res.proteinG));
      setNote(res.note || "Uppskattning. Ändra om det inte stämmer.");
    });
  };

  return (
    <form className={styles.foodRow} onSubmit={save}>
        <Input
          label="I shaken"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={80}
          disabled={pending || suggesting}
        />
        <AmountFields
          amount={amount}
          unit={unit}
          disabled={pending || suggesting}
          onAmount={setAmount}
          onUnit={setUnit}
        />
        <div className={styles.foodMacroRow}>
          <Input
            label="Kalorier"
            type="number"
            min={0}
            max={20000}
            step={1}
            inputMode="numeric"
            value={calories}
            onChange={(event) => setCalories(event.target.value)}
            suffix="kcal"
            disabled={pending || suggesting}
          />
          <Input
            label="Protein"
            type="number"
            min={0}
            max={1000}
            step={1}
            inputMode="numeric"
            value={protein}
            onChange={(event) => setProtein(event.target.value)}
            suffix="g"
            disabled={pending || suggesting}
          />
        </div>
        {note ? <p className={styles.muted}>{note}</p> : null}
        <div className={styles.recipeButtons}>
          <Button
            type="button"
            variant="outline"
            size="md"
            loading={suggesting}
            disabled={pending || !name.trim() || !amount.trim() || !unit.trim()}
            onClick={suggest}
          >
            Räkna ut
          </Button>
          {dirty ? (
            <Button type="submit" variant="primary" size="md" loading={pending} disabled={suggesting}>
              Spara
            </Button>
          ) : null}
          <button type="button" className={styles.recipeAction} onClick={onCancel} disabled={pending || suggesting}>
            Stäng
          </button>
        </div>
        {error ? <p className={styles.error}>{error}</p> : null}
    </form>
  );
}

function AmountFields({
  amount,
  unit,
  disabled,
  onAmount,
  onUnit,
}: {
  amount: string;
  unit: string;
  disabled: boolean;
  onAmount: (value: string) => void;
  onUnit: (value: string) => void;
}) {
  return (
    <div className={styles.foodAmount}>
      <div className={styles.foodMacroRow}>
        <Input
          label="Mängd"
          type="number"
          min={0}
          max={100000}
          step="any"
          inputMode="decimal"
          value={amount}
          onChange={(event) => onAmount(event.target.value)}
          placeholder="3"
          disabled={disabled}
        />
        <Input
          label="Enhet"
          value={unit}
          onChange={(event) => onUnit(event.target.value)}
          placeholder="dl, g, ml…"
          maxLength={16}
          disabled={disabled}
        />
      </div>
      <div className={styles.unitChoices}>
        {FOOD_AMOUNT_UNITS.map((choice) => (
          <button
            key={choice}
            type="button"
            className={
              unit.trim().toLowerCase() === choice ? styles.unitChoiceOn : styles.unitChoice
            }
            disabled={disabled}
            onClick={() => onUnit(choice)}
          >
            {choice}
          </button>
        ))}
      </div>
    </div>
  );
}

function IngredientForm({
  shakeId,
  lineNumber,
}: {
  shakeId: string;
  lineNumber: number;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState("");
  const [calories, setCalories] = useState("");
  const [protein, setProtein] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"suggest" | "save" | null>(null);

  const suggest = async (): Promise<
    { calories: number | null; proteinG: number | null } | null
  > => {
    setError(null);
    setBusy("suggest");
    const res = await suggestIngredientMacrosAction({
      name,
      amount: asAmount(amount),
      unit,
    });
    setBusy(null);
    if (!res.ok) {
      setError(res.error);
      return null;
    }
    setCalories(res.calories == null ? "" : String(res.calories));
    setProtein(res.proteinG == null ? "" : String(res.proteinG));
    setNote(res.note || "Uppskattning. Ändra om det inte stämmer.");
    return { calories: res.calories, proteinG: res.proteinG };
  };

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    void (async () => {
      let caloriesValue = asNumber(calories);
      let proteinValue = asNumber(protein);
      if (caloriesValue == null && proteinValue == null) {
        const suggested = await suggest();
        if (!suggested) return;
        caloriesValue = suggested.calories;
        proteinValue = suggested.proteinG;
      }
      setBusy("save");
      const res = await saveShakeIngredientAction({
        shakeId,
        name,
        amount: asAmount(amount),
        unit,
        calories: caloriesValue,
        proteinG: proteinValue,
      });
      setBusy(null);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setName("");
      setAmount("");
      setUnit("");
      setCalories("");
      setProtein("");
      setNote(null);
      router.refresh();
    })();
  };

  return (
    <form className={styles.recipeDraft} onSubmit={add}>
      <p className={styles.recipeStep}>Rad {lineNumber}</p>
      <Input
        label="Vad"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="t.ex. kvarg, banan, havre"
        maxLength={80}
        disabled={busy != null}
      />
      <AmountFields
        amount={amount}
        unit={unit}
        disabled={busy != null}
        onAmount={setAmount}
        onUnit={setUnit}
      />
      <div className={styles.foodMacroRow}>
        <Input
          label="Kalorier"
          type="number"
          min={0}
          max={20000}
          step={1}
          inputMode="numeric"
          value={calories}
          onChange={(event) => setCalories(event.target.value)}
          suffix="kcal"
          disabled={busy != null}
        />
        <Input
          label="Protein"
          type="number"
          min={0}
          max={1000}
          step={1}
          inputMode="numeric"
          value={protein}
          onChange={(event) => setProtein(event.target.value)}
          suffix="g"
          disabled={busy != null}
        />
      </div>
      {note ? <p className={styles.muted}>{note}</p> : null}
      <p className={styles.muted}>
        Tomma siffror räknas ut när raden läggs till. Ändra dem här, eller på raden efteråt.
      </p>
      {error ? <p className={styles.error}>{error}</p> : null}
      <div className={styles.recipeButtons}>
        <Button
          type="button"
          variant="outline"
          size="md"
          loading={busy === "suggest"}
          disabled={busy != null || !name.trim() || !amount.trim() || !unit.trim()}
          onClick={() => void suggest()}
        >
          Räkna ut
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="md"
          loading={busy === "save"}
          disabled={busy != null || !name.trim() || !amount.trim() || !unit.trim()}
        >
          Lägg till raden
        </Button>
      </div>
    </form>
  );
}

function FoodList({ foods }: { foods: SavedFood[] }) {
  return (
    <div className={styles.stack}>
      {foods.length === 0 ? (
        <p className={styles.muted}>Ingen mat sparad än.</p>
      ) : (
        <ul className={styles.foodList}>
          {foods.map((food) => (
            <FoodRow key={food.id} food={food} />
          ))}
        </ul>
      )}
      <NewFoodForm />
    </div>
  );
}

function FoodRow({ food }: { food: SavedFood }) {
  const router = useRouter();
  const [name, setName] = useState(food.name);
  const [calories, setCalories] = useState(food.calories == null ? "" : String(food.calories));
  const [protein, setProtein] = useState(food.proteinG == null ? "" : String(food.proteinG));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty =
    name !== food.name ||
    calories !== (food.calories == null ? "" : String(food.calories)) ||
    protein !== (food.proteinG == null ? "" : String(food.proteinG));

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveSavedFoodAction({
        id: food.id,
        name,
        kind: "food",
        calories: asNumber(calories),
        proteinG: asNumber(protein),
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  };

  const remove = () => {
    setError(null);
    startTransition(async () => {
      const res = await deleteSavedFoodAction({ id: food.id });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <li>
      <form className={styles.foodRow} onSubmit={save}>
        <Input
          label="Mat"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={80}
          disabled={pending}
        />
        <div className={styles.foodMacroRow}>
          <Input
            label="Kalorier per st"
            type="number"
            min={0}
            max={20000}
            step={1}
            inputMode="numeric"
            value={calories}
            onChange={(event) => setCalories(event.target.value)}
            suffix="kcal"
            disabled={pending}
          />
          <Input
            label="Protein per st"
            type="number"
            min={0}
            max={1000}
            step={1}
            inputMode="numeric"
            value={protein}
            onChange={(event) => setProtein(event.target.value)}
            suffix="g"
            disabled={pending}
          />
        </div>
        <div className={styles.foodRowActions}>
          {dirty ? (
            <Button type="submit" variant="outline" size="md" loading={pending}>
              Spara
            </Button>
          ) : null}
          <button type="button" className={styles.mealBoxStockRemove} onClick={remove} disabled={pending}>
            Ta bort
          </button>
        </div>
        {error ? <p className={styles.error}>{error}</p> : null}
      </form>
    </li>
  );
}

function NewFoodForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [calories, setCalories] = useState("");
  const [protein, setProtein] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveSavedFoodAction({
        name,
        kind: "food",
        calories: asNumber(calories),
        proteinG: asNumber(protein),
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setName("");
      setCalories("");
      setProtein("");
      router.refresh();
    });
  };

  return (
    <form className={styles.foodAddForm} onSubmit={add}>
      <Input
        label="Ny mat"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="t.ex. ägg"
        maxLength={80}
        disabled={pending}
      />
      <div className={styles.foodMacroRow}>
        <Input
          label="Kalorier per st"
          type="number"
          min={0}
          max={20000}
          step={1}
          inputMode="numeric"
          value={calories}
          onChange={(event) => setCalories(event.target.value)}
          suffix="kcal"
          disabled={pending}
        />
        <Input
          label="Protein per st"
          type="number"
          min={0}
          max={1000}
          step={1}
          inputMode="numeric"
          value={protein}
          onChange={(event) => setProtein(event.target.value)}
          suffix="g"
          disabled={pending}
        />
      </div>
      {error ? <p className={styles.error}>{error}</p> : null}
      <Button type="submit" variant="primary" size="md" loading={pending} disabled={!name.trim()}>
        Spara maten
      </Button>
    </form>
  );
}

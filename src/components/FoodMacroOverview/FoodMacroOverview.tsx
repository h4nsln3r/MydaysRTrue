import { addDaysISO, formatDayShort, formatWeekdayShort } from "@/lib/date";
import {
  foodMacroAverageLabel,
  summarizeFoodMacros,
  type FoodMacroPoint,
} from "@/lib/food-macros";
import { foodMacroLabel } from "@/lib/meal-log";
import styles from "./FoodMacroOverview.module.scss";

interface Props {
  title: string;
  start: string;
  end: string;
  today: string;
  points: FoodMacroPoint[];
  /** One cell per day, or one cell per month. */
  grain: "day" | "month";
}

const MONTH_SHORT = [
  "jan",
  "feb",
  "mar",
  "apr",
  "maj",
  "jun",
  "jul",
  "aug",
  "sep",
  "okt",
  "nov",
  "dec",
];

export function FoodMacroOverview({
  title,
  start,
  end,
  today,
  points,
  grain,
}: Props) {
  const summary = summarizeFoodMacros(points, today);
  if (!summary) return null;

  const byDate = new Map(points.map((point) => [point.date, point]));
  const cells = grain === "month" ? monthCells(start, end, points, today) : dayCells(start, end, byDate, today);
  const average = foodMacroAverageLabel(summary);
  const missing =
    summary.missing > 0
      ? `saknas på ${summary.missing} ${summary.missing === 1 ? "sak" : "saker"}`
      : null;
  const total = foodMacroLabel(summary.calories, summary.proteinG) ?? "Inga siffror än";

  return (
    <section className={styles.wrap} aria-label={title}>
      <header className={styles.header}>
        <h2 className={styles.title}>{title}</h2>
        <p className={styles.totals}>
          <span>{total}</span>
          {average ? <span className={styles.hint}>{average}</span> : null}
          {missing ? <span className={styles.hint}>{missing}</span> : null}
        </p>
      </header>
      <ol className={styles.cells}>
        {cells.map((cell) => (
          <li
            key={cell.id}
            className={[
              styles.cell,
              cell.future ? styles.cellFuture : "",
              cell.today ? styles.cellToday : "",
            ]
              .filter(Boolean)
              .join(" ")}
            title={cell.title}
          >
            <span className={styles.cellLabel}>{cell.label}</span>
            <span className={styles.cellValue}>{cell.value}</span>
            {cell.protein ? <span className={styles.cellProtein}>{cell.protein}</span> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

interface Cell {
  id: string;
  label: string;
  value: string;
  protein: string | null;
  title: string;
  future: boolean;
  today: boolean;
}

function dayCells(
  start: string,
  end: string,
  byDate: Map<string, FoodMacroPoint>,
  today: string,
): Cell[] {
  const cells: Cell[] = [];
  for (let date = start; date <= end && cells.length < 370; date = addDaysISO(date, 1)) {
    cells.push(
      cellFor(
        date,
        date,
        byDate.get(date),
        today,
        `${formatWeekdayShort(date)} ${formatDayShort(date)}`,
      ),
    );
  }
  return cells;
}

function monthCells(
  start: string,
  end: string,
  points: FoodMacroPoint[],
  today: string,
): Cell[] {
  const cells: Cell[] = [];
  let cursor = `${start.slice(0, 7)}-01`;
  const last = end.slice(0, 7);
  while (cursor.slice(0, 7) <= last && cells.length < 24) {
    const key = cursor.slice(0, 7);
    const inMonth = points.filter((point) => point.date.startsWith(key));
    const summary = summarizeFoodMacros(inMonth, today);
    const monthIndex = Number(key.slice(5, 7)) - 1;
    const label = MONTH_SHORT[monthIndex] ?? key;
    const future = `${key}-01` > today;
    cells.push({
      id: key,
      label,
      value: summary?.calories != null ? summary.calories.toLocaleString("sv-SE") : "—",
      protein: summary?.proteinG != null ? `${summary.proteinG.toLocaleString("sv-SE")} g` : null,
      title: summary
        ? `${label}: ${foodMacroLabel(summary.calories, summary.proteinG)}`
        : label,
      future,
      today: today.startsWith(key),
    });
    const month = Number(key.slice(5, 7));
    const year = Number(key.slice(0, 4));
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    cursor = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;
  }
  return cells;
}

function cellFor(
  id: string,
  date: string,
  point: FoodMacroPoint | undefined,
  today: string,
  label: string,
): Cell {
  const future = date > today;
  const full = point ? foodMacroLabel(point.calories, point.proteinG) : null;
  return {
    id,
    label: `${formatWeekdayShort(date)} ${Number(date.slice(8))}`,
    value: point?.calories != null ? point.calories.toLocaleString("sv-SE") : "—",
    protein: point?.proteinG != null ? `${point.proteinG.toLocaleString("sv-SE")} g` : null,
    title: full ? `${label}: ${full}` : label,
    future,
    today: date === today,
  };
}

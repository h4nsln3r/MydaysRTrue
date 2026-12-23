// Compact sections for logged life data that sits outside the diary weeks.

import {
  addDaysISO,
  formatDayShort,
  formatWeekLabel,
  parseLocalISO,
  weekStartISO,
} from "@/lib/date";

export interface DiaryAskMeal {
  date: string;
  meal: "breakfast" | "lunch" | "dinner";
  description: string;
  rating: number | null;
  calories: number | null;
  proteinG: number | null;
  restaurant: string | null;
  drinkNote: string | null;
}

export interface DiaryAskSnack {
  date: string;
  description: string;
  rating: number | null;
  calories: number | null;
  proteinG: number | null;
}

export interface DiaryAskIntake {
  date: string;
  kind: "fruit" | "creatine" | "vitamin" | "shake";
  description: string;
  calories: number | null;
  proteinG: number | null;
}

export interface DiaryAskActivity {
  date: string;
  steps: number | null;
  activityHours: number | null;
}

export interface DiaryAskWeight {
  date: string;
  kg: number;
}

export interface DiaryAskWaterDay {
  date: string;
  ml: number;
  notes: string[];
}

export interface DiaryAskHabitCheck {
  date: string;
  label: string;
  status: "yes" | "half" | "no";
  note: string | null;
}

export interface DiaryAskSmoke {
  date: string;
  nicotine: "yes" | "half" | "no" | null;
  cannabis: "yes" | "half" | "no" | null;
}

export interface DiaryAskGames {
  date: string;
  chess: boolean;
  duolingo: boolean;
  pokemon: boolean;
}

export interface DiaryAskTaskDone {
  date: string;
  title: string;
  note: string | null;
  amountKr: number | null;
  extra: string | null;
}

export interface DiaryAskBill {
  monthStart: string;
  title: string;
  amountKr: number | null;
  note: string | null;
}

export interface DiaryAskFinance {
  monthStart: string;
  totalKr: number;
  parts: string;
  note: string | null;
}

export interface DiaryAskCoding {
  title: string;
  status: string;
  description: string | null;
  versions: string[];
}

export interface DiaryAskOtherMedia {
  date: string;
  label: string;
  note: string;
}

export interface DiaryAskTripNote {
  date: string;
  body: string;
}

export interface DiaryAskAddition {
  date: string;
  body: string;
}

export interface DiaryAskDomains {
  meals: DiaryAskMeal[];
  snacks: DiaryAskSnack[];
  intake: DiaryAskIntake[];
  activity: DiaryAskActivity[];
  weight: DiaryAskWeight[];
  water: DiaryAskWaterDay[];
  habits: DiaryAskHabitCheck[];
  smoke: DiaryAskSmoke[];
  games: DiaryAskGames[];
  tasks: DiaryAskTaskDone[];
  bills: DiaryAskBill[];
  finance: DiaryAskFinance[];
  coding: DiaryAskCoding[];
  otherMedia: DiaryAskOtherMedia[];
  trips: DiaryAskTripNote[];
  additions: DiaryAskAddition[];
}

const DOMAIN_BUDGET = 72_000;
const MEAL_LABEL = {
  breakfast: "frukost",
  lunch: "lunch",
  dinner: "middag",
} as const;
const INTAKE_LABEL = {
  fruit: "frukt",
  creatine: "kreatin",
  vitamin: "vitaminer",
  shake: "shake",
} as const;
const STATUS_LABEL = { yes: "ja", half: "halv", no: "nej" } as const;

export function emptyDiaryAskDomains(): DiaryAskDomains {
  return {
    meals: [],
    snacks: [],
    intake: [],
    activity: [],
    weight: [],
    water: [],
    habits: [],
    smoke: [],
    games: [],
    tasks: [],
    bills: [],
    finance: [],
    coding: [],
    otherMedia: [],
    trips: [],
    additions: [],
  };
}

export function diaryAskDomainsHaveMaterial(domains: DiaryAskDomains): boolean {
  return Object.values(domains).some((rows) => rows.length > 0);
}

export function buildDiaryAskDomainLines(
  domains: DiaryAskDomains,
  through: string,
): string[] {
  const detailed = [
    ...foodLines(domains, through, true),
    ...bodyLines(domains, through, true),
    ...habitLines(domains, through, true),
    ...taskLines(domains, through, true),
    ...moneyLines(domains, through),
    ...otherLines(domains, through),
  ];
  if (joinLength(detailed) <= DOMAIN_BUDGET) return detailed;

  const compact = [
    ...foodLines(domains, through, false),
    ...bodyLines(domains, through, false),
    ...habitLines(domains, through, false),
    ...taskLines(domains, through, false),
    ...moneyLines(domains, through),
    ...otherLines(domains, through),
  ];
  if (joinLength(compact) <= DOMAIN_BUDGET) return compact;
  return compact.slice(0, Math.max(20, Math.floor(compact.length * 0.7)));
}

function foodLines(domains: DiaryAskDomains, through: string, detailed: boolean): string[] {
  const days = new Map<string, string[]>();
  const push = (date: string, bit: string) => {
    if (!inRange(date, through) || !bit) return;
    const list = days.get(date) ?? [];
    list.push(bit);
    days.set(date, list);
  };

  for (const meal of domains.meals) {
    const bits = [
      MEAL_LABEL[meal.meal],
      clip(meal.description, detailed ? 70 : 36),
      meal.restaurant ? clip(meal.restaurant, 28) : "",
      meal.rating != null ? `${meal.rating}/10` : "",
      meal.calories != null ? `${Math.round(meal.calories)} kcal` : "",
      meal.proteinG != null ? `${Math.round(meal.proteinG)} g protein` : "",
      meal.drinkNote ? clip(meal.drinkNote, 28) : "",
    ].filter(Boolean);
    push(meal.date, bits.join(" "));
  }
  for (const snack of domains.snacks) {
    const bits = [
      "mellanmål",
      clip(snack.description, detailed ? 50 : 28),
      snack.rating != null ? `${snack.rating}/10` : "",
      snack.calories != null ? `${Math.round(snack.calories)} kcal` : "",
    ].filter(Boolean);
    push(snack.date, bits.join(" "));
  }
  for (const row of domains.intake) {
    const bits = [
      INTAKE_LABEL[row.kind],
      clip(row.description, 36),
      row.calories != null ? `${Math.round(row.calories)} kcal` : "",
      row.proteinG != null ? `${Math.round(row.proteinG)} g protein` : "",
    ].filter(Boolean);
    push(row.date, bits.join(" "));
  }

  if (days.size === 0) return [];
  const lines = ["Mat och intag:"];
  if (detailed) {
    for (const date of [...days.keys()].sort()) {
      lines.push(`- ${formatDayShort(date)}: ${days.get(date)!.join("; ")}`);
    }
    return lines;
  }

  const weeks = groupByWeek([...days.keys()]);
  for (const week of weeks) {
    let meals = 0;
    let kcal = 0;
    let protein = 0;
    let rated = 0;
    for (const date of week.dates) {
      for (const meal of domains.meals.filter((row) => row.date === date)) {
        meals += 1;
        if (meal.calories != null) kcal += meal.calories;
        if (meal.proteinG != null) protein += meal.proteinG;
        if (meal.rating != null) rated += 1;
      }
    }
    lines.push(
      `- ${formatWeekLabel(week.weekStart)}: ${meals} mål` +
        (kcal > 0 ? `, ${Math.round(kcal)} kcal` : "") +
        (protein > 0 ? `, ${Math.round(protein)} g protein` : "") +
        (rated > 0 ? `, ${rated} med betyg` : ""),
    );
  }
  return lines;
}

function bodyLines(domains: DiaryAskDomains, through: string, detailed: boolean): string[] {
  const lines: string[] = [];
  const activity = domains.activity.filter((row) => inRange(row.date, through));
  const weight = domains.weight.filter((row) => inRange(row.date, through));
  const water = domains.water.filter((row) => inRange(row.date, through));
  if (activity.length === 0 && weight.length === 0 && water.length === 0) return [];

  lines.push("Kropp:");
  if (weight.length > 0) {
    const ordered = [...weight].sort((a, b) => a.date.localeCompare(b.date));
    const first = ordered[0]!;
    const last = ordered[ordered.length - 1]!;
    lines.push(
      `- Vikt ${ordered.length} ${ordered.length === 1 ? "vägning" : "vägningar"}, först ${formatKg(first.kg)} ${formatDayShort(first.date)}, senast ${formatKg(last.kg)} ${formatDayShort(last.date)}`,
    );
    if (detailed) {
      for (const row of ordered) {
        lines.push(`- ${formatDayShort(row.date)} vikt ${formatKg(row.kg)}`);
      }
    }
  }

  if (activity.length > 0) {
    if (detailed) {
      for (const row of [...activity].sort((a, b) => a.date.localeCompare(b.date))) {
        const bits = [
          row.steps != null ? `${row.steps} steg` : "",
          row.activityHours != null ? `${trimNum(row.activityHours)} h aktivitet` : "",
        ].filter(Boolean);
        if (bits.length > 0) lines.push(`- ${formatDayShort(row.date)} ${bits.join(", ")}`);
      }
    } else {
      for (const week of groupByWeek(activity.map((row) => row.date))) {
        const rows = activity.filter((row) => week.dates.includes(row.date));
        const steps = rows.filter((row) => row.steps != null);
        const hours = rows.reduce((sum, row) => sum + (row.activityHours ?? 0), 0);
        const avg =
          steps.length > 0
            ? Math.round(steps.reduce((sum, row) => sum + (row.steps ?? 0), 0) / steps.length)
            : null;
        lines.push(
          `- ${formatWeekLabel(week.weekStart)}: ` +
            (avg != null ? `steg snitt ${avg}` : "inga steg") +
            (hours > 0 ? `, ${trimNum(hours)} h aktivitet` : ""),
        );
      }
    }
  }

  if (water.length > 0) {
    if (detailed) {
      for (const row of [...water].sort((a, b) => a.date.localeCompare(b.date))) {
        const notes = row.notes.map((note) => clip(note, 40)).filter(Boolean);
        lines.push(
          `- ${formatDayShort(row.date)} vatten ${row.ml} ml` +
            (notes.length > 0 ? ` (${notes.join("; ")})` : ""),
        );
      }
    } else {
      for (const week of groupByWeek(water.map((row) => row.date))) {
        const rows = water.filter((row) => week.dates.includes(row.date));
        const total = rows.reduce((sum, row) => sum + row.ml, 0);
        lines.push(`- ${formatWeekLabel(week.weekStart)}: vatten ${total} ml`);
      }
    }
  }
  return lines;
}

function habitLines(domains: DiaryAskDomains, through: string, detailed: boolean): string[] {
  const habits = domains.habits.filter((row) => inRange(row.date, through));
  const smoke = domains.smoke.filter((row) => inRange(row.date, through));
  const games = domains.games.filter((row) => inRange(row.date, through));
  if (habits.length === 0 && smoke.length === 0 && games.length === 0) return [];

  const lines = ["Vanor, rökfrihet och spel:"];
  if (habits.length > 0) {
    const byLabel = new Map<string, { yes: number; half: number; no: number; notes: string[] }>();
    for (const row of habits) {
      const current = byLabel.get(row.label) ?? { yes: 0, half: 0, no: 0, notes: [] };
      current[row.status] += 1;
      if (row.note) current.notes.push(`${formatDayShort(row.date)} ${clip(row.note, 50)}`);
      byLabel.set(row.label, current);
    }
    for (const [label, counts] of byLabel) {
      lines.push(
        `- ${label}: ja ${counts.yes}, halv ${counts.half}, nej ${counts.no}`,
      );
      if (detailed) {
        for (const note of counts.notes.slice(0, 8)) lines.push(`- ${label}: ${note}`);
      }
    }
  }

  for (const week of groupByWeek(smoke.map((row) => row.date))) {
    const rows = smoke.filter((row) => week.dates.includes(row.date));
    lines.push(
      `- ${formatWeekLabel(week.weekStart)} rökfri: nikotin ${countStatus(rows.map((row) => row.nicotine))}; cannabis ${countStatus(rows.map((row) => row.cannabis))}`,
    );
  }

  for (const week of groupByWeek(games.map((row) => row.date))) {
    const rows = games.filter((row) => week.dates.includes(row.date));
    const chess = rows.filter((row) => row.chess).length;
    const duo = rows.filter((row) => row.duolingo).length;
    const pokemon = rows.filter((row) => row.pokemon).length;
    lines.push(
      `- ${formatWeekLabel(week.weekStart)} spel: schack ${chess}, duolingo ${duo}, pokemon ${pokemon}`,
    );
  }
  return lines;
}

function taskLines(domains: DiaryAskDomains, through: string, detailed: boolean): string[] {
  const tasks = domains.tasks.filter((row) => inRange(row.date, through));
  if (tasks.length === 0) return [];
  const lines = ["Uppgifter och ärenden:"];
  if (detailed) {
    const days = new Map<string, string[]>();
    for (const task of [...tasks].sort((a, b) => a.date.localeCompare(b.date))) {
      const bits = [
        clip(task.title, 40),
        task.extra ? clip(task.extra, 36) : "",
        task.amountKr != null ? `${Math.round(task.amountKr)} kr` : "",
        task.note ? clip(task.note, 40) : "",
      ].filter(Boolean);
      const list = days.get(task.date) ?? [];
      list.push(bits.join(" "));
      days.set(task.date, list);
    }
    for (const date of [...days.keys()].sort()) {
      lines.push(`- ${formatDayShort(date)}: ${days.get(date)!.join("; ")}`);
    }
    return lines;
  }

  for (const week of groupByWeek(tasks.map((row) => row.date))) {
    const rows = tasks.filter((row) => week.dates.includes(row.date));
    const titles = [...new Set(rows.map((row) => clip(row.title, 28)))].slice(0, 8);
    const spend = rows.reduce((sum, row) => sum + (row.amountKr ?? 0), 0);
    lines.push(
      `- ${formatWeekLabel(week.weekStart)}: ${rows.length} klara (${titles.join(", ")})` +
        (spend > 0 ? `, ${Math.round(spend)} kr` : ""),
    );
  }
  return lines;
}

function moneyLines(domains: DiaryAskDomains, through: string): string[] {
  const finance = domains.finance.filter((row) => row.monthStart <= through);
  const bills = domains.bills.filter((row) => row.monthStart <= through);
  if (finance.length === 0 && bills.length === 0) return [];
  const lines = ["Pengar:"];
  for (const row of [...finance].sort((a, b) => a.monthStart.localeCompare(b.monthStart))) {
    lines.push(
      `- ${row.monthStart.slice(0, 7)} totalt ${Math.round(row.totalKr)} kr` +
        (row.parts ? ` (${row.parts})` : "") +
        (row.note ? ` — ${clip(row.note, 60)}` : ""),
    );
  }
  for (const row of [...bills].sort((a, b) => a.monthStart.localeCompare(b.monthStart))) {
    lines.push(
      `- ${row.monthStart.slice(0, 7)} ${clip(row.title, 40)}` +
        (row.amountKr != null ? ` ${Math.round(row.amountKr)} kr` : "") +
        (row.note ? ` — ${clip(row.note, 40)}` : ""),
    );
  }
  return lines;
}

function otherLines(domains: DiaryAskDomains, through: string): string[] {
  const lines: string[] = [];
  if (domains.coding.length > 0) {
    lines.push("Kodprojekt:");
    for (const project of domains.coding) {
      lines.push(
        `- ${clip(project.title, 40)} (${project.status})` +
          (project.description ? ` — ${clip(project.description, 80)}` : ""),
      );
      for (const version of project.versions) lines.push(`- ${clip(project.title, 28)} ${version}`);
    }
  }
  const otherMedia = domains.otherMedia.filter((row) => inRange(row.date, through));
  if (otherMedia.length > 0) {
    lines.push("Övrigt läst, tittat och lyssnat:");
    for (const row of otherMedia) {
      lines.push(`- ${formatDayShort(row.date)} ${row.label}: ${clip(row.note, 80)}`);
    }
  }
  const trips = domains.trips.filter((row) => inRange(row.date, through));
  if (trips.length > 0) {
    lines.push("Reseanteckningar:");
    for (const row of trips) {
      lines.push(`- ${formatDayShort(row.date)} ${clip(row.body, 100)}`);
    }
  }
  const additions = domains.additions.filter((row) => inRange(row.date, through));
  if (additions.length > 0) {
    lines.push("Egna tillägg:");
    for (const row of additions) {
      lines.push(`- ${formatDayShort(row.date)} ${clip(row.body, 100)}`);
    }
  }
  return lines;
}

function countStatus(values: Array<"yes" | "half" | "no" | null>): string {
  const counts = { yes: 0, half: 0, no: 0 };
  for (const value of values) {
    if (value) counts[value] += 1;
  }
  return `ja ${counts.yes}, halv ${counts.half}, nej ${counts.no}`;
}

function groupByWeek(dates: string[]): { weekStart: string; dates: string[] }[] {
  const map = new Map<string, string[]>();
  for (const date of [...new Set(dates)].sort()) {
    const weekStart = weekStartISO(parseLocalISO(date));
    const list = map.get(weekStart) ?? [];
    list.push(date);
    map.set(weekStart, list);
  }
  return [...map.entries()].map(([weekStart, weekDates]) => ({
    weekStart,
    dates: weekDates,
  }));
}

function inRange(date: string, through: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= through;
}

function formatKg(kg: number): string {
  return `${kg.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} kg`;
}

function trimNum(value: number): string {
  return value.toLocaleString("sv-SE", { maximumFractionDigits: 1 });
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

function joinLength(lines: string[]): number {
  return lines.reduce((sum, line) => sum + line.length + 1, 0);
}

export function placementDateISO(weekStart: string, weekday: number | null): string {
  if (weekday == null || weekday < 1 || weekday > 7) return weekStart;
  return addDaysISO(weekStart, weekday - 1);
}

"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { addDaysISO, isLocalISODate } from "@/lib/date";
import { isSkippableDayPlanKey } from "@/lib/day-plan-skips";
import { saveDailyPlanOrder } from "@/lib/day-plan.server";

type ActionResult = { ok: true } | { ok: false; error: string };

async function postponeGorShakeIfNeeded(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  itemKey: string,
  localDate: string,
): Promise<ActionResult> {
  if (!itemKey.startsWith("habit:")) return { ok: true };
  const habitId = itemKey.slice("habit:".length);
  const { data: habit, error } = await supabase
    .from("habits")
    .select("id, key")
    .eq("id", habitId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!habit || habit.key !== "gor_shake") return { ok: true };

  const { error: updateErr } = await supabase
    .from("habits")
    .update({
      shake_skipped_on: localDate,
      shake_reset_on: addDaysISO(localDate, 1),
    })
    .eq("id", habit.id)
    .eq("user_id", userId);
  if (updateErr) return { ok: false, error: updateErr.message };
  return { ok: true };
}

async function restoreGorShakeIfNeeded(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  itemKey: string,
  localDate: string,
): Promise<ActionResult> {
  if (!itemKey.startsWith("habit:")) return { ok: true };
  const habitId = itemKey.slice("habit:".length);
  const { data: habit, error } = await supabase
    .from("habits")
    .select("id, key, shake_skipped_on, shake_reset_on")
    .eq("id", habitId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!habit || habit.key !== "gor_shake") return { ok: true };
  if (habit.shake_skipped_on !== localDate) return { ok: true };

  const nextDate = addDaysISO(localDate, 1);
  const patch: { shake_skipped_on: null; shake_reset_on?: string | null } = {
    shake_skipped_on: null,
  };
  if (habit.shake_reset_on === nextDate) {
    patch.shake_reset_on = localDate;
  }

  const { error: updateErr } = await supabase
    .from("habits")
    .update(patch)
    .eq("id", habit.id)
    .eq("user_id", userId);
  if (updateErr) return { ok: false, error: updateErr.message };
  return { ok: true };
}

export async function skipDayPlanItemAction(input: {
  localDate: string;
  itemKey: string;
}): Promise<ActionResult> {
  if (!isLocalISODate(input.localDate)) {
    return { ok: false, error: "Ogiltigt datum." };
  }
  if (!isSkippableDayPlanKey(input.itemKey)) {
    return { ok: false, error: "Den här saken går inte att stryka." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { error } = await supabase.from("daily_plan_skips").upsert(
    {
      user_id: user.id,
      local_date: input.localDate,
      item_key: input.itemKey,
    },
    { onConflict: "user_id,local_date,item_key" },
  );
  if (error) return { ok: false, error: error.message };

  const postponed = await postponeGorShakeIfNeeded(
    supabase,
    user.id,
    input.itemKey,
    input.localDate,
  );
  if (!postponed.ok) return postponed;

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function unskipDayPlanItemAction(input: {
  localDate: string;
  itemKey: string;
}): Promise<ActionResult> {
  if (!isLocalISODate(input.localDate)) {
    return { ok: false, error: "Ogiltigt datum." };
  }
  if (!isSkippableDayPlanKey(input.itemKey)) {
    return { ok: false, error: "Den här saken går inte att stryka." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Inte inloggad." };

  const { error } = await supabase
    .from("daily_plan_skips")
    .delete()
    .eq("user_id", user.id)
    .eq("local_date", input.localDate)
    .eq("item_key", input.itemKey);
  if (error) return { ok: false, error: error.message };

  const restored = await restoreGorShakeIfNeeded(
    supabase,
    user.id,
    input.itemKey,
    input.localDate,
  );
  if (!restored.ok) return restored;

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function reorderDayPlanAction(input: {
  localDate: string;
  orderedKeys: string[];
}): Promise<ActionResult> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.localDate)) {
    return { ok: false, error: "Ogiltigt datum." };
  }
  if (!input.orderedKeys.length) {
    return { ok: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const result = await saveDailyPlanOrder(
    user.id,
    input.localDate,
    input.orderedKeys,
  );
  if (!result.ok) return result;

  revalidatePath("/", "layout");
  return { ok: true };
}

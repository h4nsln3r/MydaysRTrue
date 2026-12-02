"use server";

import { revalidatePath } from "next/cache";

import { todayLocalISO } from "@/lib/date";
import { isPeriodStoryScope } from "@/lib/period-story";
import { writePeriodStory } from "@/lib/period-story.server";
import { createClient } from "@/lib/supabase/server";

export async function writePeriodStoryAction(
  scope: string,
  periodStart: string,
): Promise<
  { ok: true; body: string; writtenLabel: string } | { ok: false; error: string }
> {
  if (!isPeriodStoryScope(scope)) return { ok: false, error: "Ogiltig period." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Du är inte inloggad." };

  const result = await writePeriodStory(user.id, scope, periodStart, todayLocalISO());
  if (!result.ok) return result;

  revalidatePath("/week", "page");
  revalidatePath("/month", "page");
  revalidatePath("/year", "page");
  return result;
}

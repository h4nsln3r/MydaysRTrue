"use server";

import { revalidatePath } from "next/cache";
import { revalidateApp } from "@/lib/revalidate-app";

import { todayLocalISO } from "@/lib/date";
import { isPeriodStoryScope } from "@/lib/period-story";
import {
  addPeriodStoryAddition,
  deletePeriodStoryAddition,
  writePeriodStory,
} from "@/lib/period-story.server";
import { createClient } from "@/lib/supabase/server";

export async function writePeriodStoryAction(
  scope: string,
  periodStart: string,
): Promise<
  { ok: true; body: string; writtenLabel: string } | { ok: false; error: string }
> {
  if (!isPeriodStoryScope(scope)) return { ok: false, error: "Ogiltig period." };
  const auth = await requireUser();
  if (!auth.ok) return auth;

  const result = await writePeriodStory(auth.userId, scope, periodStart, todayLocalISO());
  if (!result.ok) return result;
  revalidateStoryPages();
  return result;
}

export async function addPeriodStoryAdditionAction(
  scope: string,
  periodStart: string,
  body: string,
): Promise<{ ok: true; id: string; body: string } | { ok: false; error: string }> {
  if (!isPeriodStoryScope(scope)) return { ok: false, error: "Ogiltig period." };
  const auth = await requireUser();
  if (!auth.ok) return auth;
  const result = await addPeriodStoryAddition(
    auth.userId,
    scope,
    periodStart,
    todayLocalISO(),
    body,
  );
  if (!result.ok) return result;
  revalidateStoryPages();
  return result;
}

export async function deletePeriodStoryAdditionAction(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await requireUser();
  if (!auth.ok) return auth;
  const result = await deletePeriodStoryAddition(auth.userId, id);
  if (!result.ok) return result;
  revalidateStoryPages();
  return result;
}

async function requireUser(): Promise<
  { ok: true; userId: string } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Du är inte inloggad." };
  return { ok: true, userId: user.id };
}

function revalidateStoryPages() {
  revalidateApp();
  revalidatePath("/week", "page");
  revalidatePath("/month", "page");
  revalidatePath("/year", "page");
}

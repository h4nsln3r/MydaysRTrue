"use server";

import { revalidatePath } from "next/cache";
import { revalidateApp } from "@/lib/revalidate-app";

import { todayLocalISO } from "@/lib/date";
import {
  askDiary,
  deleteDiaryAnswer,
  saveDiaryAnswer,
  suggestDiaryQuestion,
} from "@/lib/diary-ask.server";
import type { SavedDiaryAnswer } from "@/lib/diary-ask";
import { createClient } from "@/lib/supabase/server";

export async function askDiaryAction(
  question: string,
): Promise<
  { ok: true; question: string; answer: string } | { ok: false; error: string }
> {
  const auth = await requireUser();
  if (!auth.ok) return auth;
  return askDiary(auth.userId, todayLocalISO(), question);
}

export async function suggestDiaryQuestionAction(
  avoid: string[],
): Promise<{ ok: true; question: string } | { ok: false; error: string }> {
  const auth = await requireUser();
  if (!auth.ok) return auth;
  const skipped = Array.isArray(avoid) ? avoid.filter((item) => typeof item === "string") : [];
  return suggestDiaryQuestion(auth.userId, todayLocalISO(), skipped);
}

export async function saveDiaryAnswerAction(
  question: string,
  answer: string,
): Promise<{ ok: true; item: SavedDiaryAnswer } | { ok: false; error: string }> {
  const auth = await requireUser();
  if (!auth.ok) return auth;
  const result = await saveDiaryAnswer(auth.userId, question, answer);
  if (!result.ok) return result;
  revalidateApp();
  revalidatePath("/ask", "page");
  return result;
}

export async function deleteDiaryAnswerAction(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await requireUser();
  if (!auth.ok) return auth;
  const result = await deleteDiaryAnswer(auth.userId, id);
  if (!result.ok) return result;
  revalidateApp();
  revalidatePath("/ask", "page");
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

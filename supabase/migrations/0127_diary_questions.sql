-- Saved answers from asking the diary a question.

create table if not exists public.diary_questions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    question text not null,
    answer text not null,
    created_at timestamptz not null default now(),
    constraint diary_questions_question_check
        check (char_length(btrim(question)) between 2 and 400),
    constraint diary_questions_answer_check
        check (char_length(btrim(answer)) between 1 and 4000)
);

-- user_id leads so a user's saved answers stay together, newest first.
create index if not exists diary_questions_user_created_idx
    on public.diary_questions (user_id, created_at desc);

alter table public.diary_questions enable row level security;

drop policy if exists "diary_questions_select_own" on public.diary_questions;
create policy "diary_questions_select_own"
on public.diary_questions
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "diary_questions_insert_own" on public.diary_questions;
create policy "diary_questions_insert_own"
on public.diary_questions
for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "diary_questions_delete_own" on public.diary_questions;
create policy "diary_questions_delete_own"
on public.diary_questions
for delete
to authenticated
using ((select auth.uid()) = user_id);

grant select, insert, delete on public.diary_questions to authenticated;
revoke all on public.diary_questions from anon;
revoke update, truncate on table public.diary_questions from authenticated;

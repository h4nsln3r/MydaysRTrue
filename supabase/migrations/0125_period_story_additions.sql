-- Things the user wants the period diary to mention, even if they were not logged.

create table if not exists public.period_story_additions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    scope text not null,
    period_start date not null,
    body text not null,
    created_at timestamptz not null default now(),
    constraint period_story_additions_scope_check
        check (scope in ('week', 'month', 'year')),
    constraint period_story_additions_body_check
        check (char_length(btrim(body)) between 1 and 200)
);

-- user_id leads, so deletes of the user and lookups for one period share the index.
create index if not exists period_story_additions_period_idx
    on public.period_story_additions (user_id, scope, period_start, created_at);

alter table public.period_story_additions enable row level security;

drop policy if exists "period_story_additions_select_own" on public.period_story_additions;
create policy "period_story_additions_select_own"
on public.period_story_additions
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "period_story_additions_insert_own" on public.period_story_additions;
create policy "period_story_additions_insert_own"
on public.period_story_additions
for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "period_story_additions_update_own" on public.period_story_additions;
create policy "period_story_additions_update_own"
on public.period_story_additions
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "period_story_additions_delete_own" on public.period_story_additions;
create policy "period_story_additions_delete_own"
on public.period_story_additions
for delete
to authenticated
using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.period_story_additions to authenticated;
revoke all on public.period_story_additions from anon;
revoke truncate on table public.period_story_additions from authenticated;

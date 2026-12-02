-- Saved AI reading of the diary for one week, month, or year.
-- period_start is the Monday, the first of the month, or 1 January.

create table if not exists public.period_stories (
    user_id uuid not null references auth.users (id) on delete cascade,
    scope text not null,
    period_start date not null,
    body text not null,
    source_hash text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (user_id, scope, period_start),
    constraint period_stories_scope_check
        check (scope in ('week', 'month', 'year')),
    constraint period_stories_body_check
        check (char_length(btrim(body)) between 1 and 4000),
    constraint period_stories_hash_check
        check (char_length(source_hash) between 8 and 64)
);

alter table public.period_stories enable row level security;

drop policy if exists "period_stories_select_own" on public.period_stories;
create policy "period_stories_select_own"
on public.period_stories
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "period_stories_insert_own" on public.period_stories;
create policy "period_stories_insert_own"
on public.period_stories
for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "period_stories_update_own" on public.period_stories;
create policy "period_stories_update_own"
on public.period_stories
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "period_stories_delete_own" on public.period_stories;
create policy "period_stories_delete_own"
on public.period_stories
for delete
to authenticated
using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.period_stories to authenticated;
revoke all on public.period_stories from anon;
revoke truncate on table public.period_stories from authenticated;

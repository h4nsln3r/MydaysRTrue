-- Daily plan items the user struck through for one day.
-- Struck items stay visible on Dagens plan and do not count toward scores.

create table if not exists public.daily_plan_skips (
    user_id uuid not null references auth.users (id) on delete cascade,
    local_date date not null,
    item_key text not null,
    skipped_at timestamptz not null default now(),
    primary key (user_id, local_date, item_key),
    constraint daily_plan_skips_item_key_check
        check (char_length(btrim(item_key)) between 1 and 80)
);

alter table public.daily_plan_skips enable row level security;

drop policy if exists "daily_plan_skips_select_own" on public.daily_plan_skips;
create policy "daily_plan_skips_select_own"
on public.daily_plan_skips
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "daily_plan_skips_insert_own" on public.daily_plan_skips;
create policy "daily_plan_skips_insert_own"
on public.daily_plan_skips
for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "daily_plan_skips_update_own" on public.daily_plan_skips;
create policy "daily_plan_skips_update_own"
on public.daily_plan_skips
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "daily_plan_skips_delete_own" on public.daily_plan_skips;
create policy "daily_plan_skips_delete_own"
on public.daily_plan_skips
for delete
to authenticated
using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.daily_plan_skips to authenticated;
revoke all on public.daily_plan_skips from anon;
revoke truncate on table public.daily_plan_skips from authenticated;

-- Foods and shakes the user wants filled in automatically.
-- Numbers are for one unit of the saved name (one egg, one shake serving).

create table if not exists public.saved_foods (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    name text not null,
    kind text not null,
    calories integer,
    protein_g integer,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint saved_foods_name_check
        check (char_length(btrim(name)) between 1 and 80),
    constraint saved_foods_kind_check
        check (kind in ('food', 'shake')),
    constraint saved_foods_calories_check
        check (calories is null or (calories >= 0 and calories <= 20000)),
    constraint saved_foods_protein_g_check
        check (protein_g is null or (protein_g >= 0 and protein_g <= 1000)),
    constraint saved_foods_has_macro_check
        check (calories is not null or protein_g is not null)
);

-- user_id is the leading column, so this also covers deletes of the user.
create unique index if not exists saved_foods_user_kind_name_idx
    on public.saved_foods (user_id, kind, lower(btrim(name)));

alter table public.saved_foods enable row level security;

drop policy if exists "saved_foods_select_own" on public.saved_foods;
create policy "saved_foods_select_own"
on public.saved_foods
for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "saved_foods_insert_own" on public.saved_foods;
create policy "saved_foods_insert_own"
on public.saved_foods
for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "saved_foods_update_own" on public.saved_foods;
create policy "saved_foods_update_own"
on public.saved_foods
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "saved_foods_delete_own" on public.saved_foods;
create policy "saved_foods_delete_own"
on public.saved_foods
for delete
to authenticated
using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.saved_foods to authenticated;
revoke all on public.saved_foods from anon;
revoke truncate on table public.saved_foods from authenticated;

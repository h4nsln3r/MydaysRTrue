-- Ingredients inside a saved shake. The shake row keeps the sum so logging
-- still fills calories and protein from one saved food.

create table if not exists public.saved_food_ingredients (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    saved_food_id uuid not null references public.saved_foods (id) on delete cascade,
    name text not null,
    calories integer,
    protein_g integer,
    sort_order integer not null default 0,
    created_at timestamptz not null default now(),
    constraint saved_food_ingredients_name_check
        check (char_length(btrim(name)) between 1 and 80),
    constraint saved_food_ingredients_calories_check
        check (calories is null or (calories >= 0 and calories <= 20000)),
    constraint saved_food_ingredients_protein_g_check
        check (protein_g is null or (protein_g >= 0 and protein_g <= 1000)),
    constraint saved_food_ingredients_has_macro_check
        check (calories is not null or protein_g is not null),
    constraint saved_food_ingredients_sort_order_check
        check (sort_order >= 0)
);

create index if not exists saved_food_ingredients_user_food_idx
    on public.saved_food_ingredients (user_id, saved_food_id, sort_order);

alter table public.saved_food_ingredients enable row level security;

drop policy if exists "saved_food_ingredients_select_own" on public.saved_food_ingredients;
create policy "saved_food_ingredients_select_own"
on public.saved_food_ingredients
for select
to authenticated
using (
    (select auth.uid()) = user_id
    and exists (
        select 1
        from public.saved_foods as food
        where food.id = saved_food_id
          and food.user_id = (select auth.uid())
    )
);

drop policy if exists "saved_food_ingredients_insert_own" on public.saved_food_ingredients;
create policy "saved_food_ingredients_insert_own"
on public.saved_food_ingredients
for insert
to authenticated
with check (
    (select auth.uid()) = user_id
    and exists (
        select 1
        from public.saved_foods as food
        where food.id = saved_food_id
          and food.user_id = (select auth.uid())
    )
);

drop policy if exists "saved_food_ingredients_update_own" on public.saved_food_ingredients;
create policy "saved_food_ingredients_update_own"
on public.saved_food_ingredients
for update
to authenticated
using (
    (select auth.uid()) = user_id
    and exists (
        select 1
        from public.saved_foods as food
        where food.id = saved_food_id
          and food.user_id = (select auth.uid())
    )
)
with check (
    (select auth.uid()) = user_id
    and exists (
        select 1
        from public.saved_foods as food
        where food.id = saved_food_id
          and food.user_id = (select auth.uid())
    )
);

drop policy if exists "saved_food_ingredients_delete_own" on public.saved_food_ingredients;
create policy "saved_food_ingredients_delete_own"
on public.saved_food_ingredients
for delete
to authenticated
using (
    (select auth.uid()) = user_id
    and exists (
        select 1
        from public.saved_foods as food
        where food.id = saved_food_id
          and food.user_id = (select auth.uid())
    )
);

grant select, insert, update, delete on public.saved_food_ingredients to authenticated;
revoke all on public.saved_food_ingredients from anon;
revoke truncate on table public.saved_food_ingredients from authenticated;

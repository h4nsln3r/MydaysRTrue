-- How much of each shake ingredient, in a unit the user chooses (g, dl, ml, …).

alter table public.saved_food_ingredients
    add column if not exists amount numeric(8, 2),
    add column if not exists unit text;

do $$
begin
    if not exists (
        select 1
        from pg_constraint
        where conname = 'saved_food_ingredients_amount_check'
          and conrelid = 'public.saved_food_ingredients'::regclass
    ) then
        alter table public.saved_food_ingredients
            add constraint saved_food_ingredients_amount_check
            check (amount is null or (amount >= 0 and amount <= 100000));
    end if;
end $$;

do $$
begin
    if not exists (
        select 1
        from pg_constraint
        where conname = 'saved_food_ingredients_unit_check'
          and conrelid = 'public.saved_food_ingredients'::regclass
    ) then
        alter table public.saved_food_ingredients
            add constraint saved_food_ingredients_unit_check
            check (unit is null or char_length(btrim(unit)) between 1 and 16);
    end if;
end $$;

do $$
begin
    if not exists (
        select 1
        from pg_constraint
        where conname = 'saved_food_ingredients_amount_unit_check'
          and conrelid = 'public.saved_food_ingredients'::regclass
    ) then
        alter table public.saved_food_ingredients
            add constraint saved_food_ingredients_amount_unit_check
            check ((amount is null) = (unit is null));
    end if;
end $$;

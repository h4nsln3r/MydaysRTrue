-- Optional place for a SPEL session (where you played).
-- Run AFTER 0128_gym_warmup_optional.sql. Safe to run multiple times.

alter table public.weekly_task_placements
    add column if not exists game_location text;

comment on column public.weekly_task_placements.game_location is
    'Optional place for a game session, e.g. hemma or a cafe.';

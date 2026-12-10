-- Gym warmup is optional. "annat" stores a short free-text label
-- for whatever was done instead of the preset machines.

alter table public.gym_week_placements
  add column if not exists warmup_other text;

alter table public.gym_week_placements
  drop constraint if exists gym_week_placements_warmup_check;

alter table public.gym_week_placements
  add constraint gym_week_placements_warmup_check
  check (
    warmup is null
    or warmup in (
      'skidor',
      'rodd',
      'cykel',
      'crosstrainer',
      'magmaskin',
      'annat'
    )
  );

alter table public.gym_week_placements
  drop constraint if exists gym_week_placements_warmup_other_check;

alter table public.gym_week_placements
  add constraint gym_week_placements_warmup_other_check
  check (
    (
      warmup = 'annat'
      and warmup_other is not null
      and char_length(trim(warmup_other)) between 1 and 80
    )
    or (
      warmup is distinct from 'annat'
      and warmup_other is null
    )
  );

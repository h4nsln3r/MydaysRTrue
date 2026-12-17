-- Music in Läsa, titta & lyssna.
-- Live listens are also stored as attended concerts.

alter table public.media_other_logs
    drop constraint if exists media_other_logs_kind_check;

alter table public.media_other_logs
    add constraint media_other_logs_kind_check check (kind in (
        'book', 'movie', 'series', 'magazine', 'podcast', 'article', 'sport', 'music', 'other'
    ));

alter table public.media_other_logs
    add column if not exists listen_via text;

alter table public.media_other_logs
    drop constraint if exists media_other_logs_listen_via_check;

alter table public.media_other_logs
    add constraint media_other_logs_listen_via_check check (
        (
            kind = 'music'
            and listen_via in ('listened', 'tv', 'live')
        )
        or (
            kind <> 'music'
            and listen_via is null
        )
    );

alter table public.media_other_logs
    add column if not exists live_event_id uuid references public.live_events(id) on delete cascade;

alter table public.media_other_logs
    drop constraint if exists media_other_logs_live_link_check;

alter table public.media_other_logs
    add constraint media_other_logs_live_link_check check (
        (listen_via = 'live' and live_event_id is not null)
        or (listen_via is distinct from 'live' and live_event_id is null)
    );

create index if not exists media_other_logs_live_event_id_idx
    on public.media_other_logs (live_event_id)
    where live_event_id is not null;

update public.habits
set label = 'Läsa, titta & lyssna'
where key = 'media'
  and label = 'Läsa & titta';

create or replace function public.seed_default_habits(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    insert into public.habits (
        user_id, key, label, kind, icon, accent, sort_order,
        interval_days, interval_anchor_date, show_on_vacation
    )
    values
        (p_user_id, 'water',           'Vatten',                 'water',           '💧', '#5fb6ff', 0,  1, null, true),
        (p_user_id, 'meals',           'Måltider',               'meal',            '🍽', '#ff9a3c', 1,  1, null, true),
        (p_user_id, 'snacks',          'Mellanmål',              'snack',           '🍎', '#ffcf3a', 2,  1, null, true),
        (p_user_id, 'intake',          'Intake',                 'intake',          '💊', '#6ee7a3', 3,  1, null, true),
        (p_user_id, 'smoke_free',      'Rökfri',                 'smoke_free',      '🚭', '#6ee7a3', 4,  1, null, true),
        (p_user_id, 'sugar_free',      'Sockerfri',              'tri_state',       '🍭', '#ffcf3a', 5,  1, null, true),
        (p_user_id, 'lite_stad',       'Lite städ',              'tri_state',       '🧹', '#6ee7a3', 6,  1, null, true),
        (p_user_id, 'activity_hours',  'Aktivitet',              'activity_hours',  '⏱', '#c084fc', 7,  1, null, true),
        (p_user_id, 'steps',           'Steg',                   'steps',           '👟', '#5fb6ff', 8,  1, null, true),
        (p_user_id, 'media',           'Läsa, titta & lyssna',   'media',           '📺', '#a78bfa', 9,  1, null, true),
        (p_user_id, 'mobile_games',    'Mobilspel',              'mobile_games',    '📱', '#f472b6', 10, 1, null, true),
        (p_user_id, 'mood',            'Dagskänsla',             'mood',            '🙂', '#fbbf24', 11, 1, null, true),
        (p_user_id, 'gor_shake',       'Gör shake',              'tri_state',       '🥤', '#38bdf8', 12, 2, current_date, false)
    on conflict (user_id, key) do nothing;
end;
$$;

-- Year summaries need room for the longer text.

alter table public.period_stories drop constraint if exists period_stories_body_check;
alter table public.period_stories
    add constraint period_stories_body_check
        check (char_length(btrim(body)) between 1 and 8000);

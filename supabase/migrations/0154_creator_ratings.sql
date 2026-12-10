-- Sidebar Creators tab: Dan's own rating (1 to 10) and private note on each creator, shown in To review and
-- Team so the best creators stand out. One row per creator per platform, whichever team they are on.
-- Written only by the page (and team_load.py --note); never sent to a creator. Separate from the pre-call
-- score on creative_creators. Service role only.
create table if not exists public.creator_ratings (
  source     text not null check (source in ('sideshift', 'trybe', 'kora')),
  member_id  text not null,                     -- the platform's creator id, = creator_team / creator_submissions member_id
  rating     smallint check (rating between 1 and 10),
  note       text,
  updated_at timestamptz not null default now(),
  primary key (source, member_id)
);
alter table public.creator_ratings enable row level security;
revoke all on public.creator_ratings from anon, authenticated;

-- The Team view's notes move here, so nothing Dan typed disappears. creator_team.note stays as it was.
insert into public.creator_ratings (source, member_id, note)
select source, member_id, string_agg(btrim(note), ' / ' order by team)
from public.creator_team
where coalesce(btrim(note), '') <> ''
group by source, member_id
on conflict (source, member_id) do nothing;

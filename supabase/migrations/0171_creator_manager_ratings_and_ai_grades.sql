-- Sidebar Creators tab: a second person's rating and notes, and an AI grade for every video creators send.

-- The campaign manager's own rating and note per creator. Dan's stay in creator_ratings (0154): until now both
-- people wrote that one row, so one person's click replaced the other's. Who may write which is decided by the
-- signed-in account (src/app/api/creator-ratings). Never sent to a creator. Service role only.
create table if not exists public.creator_manager_ratings (
  source     text not null check (source in ('sideshift', 'trybe', 'kora')),
  member_id  text not null,
  rating     smallint check (rating between 1 and 10),
  note       text,
  updated_at timestamptz not null default now(),
  primary key (source, member_id)
);
alter table public.creator_manager_ratings enable row level security;
revoke all on public.creator_manager_ratings from anon, authenticated;

-- One AI grade per video (its latest graded version). Written by grade_videos.py on the PC, read by the page.
-- Advice only: nothing that decides, sends or pays may read this table.
create table if not exists public.creator_ai_grades (
  source        text not null check (source in ('sideshift', 'trybe', 'kora')),
  submission_id text not null,                  -- = creator_submissions.submission_id
  version       integer not null default 1,     -- the version that was watched; a newer upload shows as not graded yet
  member_id     text not null,
  score         smallint not null check (score between 1 and 10),
  why           text not null,
  fixes         text[] not null default '{}',   -- up to 3, most important first
  parts         jsonb not null default '{}',    -- natural, voice, hook, picture, text: 1 to 10 or null
  talks         boolean,
  rubric        integer not null default 1,
  graded_at     timestamptz not null default now(),
  primary key (source, submission_id)
);
create index if not exists creator_ai_grades_member on public.creator_ai_grades (source, member_id);
alter table public.creator_ai_grades enable row level security;
revoke all on public.creator_ai_grades from anon, authenticated;

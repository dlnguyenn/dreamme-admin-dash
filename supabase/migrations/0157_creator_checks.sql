-- "Check now" on the sidebar Creators tab, To review. Only Dan's PC can read Sideshift, Trybe and Kora, so a press
-- stores a request here and the helper on the PC (Claude tools/creative-pipeline/check_helper.py) picks it up, loads
-- new videos into creator_submissions and writes the result back. creator_check_helper holds the helper's last
-- heartbeat, so the page can say the PC isn't answering. Service role only.
create table if not exists public.creator_checks (
  id           bigint generated always as identity primary key,
  status       text not null default 'requested' check (status in ('requested', 'running', 'done', 'failed')),
  requested_at timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz,
  added        integer,
  result       text
);
-- One open check at a time, however many times the button is pressed.
create unique index if not exists creator_checks_one_open on public.creator_checks ((true)) where status in ('requested', 'running');
create index if not exists creator_checks_recent on public.creator_checks (requested_at desc);
create table if not exists public.creator_check_helper (
  id      text primary key default 'pc' check (id = 'pc'),
  seen_at timestamptz not null default now()
);
alter table public.creator_checks enable row level security;
alter table public.creator_check_helper enable row level security;
revoke all on public.creator_checks from anon, authenticated;
revoke all on public.creator_check_helper from anon, authenticated;

-- Organic Pipeline tab: the posts Dan makes himself on DreamMe's own social accounts (today the HumanPost
-- Facebook Pages), from draft to posted, and their numbers by day.
-- One row per post in the posting tool. A draft there has no account until it is queued, so the account it
-- is meant for is kept here (account_id / account_name). Page names live only in this table, never in code:
-- the repo is public. Written by the API route (Claude sessions and, later, a sync). Service role only.
create table if not exists public.organic_posts (
  post_id       text primary key,                 -- the posting tool's post id (HumanPost: api_...)
  source        text not null default 'humanpost',
  platform      text not null default 'facebook' check (platform in ('facebook', 'instagram', 'tiktok', 'youtube')),
  account_id    text,                             -- the account it goes to (HumanPost account id)
  account_name  text,
  story         text,                             -- one story told in several videos (its reposts share it)
  story_label   text,
  video         text,                             -- our render name, e.g. hannah-dose-log-r2
  repost_of     text,                             -- the video this one retells with a new clip
  first_line    text,                             -- first line of the on-screen text
  clip          text,
  media_url     text,
  thumbnail_url text,
  status        text not null default 'draft'
                check (status in ('draft', 'pending_approval', 'queued', 'posting', 'posted', 'partially_posted', 'cancelled', 'processing', 'failed')),
  caption       text,
  post_url      text,                             -- the live post, once posted
  posted_at     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.organic_posts enable row level security;
revoke all on public.organic_posts from anon, authenticated;

-- One reading of a post's numbers per day (the latest reading that day wins).
create table if not exists public.organic_post_stats (
  post_id      text not null references public.organic_posts (post_id) on delete cascade,
  day          date not null,
  views        integer,
  likes        integer,
  comments     integer,
  shares       integer,
  collected_at timestamptz not null default now(),
  primary key (post_id, day)
);
alter table public.organic_post_stats enable row level security;
revoke all on public.organic_post_stats from anon, authenticated;

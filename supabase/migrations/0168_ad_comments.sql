-- "Ad comments" tab: comments on our live Meta ads, sorted, with the few that need Dan on top.
-- Filled once a day by /api/cron/ad-comments, which only READS Meta: it never replies, hides or deletes.
-- Separate from ad_comment_replies, the price auto-replier's log.
-- No author name or id is stored; a name typed inside a comment stays in its text. Service role only.
create table if not exists public.ad_comments (
  comment_id    text primary key,
  platform      text not null check (platform in ('fb', 'ig')),
  object_id     text not null,                 -- the Page post or Instagram media the comment is on
  ad_id         text not null,                 -- highest-spend active ad using that post
  ad_name       text not null,
  ad_count      integer not null default 1,    -- active ads sharing the post
  spend_7d      numeric not null default 0,    -- all of them together, last 7 days
  comment_text  text not null default '',
  commented_at  timestamptz not null,
  link          text,                          -- the comment (Facebook) or the post (Instagram)
  category      text not null check (category in
    ('question', 'price', 'misleading', 'complaint', 'spam', 'abuse', 'other_app', 'positive', 'none')),
  topic         text not null default 'none',
  reason        text not null default '',      -- why it was flagged, one line
  draft         text,                          -- suggested reply; null = none, or write your own
  -- open: live and unhandled. Everything else is closed.
  state         text not null default 'open' check (state in ('open', 'done', 'answered', 'hidden', 'gone', 'ad_off')),
  needs_you     boolean not null default false,
  alerted_at    timestamptz,                   -- in an email already, or part of the first-run backlog
  done_at       timestamptz,
  first_seen_at timestamptz not null default now(),
  checked_at    timestamptz not null default now()
);
create index if not exists ad_comments_needs on public.ad_comments (state) where needs_you;
alter table public.ad_comments enable row level security;
revoke all on public.ad_comments from anon, authenticated;

-- One row per check: how the page knows it is current, and what could not be read.
create table if not exists public.ad_comment_checks (
  id          bigint generated always as identity primary key,
  ran_at      timestamptz not null default now(),
  ok          boolean not null,
  error       text,
  stats       jsonb not null default '{}'::jsonb,
  unreadable  jsonb not null default '[]'::jsonb,
  access_ends timestamptz,                     -- Meta stops answering after this unless someone reconnects
  alerted     text[] not null default '{}'     -- which problems were emailed: 'failed', 'access'
);
create index if not exists ad_comment_checks_ran on public.ad_comment_checks (ran_at desc);
alter table public.ad_comment_checks enable row level security;
revoke all on public.ad_comment_checks from anon, authenticated;

-- How long people watch each Meta video ad, one row per ad per day.
-- Filled by /api/cron/sync-ad-video, on its own so a Meta error on the video
-- fields can't stop ad_insights_daily. Read by Overview > Ad performance.
--
-- Meta's daily numbers are averages and percentages, so never add or plainly
-- average them across days: weight by plays (src/lib/ad-watch.ts).

create table if not exists public.ad_video_daily (
  ad_id text not null,
  date date not null,
  -- video_play_actions: times the video started.
  plays integer not null default 0,
  -- video_avg_time_watched_actions: whole seconds, as Meta gives it.
  avg_watch_s numeric,
  -- video_p100_watched_actions: plays that reached the end.
  finished integer not null default 0,
  -- video_play_curve_actions: % of plays still watching. Entries 0 to 14 are
  -- one per second; later ones cover wider steps.
  curve smallint[],
  synced_at timestamptz not null default now(),
  primary key (ad_id, date)
);

create index if not exists ad_video_daily_date_idx on public.ad_video_daily (date);

comment on table public.ad_video_daily is
  'Watch time and drop-off per Meta video ad per day. Service-role only.';

alter table public.ad_video_daily enable row level security;
revoke all on public.ad_video_daily from anon, authenticated;
grant all on public.ad_video_daily to service_role;

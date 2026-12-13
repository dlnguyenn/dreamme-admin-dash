-- Why: see 0159.

-- mmp_campaign_attribution joins installs to clicks; most installs have no
-- click, and it read all of them to find the few that do.
create index if not exists attr_installs_matched_click_idx
  on public.attr_installs (matched_click_id)
  include (install_id, first_open_at)
  where matched_click_id is not null;

-- "When did this last sync?" sorted the whole table each time.
create index if not exists user_sources_synced_at_idx on public.user_sources (synced_at desc);
create index if not exists ad_insights_daily_synced_at_idx on public.ad_insights_daily (synced_at desc);

analyze public.rc_events;
analyze public.attr_installs;

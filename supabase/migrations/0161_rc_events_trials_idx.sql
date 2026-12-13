-- Why: see 0159.

-- Trial starts: replaces 0108's index with one that also carries what the
-- panels select. rc_trial_starts_daily and the MMP views use it the same way.
create index if not exists rc_events_trials_idx
  on public.rc_events (event_at, id)
  include (environment, store, app_user_id, original_transaction_id, dm_install_id)
  where type = 'INITIAL_PURCHASE' and period_type = 'TRIAL';
drop index if exists public.rc_events_trial_starts_idx;

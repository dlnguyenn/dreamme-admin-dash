-- Why: see 0159.

-- Trial starts with every column the panels select. 0108's smaller index stays:
-- rc_trial_starts_daily only needs that one, and reads fewer pages with it.
create index if not exists rc_events_trials_idx
  on public.rc_events (event_at, id)
  include (environment, store, app_user_id, original_transaction_id, dm_install_id)
  where type = 'INITIAL_PURCHASE' and period_type = 'TRIAL';

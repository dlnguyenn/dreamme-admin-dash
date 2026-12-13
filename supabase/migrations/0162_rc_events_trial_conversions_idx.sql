-- Why: see 0159. trial_to_paid_by_age (0101) opened the raw payload of every
-- renewal to find the trial conversions, and sometimes passed the 8 s timeout,
-- which blanks the MMP tab's refresh.
create index if not exists rc_events_trial_conversions_idx
  on public.rc_events (original_transaction_id)
  where type = 'RENEWAL' and environment = 'PRODUCTION'
    and raw->'event'->>'is_trial_conversion' = 'true';

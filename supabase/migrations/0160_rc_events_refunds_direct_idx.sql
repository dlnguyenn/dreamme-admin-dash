-- Why: see 0159.

-- Refunds (revenue-plan/experiments-data.ts).
create index if not exists rc_events_refunds_idx
  on public.rc_events (event_at, id)
  include (app_user_id, original_transaction_id, price_usd)
  where type = 'CANCELLATION' and cancel_reason = 'CUSTOMER_SUPPORT' and environment = 'PRODUCTION';

-- rc_direct_starts_daily (0124) never got the index its trial twin did, and
-- about a third of its reads passed the 8 s timeout.
create index if not exists rc_events_direct_starts_idx
  on public.rc_events (event_at)
  include (environment)
  where type = 'INITIAL_PURCHASE' and period_type = 'NORMAL';

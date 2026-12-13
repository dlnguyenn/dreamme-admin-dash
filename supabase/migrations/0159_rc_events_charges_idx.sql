-- 0159-0163: the dashboard's own reads were most of the load on this database
-- (2026-12-12). rc_events rows are wide (raw webhook payloads), so each page
-- of a panel's read visited ~6,000 table pages to return a few small columns.
-- These indexes carry the columns the panels read, so those reads never touch
-- the payloads. No view or query changes: results are the same.
--
-- One file per rc_events index on purpose: building one blocks the RevenueCat
-- webhook's inserts, and separate files keep each block short.

-- Charges (revenue-plan/value-per-trial-data.ts), in the order they are paged.
create index if not exists rc_events_charges_idx
  on public.rc_events (event_at, id)
  include (type, app_user_id, original_transaction_id, price_usd, product_id, expiration_at)
  where type in ('RENEWAL', 'INITIAL_PURCHASE', 'NON_RENEWING_PURCHASE')
    and period_type = 'NORMAL' and environment = 'PRODUCTION';

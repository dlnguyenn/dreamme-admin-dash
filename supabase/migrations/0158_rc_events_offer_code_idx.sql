-- Offer-code redemption status (lib/support/db.ts getOfferRedemptions) filters
-- rc_events by offer_code. With no index it read every purchase event and
-- often passed the 8 s PostgREST statement timeout (2026-12-12).
create index if not exists rc_events_offer_code_idx
  on public.rc_events (offer_code, event_at)
  where offer_code is not null;

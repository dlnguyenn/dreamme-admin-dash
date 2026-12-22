-- Leave UGC creators' free months out of daily trial starts.
--
-- Creators redeem an App Store offer code for a free month. RevenueCat reports
-- it as a $0 TRIAL, so it counted as a trial start on the Overview although the
-- person was invited and never pays. Same offer names as CREATOR_TRIAL_OFFERS
-- in src/lib/creator-trials.ts; change both together. Google Play creator
-- months are PROMOTIONAL grants and were never counted.
--
-- offer_code joins the covering index first: without it the view reads every
-- trial's full row (3.7 s cold, against PostgREST's 8 s limit). The new index
-- holds everything rc_events_trial_starts_idx (0108) did, so it replaces it.
create index if not exists rc_events_trial_starts_offer_idx
  on public.rc_events (event_at)
  include (environment, offer_code)
  where type = 'INITIAL_PURCHASE' and period_type = 'TRIAL';

create or replace view public.rc_trial_starts_daily
  with (security_invoker = on) as
select
  (event_at at time zone 'America/New_York')::date as date,
  count(*)::int                                    as trial_starts
from public.rc_events
where type = 'INITIAL_PURCHASE'
  and period_type = 'TRIAL'
  and coalesce(environment, '') <> 'SANDBOX'
  and coalesce(offer_code, '') not in ('Creators 1 month free', 'UGC Creators')
group by 1;

drop index if exists public.rc_events_trial_starts_idx;

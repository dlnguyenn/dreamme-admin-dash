-- WHY (2026-12-20): the GitHub Actions schedule for /api/cron/capi-trial-qualified
-- (.github/workflows/capi-trial-qualified.yml, "every 15 min") ran only 1-3 times
-- a day through Dec 15 with the route's default 8h lookback, so trials started
-- between runs were never checked: 185 of 314 trials missed Dec 6-15. Dan asked
-- for no misses, the 2h still-renewing rule kept, and the job run as often as
-- possible.
--
-- This pg_cron tick runs every minute with a 72h lookback (the route's max), so a
-- failed or skipped tick is caught by the next one. Idempotent: the route skips
-- trials already in capi_trial_qualified_log, and the CAPI event_id
-- (trial_qualified_<original_transaction_id>) lets Meta drop any duplicate from
-- an overlapping tick. The GitHub workflow stays as a backstop.
--
-- Reuses the DAD url + CRON_SECRET seeded in Vault for capi-trial-engaged
-- (0069), the same pattern as capi_direct_buy_tick. No-ops until both exist.
--
-- Already applied to prod via MCP on 2026-12-20; re-applying is safe
-- (create or replace; cron.schedule upserts by jobname).

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.capi_trial_qualified_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tick_url text;
  tick_secret text;
begin
  select replace(decrypted_secret, 'capi-trial-engaged', 'capi-trial-qualified') || '?hours=72'
    into tick_url
    from vault.decrypted_secrets where name = 'capi_trial_engaged_url';
  select decrypted_secret into tick_secret
    from vault.decrypted_secrets where name = 'capi_trial_engaged_secret';
  if tick_url is null or tick_secret is null or tick_url not like '%capi-trial-qualified%' then
    return;
  end if;
  perform net.http_get(
    url := tick_url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || tick_secret),
    timeout_milliseconds := 300000
  );
end;
$$;

comment on function public.capi_trial_qualified_tick() is
  'Fires DAD /api/cron/capi-trial-qualified?hours=72 (trial_qualified to Meta CAPI, 2h still-renewing rule). pg_cron every minute; GitHub Actions is a backstop.';

revoke all on function public.capi_trial_qualified_tick() from public, anon, authenticated;

select cron.schedule('capi-trial-qualified', '* * * * *', 'select public.capi_trial_qualified_tick()');

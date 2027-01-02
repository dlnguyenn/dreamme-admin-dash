-- 0183: web quiz sales (RevenueCat Web Billing) -> the same Meta "Purchase"
-- sender as 0178, as website events. Subscribe from RevenueCat is unchanged.
--
-- WEB SALES STAY OFF UNTIL SWITCHED ON. The start time is separate from the
-- app's: a shared one would send the refunded test sale of 2026-12-29.
--
-- ON (always reset web_started_at, so nothing earlier is sent):
--   update public.capi_purchase_config set web_enabled = true, web_started_at = now(), updated_at = now();
-- OFF:
--   update public.capi_purchase_config set web_enabled = false, updated_at = now();

alter table public.capi_purchase_config
  add column if not exists web_enabled    boolean not null default false,
  add column if not exists web_started_at timestamptz;

-- As in 0178, but the tick also runs when only web sales are on.
create or replace function public.capi_purchase_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tick_url text;
  tick_secret text;
begin
  if not exists (select 1 from public.capi_purchase_config
                 where (enabled and started_at is not null) or (web_enabled and web_started_at is not null)) then
    return;
  end if;
  select replace(decrypted_secret, 'capi-trial-engaged', 'capi-purchase') into tick_url
    from vault.decrypted_secrets where name = 'capi_trial_engaged_url';
  select decrypted_secret into tick_secret
    from vault.decrypted_secrets where name = 'capi_trial_engaged_secret';
  if tick_url is null or tick_secret is null or tick_url not like '%capi-purchase%' then
    return;
  end if;
  perform net.http_get(
    url := tick_url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || tick_secret),
    timeout_milliseconds := 300000
  );
end;
$$;

revoke all on function public.capi_purchase_tick() from public, anon, authenticated;

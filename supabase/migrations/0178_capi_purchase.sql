-- 0178: first subscription payments -> Meta Conversions API "Purchase", with
-- value and currency. Route: /api/cron/capi-purchase. Runs in parallel with
-- the Subscribe that RevenueCat's own Meta integration already sends.
--
-- NOTHING IS SENT UNTIL THE SWITCH IS ON. capi_purchase_config.enabled starts
-- FALSE, and the tick makes no HTTP call while it is.
--
-- ON (always reset started_at, the first time or again, so a gap is never
-- backfilled; only payments made after started_at are sent):
--   update public.capi_purchase_config set enabled = true, started_at = now(), updated_at = now();
-- OFF:
--   update public.capi_purchase_config set enabled = false, updated_at = now();
-- Full removal:
--   select cron.unschedule('capi-purchase');
--
-- Switch it off when Adapty starts sending both Subscribe and Purchase, or
-- every purchase is counted twice.

create table if not exists public.capi_purchase_config (
  id         boolean     primary key default true check (id),
  enabled    boolean     not null default false,
  started_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.capi_purchase_config (id) values (true) on conflict (id) do nothing;
alter table public.capi_purchase_config enable row level security;

create table if not exists public.capi_purchase_log (
  original_transaction_id text        primary key,
  rc_event_id             text,
  product_id              text,
  value                   numeric,
  currency                text,
  paid_at                 timestamptz,
  att_authorized          boolean,
  -- NAMES of the match keys sent, e.g. {em,anon_id,vendor_id}. Never values.
  match_keys              text[],
  -- Inserted as claimed before the send, then sent or send_failed.
  status                  text        not null check (status in ('claimed','sent','send_failed','gave_up','too_old','no_match_key')),
  attempts                integer     not null default 0,
  claimed_at              timestamptz,
  meta_response           jsonb,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
comment on table public.capi_purchase_log is
  'Claim, dedupe and audit for the server-side Purchase events sent to Meta. One row per original_transaction_id. No user id, email, IP or payload.';
alter table public.capi_purchase_log enable row level security;

-- Reuses the capi-trial-engaged Vault secrets (same host, same CRON_SECRET),
-- like capi_direct_buy_tick (0124).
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
  if not exists (select 1 from public.capi_purchase_config where enabled and started_at is not null) then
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

comment on function public.capi_purchase_tick() is
  'Fires DAD /api/cron/capi-purchase every 5 min while capi_purchase_config.enabled is on.';
revoke all on function public.capi_purchase_tick() from public, anon, authenticated;

select cron.schedule('capi-purchase', '*/5 * * * *', 'select public.capi_purchase_tick()');

-- 0166: cancel emails — one plain-text "what made you cancel?" from Dan,
-- 5-10 minutes after someone turns renewal off.
--
-- SWITCHES: cancel_email_config.paid_enabled and trial_enabled both start
-- FALSE, so this migration sends nothing. They are separate because a trial
-- cancel email would also reach the no-email arm of trial-email-v1 (0109).
-- Only cancels after *_started_at count, so switching on never backfills.
--
-- CRON: every 5 minutes, reusing the support-poll Vault secrets like 0109.
-- The tick makes an HTTP call only when a cancel is actually waiting.

create table if not exists public.cancel_email_config (
  id               boolean primary key default true check (id),
  paid_enabled     boolean     not null default false,
  paid_started_at  timestamptz,
  trial_enabled    boolean     not null default false,
  trial_started_at timestamptz,
  updated_at       timestamptz not null default now()
);
insert into public.cancel_email_config (id) values (true) on conflict (id) do nothing;
alter table public.cancel_email_config enable row level security;

create table if not exists public.cancel_email_sends (
  id                      uuid        primary key default gen_random_uuid(),
  -- the rc_events row, or 'manual:...' for people emailed by hand before this
  rc_event_id             text        not null unique,
  app_user_id             text        not null,
  original_transaction_id text,
  kind                    text        not null check (kind in ('paid', 'trial')),
  product_id              text,
  store                   text,
  cancelled_at            timestamptz,
  -- Inserted = claimed. Then sent_at or skip_reason. Neither = failed or
  -- crashed mid-send (see error); never retried.
  claimed_at              timestamptz not null default now(),
  sent_at                 timestamptz,
  skip_reason             text,
  message_id              text,
  error                   text,
  unsubscribed_at         timestamptz
);
-- One email per person, ever. A skipped cancel doesn't use it up.
create unique index if not exists cancel_email_sends_person_uidx
  on public.cancel_email_sends (app_user_id) where skip_reason is null;
alter table public.cancel_email_sends enable row level security;

create or replace function public.cancel_emails_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  poll_url text;
  poll_secret text;
begin
  if not exists (select 1 from public.cancel_email_config where id and (paid_enabled or trial_enabled)) then
    return;
  end if;
  if not exists (
    select 1 from public.rc_events e
     where e.type = 'CANCELLATION'
       and e.event_at > now() - interval '1 day'
       and e.cancel_reason = 'UNSUBSCRIBE'
       and e.environment = 'PRODUCTION'
       and e.received_at > now() - interval '60 minutes'
       and e.received_at <= now() - interval '5 minutes'
       and not exists (select 1 from public.cancel_email_sends s where s.rc_event_id = e.id)
  ) then
    return;
  end if;
  select replace(decrypted_secret, '/api/cron/support-poll', '/api/cron/cancel-emails') into poll_url
    from vault.decrypted_secrets where name = 'support_poll_url';
  select decrypted_secret into poll_secret
    from vault.decrypted_secrets where name = 'support_cron_secret';
  if poll_url is null or poll_secret is null or poll_url not like '%/api/cron/cancel-emails%' then
    return;
  end if;
  perform net.http_get(
    url := poll_url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || poll_secret),
    timeout_milliseconds := 300000
  );
end;
$$;

comment on function public.cancel_emails_tick() is
  'Fires /api/cron/cancel-emails every 5 min when a cancel is waiting and a cancel_email_config switch is on.';
revoke all on function public.cancel_emails_tick() from public, anon, authenticated;

select cron.schedule('cancel-emails', '*/5 * * * *', 'select public.cancel_emails_tick()');

-- On (Dan's yes):  update public.cancel_email_config set paid_enabled = true, paid_started_at = now(), updated_at = now() where id;
-- Off:             update public.cancel_email_config set paid_enabled = false, updated_at = now() where id;

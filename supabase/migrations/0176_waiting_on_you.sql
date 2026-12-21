-- The "Waiting on you" tab (src/components/WaitingOnYou.tsx, src/lib/waiting-on-you.ts).
--
-- One table, two kinds of row:
--   snapshot  the list as the vault's daily job last pushed it (waiting-on-dan.js push). Only the newest is kept.
--   action    a press in the tab: done, snooze (value = the day it comes back, YYYY-MM-DD), undo,
--             switch (value = on or off). applied_at is set once the vault page has taken it in; until then
--             the tab lays it over the snapshot, so nothing pressed is lost between pushes.
--
-- The list is private (the owner's own to-dos). Service role only, like 0170.

create table if not exists public.waiting_on_you (
  id               bigint generated always as identity primary key,
  kind             text not null check (kind in ('snapshot', 'action')),
  at               timestamptz not null default now(),
  -- snapshot rows
  built_at         timestamptz,
  default_go_ahead boolean,
  snapshot         jsonb,          -- { items, problems, creators, went_ahead, snoozed, counts }
  -- action rows
  item_id          text,
  action           text check (action in ('done', 'snooze', 'undo', 'switch')),
  value            text,
  applied_at       timestamptz,
  check (
    (kind = 'snapshot' and snapshot is not null and action is null)
    or (kind = 'action' and action is not null and snapshot is null
        and (action = 'switch' or item_id is not null))
  )
);
create index if not exists waiting_on_you_pending_idx on public.waiting_on_you (id) where kind = 'action' and applied_at is null;

alter table public.waiting_on_you enable row level security;
revoke all on public.waiting_on_you from anon, authenticated;

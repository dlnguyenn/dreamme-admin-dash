-- "Who needs me": the dated facts the status of each creator is worked out from (src/lib/creator-needs.ts).
-- No status is stored. Filled by DreamMe\Claude tools\creative-pipeline\creator_feed.py, which reads the
-- platforms every 15 minutes and never sends done_at or the snooze columns. last_text is now kept for our own
-- messages too. Service role only, as before (0148).
alter table public.creator_inbox_threads
  add column if not exists member_id     text,         -- the platform's creator id, same as creator_team.member_id
  add column if not exists creator_at    timestamptz,  -- their newest real message
  add column if not exists us_at         timestamptz,  -- our newest real message
  add column if not exists offer_at      timestamptz,  -- we sent the contract link
  add column if not exists accepted_at   timestamptz,  -- they accepted the contract (Sideshift's automatic line)
  add column if not exists brief_at      timestamptz,  -- we sent the brief link
  add column if not exists contract_step text,         -- Sideshift, not live yet: 'us' (approve it), or what blocks them ('signature', 'ad_authorization')
  add column if not exists snoozed_until timestamptz,
  add column if not exists snoozed_at    timestamptz;  -- a message from them after this ends the snooze
create index if not exists creator_inbox_threads_member_idx on public.creator_inbox_threads (source, member_id);

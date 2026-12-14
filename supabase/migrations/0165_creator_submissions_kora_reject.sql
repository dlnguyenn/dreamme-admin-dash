-- Creators > To review: Kora takes a deny since Dec 14, 2026, so a Kora video can be rejected like the others.
-- 0150 blocked it while Kora only had approve and request changes.
alter table public.creator_submissions drop constraint if exists creator_submissions_kora_no_reject;

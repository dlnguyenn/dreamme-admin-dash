-- Creators > To review: Dan can mark a video "Needs edit", beside his rating. Private, and separate from his
-- decision: nothing that sends to a creator reads it. The version is kept so a mark on an old cut drops off
-- when the creator uploads a new one under the same id. Set only by the page; the loader never sends it.
alter table public.creator_submissions add column if not exists needs_edit_at timestamptz;
alter table public.creator_submissions add column if not exists needs_edit_version integer;

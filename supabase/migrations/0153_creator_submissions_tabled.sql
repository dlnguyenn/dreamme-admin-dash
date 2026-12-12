-- Creators > To review: Dan can table a video for 24 hours. While tabled_until is in the future it sits in a
-- "Tabled" section; after that it is back in the queue on its own (no job needed, the page compares times).
-- Set and cleared only by the page. The loader (submissions_load.py) never sends it.
alter table public.creator_submissions add column if not exists tabled_until timestamptz;

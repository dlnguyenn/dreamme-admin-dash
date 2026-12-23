-- Creators > To review: Dan's edit notes for one video. His other note (creator_ratings.note) is about the
-- creator and shows on all their videos. Private; nothing that sends to a creator reads it.
alter table public.creator_submissions add column if not exists edit_note text;

-- Edit notes typed since the "Needs edit" button went live had nowhere to go but the creator's note. Move each one to the video
-- it was about, only where that is certain: exactly one marked video for that creator.
with one as (
  select source, member_id, min(submission_id) as submission_id
  from public.creator_submissions where needs_edit_at is not null
  group by source, member_id having count(*) = 1
), moved as (
  update public.creator_submissions s set edit_note = r.note
  from one join public.creator_ratings r on r.source = one.source and r.member_id = one.member_id
  where s.source = one.source and s.submission_id = one.submission_id and s.edit_note is null
    and r.note is not null and r.updated_at >= '2026-12-23T23:00:00Z'
  returning s.source, s.member_id
)
update public.creator_ratings r set note = null from moved where r.source = moved.source and r.member_id = moved.member_id;

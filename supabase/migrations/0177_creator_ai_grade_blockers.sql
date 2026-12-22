-- Rubric 2 (Dec 22 2026): the AI grade also lists what stops a video running as it is.
-- Written by grade_videos.py on the PC; the page only reads it. Advice only, like the rest of the grade.
alter table public.creator_ai_grades add column if not exists blockers text[] not null default '{}';

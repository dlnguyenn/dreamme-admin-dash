-- Organic Pipeline: what another Claude session needs to pick a draft up through the DAD MCP
-- (organic_pipeline_videos). first_line alone can't rebuild or check a video.
alter table public.organic_posts add column if not exists full_text   text; -- all of the on-screen text
alter table public.organic_posts add column if not exists notes       text; -- what is left to do before it goes out
alter table public.organic_posts add column if not exists hold_reason text; -- set = do not post, and why

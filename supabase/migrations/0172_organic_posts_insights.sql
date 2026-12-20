-- Organic Pipeline: the posting tool's deep read of one post (how long people watch, who they are).
-- Pamba takes one once a TikTok passes 200 views, then at 1k, 5k and so on. One jsonb, newest read wins:
-- shape is PostInsights in src/lib/organic-pipeline.ts. Null = never read.
alter table public.organic_posts add column if not exists insights jsonb;

-- Organic Pipeline "Ready to post": when a waiting post should go out, so the tab can say which accounts are empty.
alter table public.organic_posts add column if not exists scheduled_for timestamptz; -- Pamba: the booked time. HumanPost picks its own, so null.
alter table public.organic_posts add column if not exists queued_at     timestamptz; -- HumanPost: when it was queued. Long ago and not live = late.

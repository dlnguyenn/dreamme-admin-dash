-- Overview "Is this ours?": watch Facebook accounts too (0152 was TikTok only).
--
-- Kora can't connect Facebook for creators, so Krystyn "Ginger" Monroe's
-- Facebook posts go untracked. ScrapeCreators reads a public profile's or
-- Page's reels (the way Sideshift tracks Facebook). For Facebook, handle holds
-- the profile or Page link as normalizeFacebookAccount() spells it.
alter table public.creator_watch_accounts drop constraint if exists creator_watch_accounts_platform_check;
alter table public.creator_watch_accounts add constraint creator_watch_accounts_platform_check check (platform in ('tiktok', 'facebook'));

-- Ginger's Facebook profile, same start as her TikTok (Dec 7, Eastern).
insert into public.creator_watch_accounts (creator_id, creator_name, platform, handle, start_at)
values ('kora:cmun4b50k24nh10f31w0gp2er', 'Ginger Monroe', 'facebook', 'https://www.facebook.com/profile.php?id=61595058327098', timestamptz '2026-12-07 00:00:00 America/New_York')
on conflict (platform, handle) do nothing;

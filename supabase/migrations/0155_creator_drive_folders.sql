-- Sidebar Creators tab, To review: raw clips creators uploaded from the brief page to Google Drive.
-- One row per creator folder in the drop-off folder, written by the hourly creator-review-queue task
-- (Claude tools/creative-pipeline/drive_raws_load.py), which reads Drive read-only. The page matches folders to
-- creators by name (src/lib/creator-raws.ts). creator_drive_checks holds the last successful read, so the page can
-- say "not checked" instead of "no raws" when the read is late. Service role only.
create table if not exists public.creator_drive_folders (
  folder_id   text primary key,
  folder_name text not null,
  file_count  integer not null default 0,
  latest_at   timestamptz,
  checked_at  timestamptz not null default now()
);
create table if not exists public.creator_drive_checks (
  id         text primary key default 'raws' check (id = 'raws'),
  last_ok_at timestamptz,
  error      text
);
alter table public.creator_drive_folders enable row level security;
alter table public.creator_drive_checks enable row level security;
revoke all on public.creator_drive_folders from anon, authenticated;
revoke all on public.creator_drive_checks from anon, authenticated;

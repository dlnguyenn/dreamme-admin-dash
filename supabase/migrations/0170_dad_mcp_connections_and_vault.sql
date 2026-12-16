-- Two things for the MCP connectors tab.
--
-- 1. dad_mcp_connections: apps (claude.ai, Claude Code) a person connected to the DAD MCP by approving them
--    while signed in with Google. Kept apart from mcp_oauth_tokens on purpose: that table backs the image MCP,
--    whose consent page takes a shared password, and its tokens must never open the DAD MCP.
--    One row per connection; a refresh replaces the hashes in place. Only SHA-256 hashes are stored.
-- 2. vault_files / vault_chunks: the readable text of the vault, searchable, for the MCP's knowledge tools.
--    Filled by scripts/vault-index.mjs. `audience` decides who may read a row:
--      all    = the same text for everyone
--      owner  = only the owner's connections (private files, and the full text of pages that mention them)
--      shared = the version of such a page with the private mentions taken out, for other admins
--      manager = the campaign manager's version: only pages on the vault's manager list, confidential passages cut
--
-- Service role only, like 0113.

alter table public.mcp_oauth_codes
  add column if not exists resource      text,
  add column if not exists account_email text;

create table if not exists public.dad_mcp_connections (
  id                 uuid primary key default gen_random_uuid(),
  account_email      text not null,
  client_id          text not null,
  client_name        text,
  access_hash        text not null unique,
  access_expires_at  timestamptz not null,
  refresh_hash       text not null unique,
  refresh_expires_at timestamptz not null,
  created_at         timestamptz not null default now(),
  last_used_at       timestamptz,
  revoked_at         timestamptz
);
alter table public.dad_mcp_connections enable row level security;
revoke all on public.dad_mcp_connections from anon, authenticated;

create table if not exists public.vault_files (
  path       text primary key,
  area       text not null,               -- wiki, or the folder under raw-sources
  title      text not null,
  bytes      bigint not null,
  readable   boolean not null,            -- false = picture, video, font: listed, not readable as text
  private    boolean not null,
  manager    boolean not null default false, -- true = a campaign manager may read its 'manager' version
  check (not (private and manager)),
  sha        text not null,               -- of the text as indexed, its audience included
  updated_at timestamptz not null default now()
);

create table if not exists public.vault_chunks (
  path     text not null references public.vault_files (path) on delete cascade,
  audience text not null check (audience in ('all', 'owner', 'shared', 'manager')),
  n        int  not null,
  start_at int  not null,                 -- character offset in that audience's text
  body     text not null,
  tsv      tsvector generated always as
             (to_tsvector('english'::regconfig, regexp_replace(body, 'https?://\S+', ' ', 'g'))) stored,
  primary key (path, audience, n)
);
create index if not exists vault_chunks_tsv_idx on public.vault_chunks using gin (tsv);

-- One row: which vault commit the index holds, and the counts the tab shows.
create table if not exists public.vault_index_state (
  id          int primary key default 1 check (id = 1),
  commit      text not null,
  finished_at timestamptz not null default now(),
  redacted    jsonb not null default '[]'::jsonb  -- files where something that looks like a key was blanked out
);

alter table public.vault_files enable row level security;
alter table public.vault_chunks enable row level security;
alter table public.vault_index_state enable row level security;
revoke all on public.vault_files, public.vault_chunks, public.vault_index_state from anon, authenticated;

-- Replace one file in a single transaction, so a page that turned private is never half readable.
create or replace function public.vault_put_file(p_file jsonb, p_chunks jsonb)
returns void language plpgsql set search_path = public set statement_timeout = '60s' as $$
begin
  delete from vault_files where path = p_file->>'path';
  insert into vault_files (path, area, title, bytes, readable, private, manager, sha)
  values (p_file->>'path', p_file->>'area', p_file->>'title', (p_file->>'bytes')::bigint,
          (p_file->>'readable')::boolean, (p_file->>'private')::boolean, coalesce((p_file->>'manager')::boolean, false), p_file->>'sha');
  insert into vault_chunks (path, audience, n, start_at, body)
  select p_file->>'path', c->>'audience', (c->>'n')::int, (c->>'start_at')::int, c->>'body'
  from jsonb_array_elements(p_chunks) c;
end $$;

-- Best chunk per file, best files first. The audience filter sits in the WHERE, not in the caller.
create or replace function public.vault_search(p_query text, p_reader text, p_area text default null, p_limit int default 20)
returns table (path text, title text, area text, private boolean, start_at int, snippet text)
language sql stable set search_path = public as $$
  with q as (select websearch_to_tsquery('english', p_query) as tsq),
  hits as materialized (
    select c.path, c.start_at, c.body, f.title, f.area, f.private,
           ts_rank(c.tsv, q.tsq)
             * case when f.area = 'wiki' then 4 else 1 end
             * case when to_tsvector('english', f.title || ' ' || replace(replace(f.path, '-', ' '), '/', ' ')) @@ q.tsq then 4 else 1 end as score
    from q, vault_chunks c join vault_files f using (path)
    where c.tsv @@ q.tsq
      and case p_reader
            when 'owner' then c.audience in ('all', 'owner')
            when 'team' then c.audience in ('all', 'shared') and not f.private
            when 'manager' then c.audience = 'manager' and f.manager
            else false end
      and (p_area is null or f.area = p_area)
    limit 20000
  ),
  best as (select distinct on (h.path) h.* from hits h order by h.path, h.score desc),
  top as (select * from best order by score desc limit least(greatest(p_limit, 1), 50))
  select t.path, t.title, t.area, t.private, t.start_at,
         ts_headline('english', t.body, (select tsq from q), 'StartSel="", StopSel="", MaxWords=45, MinWords=20, MaxFragments=2, FragmentDelimiter=" … "')
  from top t order by t.score desc;
$$;

-- What the tab and knowledge_list show per folder.
create or replace function public.vault_areas(p_reader text)
returns table (area text, files bigint, readable bigint, private_files bigint, bytes bigint)
language sql stable set search_path = public as $$
  select f.area, count(*), count(*) filter (where f.readable), count(*) filter (where f.private), coalesce(sum(f.bytes), 0)::bigint
  from vault_files f 
  where case p_reader when 'owner' then true when 'team' then not f.private when 'manager' then f.manager else false end
  group by f.area order by f.area;
$$;

revoke execute on function public.vault_put_file(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.vault_search(text, text, text, int) from public, anon, authenticated;
revoke execute on function public.vault_areas(text) from public, anon, authenticated;
grant execute on function public.vault_put_file(jsonb, jsonb) to service_role;
grant execute on function public.vault_search(text, text, text, int) to service_role;
grant execute on function public.vault_areas(text) to service_role;

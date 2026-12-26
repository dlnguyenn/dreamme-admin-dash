-- Access for tables only the server uses: row security on, nothing granted to the browser roles.
-- Records changes already made on the live database, so a rebuild from these files ends up the same.
-- Safe to run again: it only touches what isn't already in place.

begin;
set local lock_timeout = '5s';

do $$
declare t text;
begin
  foreach t in array array[
    'support_messages', 'support_drafts', 'support_actions', 'support_threads', 'support_cursors',
    'stripe_customer_names', 'viral_slideshows', 'synthid_research_runs', 'resource_references',
    'resources', '_migrations', 'feature_requests'
  ] loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then
      execute format('alter table public.%I enable row level security', t);
    end if;
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- The Feature Requests tab reads through /api/feature-requests.
drop policy if exists "feature_requests_anon_read" on public.feature_requests;
drop policy if exists "feature_requests_anon_write" on public.feature_requests;

-- The Resources tab still reads its table from the browser (API.fetchResources): read only.
grant select on public.resources to anon;
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'resources' and policyname = 'resources_public_read'
  ) then
    create policy resources_public_read on public.resources for select to anon using (true);
  end if;
end $$;

-- cull_schedule: only the server writes it.
drop policy if exists cull_schedule_anon_write on public.cull_schedule;
revoke insert, update, delete, truncate on public.cull_schedule from anon, authenticated;

commit;

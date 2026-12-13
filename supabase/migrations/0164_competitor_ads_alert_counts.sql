-- Why: the Overview's two competitor alerts asked competitor_ads about 40
-- separate questions on every recompute (a count per brand, per condition and
-- per ad format), roughly 10,000 requests a day. Each function below answers
-- one alert's questions in a single read. They are computed fresh, not kept
-- until the next scrape: the windows move with the clock, and captures and
-- re-tagging change rows between scrapes.

-- lib/overview-scrape-health.ts: one row per active brand that has any ads.
--   no_media           live ads saved without a video or image
--   no_media_new       of those, first seen within 12 h before the last scrape
--   no_media_with_copy of those, how many share a collation group with any ad
--                      on the page that has a frame, live or not
create or replace function public.competitor_scrape_counts()
returns table (page_id text, live bigint, no_media bigint, no_media_new bigint, no_media_with_copy bigint)
language sql
stable
set search_path = ''
as $$
  with ads as materialized (
    select a.page_id, a.collation_id, a.is_active,
           a.is_active and a.media_type = 'unknown' as blank,
           a.first_seen_at >= b.last_scraped_at - interval '12 hours' as is_new,
           a.thumbnail_url is not null as has_frame
      from public.competitor_ads a
      join public.competitor_brands b on b.page_id = a.page_id
     where b.active
  ),
  copies as (
    select distinct ads.page_id, ads.collation_id
      from ads
     where ads.has_frame and ads.collation_id <> ''
  )
  select ads.page_id,
         count(*) filter (where ads.is_active),
         count(*) filter (where ads.blank),
         count(*) filter (where ads.blank and ads.is_new),
         count(*) filter (where ads.blank and copies.collation_id is not null)
    from ads
    left join copies on copies.page_id = ads.page_id and copies.collation_id = ads.collation_id
   group by ads.page_id;
$$;

-- lib/overview-competitor-formats.ts: one row per requested page.
--   tracked_since  when the scrape first saw an ad of theirs
--   recent         classified ads first seen since p_window_start, oldest first
--   prior          per format in `recent`: ads first seen before the window and
--                  still running after p_lookback_start (formats with none are absent)
-- `media_type <> 'unknown'` also leaves out rows with no media_type, on purpose.
create or replace function public.competitor_format_counts(
  p_pages text[], p_window_start timestamptz, p_lookback_start timestamptz
)
returns table (page_id text, tracked_since timestamptz, recent json, prior json)
language sql
stable
set search_path = ''
as $$
  with recent_ads as materialized (
    select a.page_id, a.id, a.visual_format, a.first_seen_at, a.is_active, a.hook
      from public.competitor_ads a
     where a.page_id = any (p_pages)
       and a.visual_format is not null
       and a.media_type <> 'unknown'
       and a.first_seen_at >= p_window_start
  ),
  prior_counts as (
    select a.page_id, a.visual_format, count(*) as n
      from public.competitor_ads a
     where a.page_id = any (p_pages)
       and a.media_type <> 'unknown'
       and a.first_seen_at < p_window_start
       and a.last_seen_at >= p_lookback_start
       and (a.page_id, a.visual_format) in (select r.page_id, r.visual_format from recent_ads r)
     group by a.page_id, a.visual_format
  )
  select p.page_id,
         (select min(a.first_seen_at) from public.competitor_ads a where a.page_id = p.page_id),
         coalesce((
           select json_agg(json_build_object(
                    'visual_format', r.visual_format, 'first_seen_at', r.first_seen_at,
                    'is_active', r.is_active, 'hook', r.hook) order by r.first_seen_at, r.id)
             from recent_ads r where r.page_id = p.page_id), '[]'::json),
         coalesce((
           select json_object_agg(c.visual_format, c.n)
             from prior_counts c where c.page_id = p.page_id), '{}'::json)
    from unnest(p_pages) as p(page_id);
$$;

-- The dashboard's server is the only caller.
revoke execute on function public.competitor_scrape_counts() from public, anon, authenticated;
revoke execute on function public.competitor_format_counts(text[], timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.competitor_scrape_counts() to service_role;
grant execute on function public.competitor_format_counts(text[], timestamptz, timestamptz) to service_role;

notify pgrst, 'reload schema';

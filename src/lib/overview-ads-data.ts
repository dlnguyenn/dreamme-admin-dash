/**
 * Reads for Overview > Ad performance (src/lib/overview-ads.ts shapes them).
 * Server only: singular_ad_daily has no anon policy. Three selects, no writes.
 */
import { sbAll } from "@/lib/revenue-plan/db";
import { easternDate } from "@/lib/socialViews";
import type { VideoDayRow } from "@/lib/ad-watch";
import { SINGULAR_MATURE_DAYS } from "@/lib/overview-paid";
import {
  PATTERN_WINDOW,
  PAYER_FLOOR,
  buildOverviewAds,
  isoMinus,
  payerDays,
  type AdDayRow,
  type OverviewAdsPayload,
  type SingularAdRow,
} from "@/lib/overview-ads";

const META_COLS =
  "date,ad_id,ad_name,adset_name,campaign_id,campaign_name,effective_status,spend,impressions,clicks," +
  "video_id,video_3sec_views,video_thruplays,thumbnail_url,image_url";

export async function loadOverviewAds(now = new Date()): Promise<OverviewAdsPayload> {
  const until = isoMinus(easternDate(now), SINGULAR_MATURE_DAYS);
  // The longest window's payer days start earlier than the window itself.
  const since = [isoMinus(until, PATTERN_WINDOW - 1), payerDays(PATTERN_WINDOW, until)?.since ?? PAYER_FLOOR].sort()[0];
  const range = `date=gte.${since}&date=lte.${until}`;
  // Meta or Singular failing fails the card: half of it would show wrong costs.
  // Watch time is an extra, so without it the card only loses that column.
  const [meta, singular, video] = await Promise.all([
    sbAll<AdDayRow>("internal", `ad_insights_daily?select=${META_COLS}&${range}&campaign_name=ilike.*ios*&order=date.asc,ad_id.asc`),
    sbAll<SingularAdRow & { synced_at: string | null }>(
      "internal",
      `singular_ad_daily?select=date,ad_id,campaign_id,installs,trial_starts,paid_conversions,subscribes,revenue,synced_at&source=eq.facebook&${range}&order=date.asc,ad_id.asc,campaign_id.asc,adset_id.asc`,
    ),
    sbAll<VideoDayRow>("internal", `ad_video_daily?select=ad_id,date,plays,avg_watch_s,finished,curve&${range}&order=date.asc,ad_id.asc`).catch((e: unknown) => {
      console.error("[overview-ads] watch time read failed:", e);
      return [] as VideoDayRow[];
    }),
  ]);
  if (meta.length > 0 && singular.length === 0) throw new Error("Singular has no ad rows for these days");
  const singularSyncedAt = singular.reduce<string | null>((m, r) => (r.synced_at && (!m || r.synced_at > m) ? r.synced_at : m), null);
  return buildOverviewAds({ now, until, meta, singular, video, singularSyncedAt });
}

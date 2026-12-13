/**
 * "A competitor started trying a new ad format", for the Overview's
 * "Needs attention" strip. Dan (2026-12-05): alert when Shotsy or MeAgain
 * "start trying a new format".
 *
 * Format = `competitor_ads.visual_format`, the label Outlier's classifier
 * gives each ad (ugc_talking_head, post_it, greenscreen…). Ads saved with no
 * media (media_type 'unknown', mostly age-gated) still get a label, but it is
 * guessed from the caption alone, so they are left out on both sides of the
 * comparison. A new format hiding in age-gated ads only shows up once the
 * creative is captured (the scrape health alert covers that gap).
 *
 * Rule (pure, tested in tests/overview-competitor-formats.test.ts): a format
 * with at least MIN_ADS ads first seen in the last WINDOW_DAYS, that the
 * brand had no ads running in during the LOOKBACK_DAYS before (older ads
 * still running count, not just launches), and only once we've
 * tracked the brand for BASELINE_DAYS (Shotsy's first scrape on 2026-11-22
 * made every format look new). On MeAgain's history since July this would
 * have fired three times: letter_text (Aug 11), comment_response (Aug 18)
 * and post_it (Nov 7).
 */
import type { UrgentAlert } from "@/lib/overview-alerts";
import { sbRpc } from "@/lib/revenue-plan/db";
import {
  LOOKBACK_DAYS,
  VISUAL_FORMAT_IGNORE,
  WINDOW_DAYS,
  findNewFormats,
  formatLabel,
  type BrandFormatInput,
} from "@/lib/competitor-ads-tab/new-formats";

export type { BrandFormatInput, RecentFormatAd } from "@/lib/competitor-ads-tab/new-formats";

/** The competitors Dan wants watched for this (page_id → name). */
export const FORMAT_WATCH: { pageId: string; name: string }[] = [
  { pageId: "539227915950887", name: "MeAgain" },
  { pageId: "395893520263618", name: "Shotsy" },
];

const DAY = 86_400_000;
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

export function buildNewFormatAlerts(now: Date, brands: BrandFormatInput[]): UrgentAlert[] {
  const windowStart = now.getTime() - WINDOW_DAYS * DAY;
  return findNewFormats(now, brands).map((f) => {
    // Say how much history the "none before" rests on (Shotsy's starts Nov 22).
    const historyDays = Math.min(LOOKBACK_DAYS, Math.floor((windowStart - Date.parse(f.trackedSince)) / DAY));
    return {
      id: `competitor-format:${f.pageId}:${f.format}`,
      fingerprint: `${f.pageId}:${f.format}`,
      level: "warning",
      title: `${f.name} is trying a new format: ${formatLabel(f.format)}`,
      detail:
        `${f.ads} ads since ${shortDate(f.first)} (${f.live} still live). ` +
        (historyDays >= LOOKBACK_DAYS
          ? `They ran none like this in the ${LOOKBACK_DAYS} days before.`
          : `They ran none like this in the ${historyDays} days before (all the history we have for them).`) +
        (f.hook ? ` Example hook: "${f.hook.slice(0, 120)}${f.hook.length > 120 ? "…" : ""}"` : ""),
      link: { tab: "competitor-ads", label: "Competitor ads" },
    };
  });
}

// ---------------------------------------------------------------------------
// Fetcher (DreamMe Internal, the database Outlier writes to)

/** One row per watched page (migration 0164). `prior` leaves out formats with
 *  no earlier ads. */
interface FormatCounts {
  page_id: string;
  tracked_since: string | null;
  recent: { visual_format: string; first_seen_at: string; is_active: boolean; hook: string | null }[];
  prior: Record<string, number>;
}

export async function loadNewFormatAlerts(now = new Date()): Promise<UrgentAlert[]> {
  const rows = await sbRpc<FormatCounts[]>("competitor_format_counts", {
    p_pages: FORMAT_WATCH.map((w) => w.pageId),
    p_window_start: new Date(now.getTime() - WINDOW_DAYS * DAY).toISOString(),
    p_lookback_start: new Date(now.getTime() - (WINDOW_DAYS + LOOKBACK_DAYS) * DAY).toISOString(),
  });
  const rowOf = new Map(rows.map((r) => [r.page_id, r]));
  const inputs = FORMAT_WATCH.map(({ pageId, name }): BrandFormatInput => {
    const row = rowOf.get(pageId);
    const recent = (row?.recent ?? []).map((r) => ({
      format: r.visual_format,
      firstSeenAt: r.first_seen_at,
      isActive: r.is_active,
      hook: r.hook,
    }));
    const formats = [...new Set(recent.map((r) => r.format))].filter((f) => !VISUAL_FORMAT_IGNORE.has(f));
    return {
      pageId,
      name,
      trackedSince: row?.tracked_since ?? null,
      recent,
      priorCounts: Object.fromEntries(formats.map((f) => [f, row?.prior[f] ?? 0])),
    };
  });
  return buildNewFormatAlerts(now, inputs);
}

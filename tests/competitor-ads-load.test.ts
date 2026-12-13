import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sbGet, sbRpc, sbCount } = vi.hoisted(() => ({ sbGet: vi.fn(), sbRpc: vi.fn(), sbCount: vi.fn() }));
vi.mock("@/lib/revenue-plan/db", () => ({ sbGet, sbRpc, sbCount }));

import { FORMAT_WATCH, loadNewFormatAlerts } from "@/lib/overview-competitor-formats";
import { loadScrapeHealthAlerts } from "@/lib/overview-scrape-health";

const NOW = new Date("2026-06-15T12:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const brand = (page_id: string, brand_name: string) => ({
  page_id,
  brand_name,
  page_name: null,
  last_scraped_at: ago(0.2),
  last_scrape_error: null,
  last_scrape_error_at: null,
});

beforeEach(() => {
  sbGet.mockReset();
  sbRpc.mockReset();
  sbCount.mockReset();
});
afterEach(() => {
  // The point of the change: no per-brand or per-format reads of the table.
  expect(sbCount).not.toHaveBeenCalled();
  expect(sbGet.mock.calls.filter(([, path]) => String(path).startsWith("competitor_ads"))).toEqual([]);
  expect(sbRpc).toHaveBeenCalledTimes(1);
});

describe("loadScrapeHealthAlerts", () => {
  beforeEach(() => {
    sbGet.mockImplementation(async (_p: string, path: string) =>
      path.startsWith("competitor_brands") ? [brand("1", "Acme"), brand("2", "Empty")] : [],
    );
  });

  it("matches each brand to its own counts, and a brand with no ads to zeros", async () => {
    sbRpc.mockResolvedValue([{ page_id: "1", live: 40, no_media: 20, no_media_new: 3, no_media_with_copy: 5 }]);
    const alerts = await loadScrapeHealthAlerts(NOW);
    expect(alerts.map((a) => a.id)).toEqual(["scrape:no-media:1"]);
    expect(alerts[0].title).toBe("20 of 40 live Acme ads (50%) have no video or image");
    expect(alerts[0].detail).toContain("fills in 5 from a captured copy");
    expect(alerts[0].detail).toContain("the other 15 show blank");
    expect(alerts[0].detail).toContain("3 of the 20 came in with the latest scrape");
  });

  it("fails loudly when the counts can't be read", async () => {
    sbRpc.mockRejectedValue(new Error("boom"));
    await expect(loadScrapeHealthAlerts(NOW)).rejects.toThrow("boom");
  });
});

describe("loadNewFormatAlerts", () => {
  const ad = (visual_format: string, days: number, hook: string | null = null) => ({
    visual_format,
    first_seen_at: ago(days),
    is_active: true,
    hook,
  });

  it("asks for a 7-day window and 90 days before it, and flags only formats with no earlier ads", async () => {
    sbRpc.mockResolvedValue([
      {
        page_id: FORMAT_WATCH[0].pageId,
        tracked_since: ago(200),
        recent: [ad("post_it", 3, "made-up hook"), ad("post_it", 2), ad("meme", 2), ad("meme", 1), ad("other", 1), ad("other", 1)],
        prior: { meme: 4, other: 9 },
      },
    ]);
    const alerts = await loadNewFormatAlerts(NOW);
    expect(sbRpc).toHaveBeenCalledWith("competitor_format_counts", {
      p_pages: FORMAT_WATCH.map((w) => w.pageId),
      p_window_start: ago(7),
      p_lookback_start: ago(97),
    });
    expect(alerts.map((a) => a.id)).toEqual([`competitor-format:${FORMAT_WATCH[0].pageId}:post_it`]);
    expect(alerts[0].detail).toContain('"made-up hook"');
  });
});

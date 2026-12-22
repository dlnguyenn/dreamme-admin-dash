import { describe, expect, it } from "vitest";
import {
  PATTERN_MIN_VIDEOS,
  UNTIL_LAG_DAYS,
  aggregate,
  buildOverviewAds,
  buildPattern,
  buildWindow,
  creatives,
  isInstallGoal,
  isIosCampaign,
  patternAlerts,
  payerDays,
  permutationP,
  spearman,
  type AdDayRow,
  type SingularAdRow,
} from "@/lib/overview-ads";
import { SINGULAR_MATURE_DAYS } from "@/lib/overview-paid";

const UNTIL = "2026-12-17";
const ad = (o: Partial<AdDayRow> & { ad_id: string }): AdDayRow => ({
  date: "2026-12-10",
  ad_name: o.ad_id,
  adset_name: "set",
  campaign_id: "c1",
  campaign_name: "SCALING Campaign (iOS)",
  effective_status: "ACTIVE",
  spend: 200,
  impressions: 10000,
  clicks: 200,
  video_id: `v-${o.ad_id}`,
  video_3sec_views: 5000,
  video_thruplays: 1000,
  thumbnail_url: null,
  image_url: null,
  ...o,
});
const sng = (ad_id: string, trial_starts: number, installs = 40, date = "2026-12-10"): SingularAdRow => ({ ad_id, trial_starts, installs, date });

/** n videos whose hook rises with i; trials come from `trials(i)`. */
const series = (n: number, trials: (i: number) => number) => ({
  meta: Array.from({ length: n }, (_, i) => ad({ ad_id: `a${i}`, video_3sec_views: 3000 + i * 200, video_thruplays: (3000 + i * 200) / 5 })),
  singular: Array.from({ length: n }, (_, i) => sng(`a${i}`, trials(i))),
});
const hookOf = (s: { meta: AdDayRow[]; singular: SingularAdRow[] }) =>
  buildPattern("hook", creatives(aggregate(s.meta, s.singular, "2026-10-01", UNTIL)));

describe("campaign names", () => {
  it("keeps iOS app campaigns only", () => {
    expect(isIosCampaign("SCALING Campaign (iOS)")).toBe(true);
    expect(isIosCampaign("MSG iOS C1 2026-11-23")).toBe(true);
    expect(isIosCampaign("FB_iOS_US_Install · C")).toBe(true);
    expect(isIosCampaign("SCALING Campaign (Android)")).toBe(false);
    expect(isIosCampaign("iOS website quiz")).toBe(false);
    expect(isIosCampaign(null)).toBe(false);
  });
  it("spots install-goal campaigns", () => {
    expect(isInstallGoal("FB_iOS_US_Install · C")).toBe(true);
    expect(isInstallGoal("SCALING Campaign (iOS)")).toBe(false);
  });
});

describe("payers", () => {
  // UNTIL is 3 days back, so installs 14 days old end on Dec 6.
  const paid = (ad_id: string, date: string, o: Partial<SingularAdRow>): SingularAdRow => ({ ...sng(ad_id, 10, 40, date), ...o });

  it("uses the same number of days, ending 14 days ago, never before payments were tracked", () => {
    expect(UNTIL_LAG_DAYS).toBe(SINGULAR_MATURE_DAYS);
    expect(payerDays(14, UNTIL)).toEqual({ since: "2026-11-23", until: "2026-12-06" });
    expect(payerDays(56, UNTIL)).toEqual({ since: "2026-10-30", until: "2026-12-06" });
    expect(payerDays(14, "2026-11-01")).toBeNull();
  });

  it("divides spend and revenue on those days only, and counts direct buyers", () => {
    const w = buildWindow(
      [ad({ ad_id: "a" }), ad({ ad_id: "a", date: "2026-12-01", spend: 600 }), ad({ ad_id: "new" }), ad({ ad_id: "off", date: "2026-12-01", spend: 120 })],
      [
        paid("a", "2026-12-01", { paid_conversions: 19, subscribes: 1, revenue: "600" }),
        paid("a", "2026-12-10", { paid_conversions: 50, revenue: 999 }),
        paid("off", "2026-12-01", { paid_conversions: 4, revenue: 40 }),
      ],
      14,
      UNTIL,
    );
    const c = w.campaigns[0];
    const by = (id: string) => c.ads.find((x) => x.id === id);
    expect(by("a")!.pay).toMatchObject({ spend: 600, payers: 20, costPerPayer: 30, revenuePerPayer: 30, thin: false });
    expect(by("a")!.spend).toBe(200);
    expect(by("new")!.pay).toBeNull();
    expect(by("off")).toBeUndefined();
    expect(c.pay).toMatchObject({ spend: 720, payers: 24, costPerPayer: 30 });
  });

  it("ignores subscribes from before they meant a direct purchase, and never divides by zero", () => {
    const w = buildWindow([ad({ ad_id: "a", date: "2026-11-20" }), ad({ ad_id: "a" })], [paid("a", "2026-11-20", { paid_conversions: 0, subscribes: 8, revenue: 0 })], 30, UNTIL);
    expect(w.campaigns[0].ads[0].pay).toMatchObject({ payers: 0, costPerPayer: null, revenuePerPayer: null, thin: true });
  });
});

describe("buildWindow", () => {
  it("joins the two sources on the same days and works out each step", () => {
    const w = buildWindow(
      [ad({ ad_id: "a" }), ad({ ad_id: "a", date: "2026-12-18", spend: 999 })],
      [sng("a", 10, 50), sng("a", 99, 99, "2026-12-18")],
      14,
      UNTIL,
    );
    const a = w.campaigns[0].ads[0];
    expect(w.since).toBe("2026-12-04");
    expect(a).toMatchObject({ spend: 200, installs: 50, trials: 10, costPerTrial: 20, thin: false });
    expect(a.hook).toBeCloseTo(0.5);
    expect(a.hold).toBeCloseTo(0.2);
    expect(a.ctr).toBeCloseTo(0.02);
    expect(a.clickToInstall).toBeCloseTo(0.25);
    expect(a.installToTrial).toBeCloseTo(0.2);
  });

  it("leaves hook and hold blank for images and out of the campaign average", () => {
    const w = buildWindow(
      [ad({ ad_id: "v" }), ad({ ad_id: "img", video_id: null, video_3sec_views: 0, video_thruplays: 0, impressions: 90000 })],
      [],
      14,
      UNTIL,
    );
    const img = w.campaigns[0].ads.find((a) => a.id === "img")!;
    expect(img).toMatchObject({ video: false, hook: null, hold: null, costPerTrial: null, thin: true });
    expect(w.campaigns[0].total.hook).toBeCloseTo(0.5);
  });

  it("keeps trials Singular couldn't tie to an ad out of the ads, and says how many", () => {
    const loose = { ...sng("", 5), ad_id: null, campaign_id: "c1" };
    const w = buildWindow([ad({ ad_id: "a" })], [{ ...sng("a", 15), campaign_id: "c1" }, loose, { ...loose, date: "2026-12-18" }], 14, UNTIL);
    expect(w.campaigns[0]).toMatchObject({ untiedTrials: 5, costWithUntied: 10 });
    expect(w.campaigns[0].total.trials).toBe(15);
  });

  it("lists install-goal campaigns after the rest, whatever they spend", () => {
    const w = buildWindow(
      [ad({ ad_id: "i", campaign_id: "c2", campaign_name: "FB_iOS_US_Install · A", spend: 5000 }), ad({ ad_id: "s" })],
      [],
      14,
      UNTIL,
    );
    expect(w.campaigns.map((c) => c.installGoal)).toEqual([false, true]);
  });
});

describe("patterns", () => {
  it("ranks ties evenly and returns null for a flat side", () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1);
    expect(spearman([1, 1, 2, 2], [1, 1, 2, 2])).toBeCloseTo(1);
    expect(spearman([1, 1, 1], [1, 2, 3])).toBeNull();
  });

  it("gives the same chance every time for the same data", () => {
    const a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const b = [2, 1, 4, 3, 6, 5, 8, 7, 10, 9];
    expect(permutationP(a, b, 0.9)).toBe(permutationP(a, b, 0.9));
    expect(permutationP(a, b, spearman(a, b)!)).toBeLessThan(0.01);
  });

  it("calls a strong link clear and gives its direction", () => {
    const p = hookOf(series(12, (i) => 5 + i * 2));
    expect(p).toMatchObject({ state: "clear", direction: "up", videos: 12 });
    expect(p.high!.vsUsual).toBeGreaterThan(p.low!.vsUsual);
    expect(hookOf(series(12, (i) => 40 - i * 2))).toMatchObject({ state: "clear", direction: "down" });
  });

  it("says none when trials don't follow the stat", () => {
    expect(hookOf(series(12, (i) => [10, 14, 9, 13, 11, 12][i % 6]))).toMatchObject({ state: "none", direction: null });
  });

  it("says none when one big video pulls the money the other way", () => {
    // Trials per dollar rise with the hook video by video, but the lowest-hook
    // video holds most of the spend and does best of all.
    const s = series(12, (i) => 5 + i * 2);
    s.meta[0].spend = 20000;
    s.singular[0].trial_starts = 2400;
    const p = hookOf(s);
    expect(p.rho!).toBeGreaterThan(0);
    expect(p.p!).toBeLessThan(0.1);
    expect(p.high!.vsUsual).toBeLessThan(p.low!.vsUsual);
    expect(p).toMatchObject({ state: "none", direction: null });
  });

  it("waits until there are enough videos, however good they look", () => {
    const p = hookOf(series(PATTERN_MIN_VIDEOS - 1, (i) => 5 + i * 5));
    expect(p).toMatchObject({ state: "waiting", rho: null, high: null });
  });

  it("counts a video once however many ads run it", () => {
    const meta = [ad({ ad_id: "a", video_id: "same" }), ad({ ad_id: "b", video_id: "same" }), ad({ ad_id: "c" })];
    const list = creatives(aggregate(meta, [], "2026-10-01", UNTIL));
    // No trials anywhere means no usual rate to compare with.
    expect(list).toHaveLength(0);
    const withTrials = creatives(aggregate(meta, [sng("a", 5), sng("b", 5), sng("c", 5)], "2026-10-01", UNTIL));
    expect(withTrials.map((c) => c.sums.spend).sort()).toEqual([200, 400]);
  });

  it("ignores install-goal campaigns and videos with little spend", () => {
    const meta = [
      ad({ ad_id: "i", campaign_id: "c2", campaign_name: "FB_iOS_US_Install · A" }),
      ad({ ad_id: "small", spend: 20 }),
      ad({ ad_id: "ok" }),
    ];
    const list = creatives(aggregate(meta, [sng("i", 5), sng("small", 5), sng("ok", 5)], "2026-10-01", UNTIL));
    expect(list.map((c) => c.name)).toEqual(["ok"]);
  });

  it("judges a video against its own campaign, so a pricier campaign is not a pattern", () => {
    // Campaign 2 has high hooks and half the trials per dollar, but inside each
    // campaign trials are level.
    const meta: AdDayRow[] = [];
    const singular: SingularAdRow[] = [];
    for (let i = 0; i < 12; i++) {
      const second = i >= 6;
      meta.push(ad({ ad_id: `a${i}`, campaign_id: second ? "c2" : "c1", campaign_name: second ? "TESTING Campaign (iOS)" : "SCALING Campaign (iOS)", video_3sec_views: 3000 + i * 200 }));
      singular.push(sng(`a${i}`, second ? 10 : 20));
    }
    expect(hookOf({ meta, singular }).state).not.toBe("clear");
  });
});

describe("patternAlerts", () => {
  const payload = (trials: (i: number) => number, n = 12) =>
    buildOverviewAds({ now: new Date("2026-12-20T12:00:00Z"), until: UNTIL, ...series(n, trials), singularSyncedAt: null });

  it("notifies only for a clear pattern, and again if it flips", () => {
    const up = patternAlerts(payload((i) => 5 + i * 2));
    const down = patternAlerts(payload((i) => 40 - i * 2));
    expect(up.map((a) => a.id)).toEqual(["ad-pattern:hook"]);
    expect(up[0].fingerprint).not.toBe(down[0].fingerprint);
    expect(up[0].title).toMatch(/tracks with/);
    expect(patternAlerts(payload((i) => [10, 14, 9, 13, 11, 12][i % 6]))).toEqual([]);
    expect(patternAlerts(null)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { addWatch, readDropoff, toWatch, watchOfDay, zeroWatch, type AdWatch, type VideoDayRow } from "@/lib/ad-watch";
import { buildWindow, type AdDayRow } from "@/lib/overview-ads";

const UNTIL = "2026-12-17";
const curve = (third: number) => [100, 80, 60, third, ...new Array<number>(18).fill(10)];
const day = (o: Partial<VideoDayRow> = {}): VideoDayRow => ({ ad_id: "a", date: "2026-12-10", plays: 1000, avg_watch_s: 4, finished: 100, curve: curve(50), ...o });
const sum = (...rows: VideoDayRow[]) => toWatch(rows.map(watchOfDay).reduce(addWatch, zeroWatch()));

describe("watch time", () => {
  it("weights days by plays instead of averaging them", () => {
    const w = sum(day({ plays: 900, avg_watch_s: 4, finished: 90, curve: curve(50) }), day({ plays: 100, avg_watch_s: 14, finished: 60, curve: curve(90) }))!;
    expect(w.plays).toBe(1000);
    expect(w.avg).toBeCloseTo(5); // a plain average would say 9
    expect(w.finished).toBeCloseTo(0.15);
    expect(w.curve![3]).toBeCloseTo(54); // a plain average would say 70%
    expect(w.curve![0]).toBeCloseTo(100);
  });

  it("uses only the per-second part of Meta's curve", () => {
    expect(sum(day())!.curve).toHaveLength(15);
  });

  it("doesn't let a day without a figure count as zero", () => {
    const w = sum(day(), day({ plays: 1000, avg_watch_s: null, curve: null }))!;
    expect(w.avg).toBeCloseTo(4);
    expect(w.curve![3]).toBeCloseTo(50);
  });

  it("is empty when nobody played it", () => {
    expect(sum(day({ plays: 0 }))).toBeNull();
    expect(toWatch(zeroWatch())).toBeNull();
  });
});

describe("where people leave", () => {
  const v = (curve: number[], finished: number, plays = 10000): AdWatch => ({ plays, avg: 5, finished, curve });
  const real = {
    short: v([100, 91, 73, 53, 31, 19, 13, 9, 7, 0, 0, 0, 0, 0, 0], 0.07),
    slowStart: v([100, 85, 57, 39, 34, 32, 30, 29, 28, 26, 25, 24, 19, 17, 15], 0.05),
    cliff: v([100, 86, 63, 55, 50, 47, 45, 44, 42, 31, 21, 19, 16, 14, 13], 0.09),
    holder: v([100, 93, 71, 56, 49, 43, 39, 31, 27, 24, 22, 21, 20, 19, 18], 0.1),
    steady: v([100, 90, 66, 50, 43, 39, 37, 35, 33, 32, 31, 30, 28, 27, 26], 0.1),
  };
  const read = (k: keyof typeof real) => readDropoff(real[k], Object.entries(real).flatMap(([n, w]) => (n === k ? [] : [w])))!;

  it("reads five real ads the way a person would", () => {
    expect(read("short")).toMatchObject({ lead: "No single bad moment.", end: 8, ends: true, drop: null });
    expect(read("short").rest).toMatch(/1 in 3 every second\. The video ends at about 9s\.$/);
    expect(read("slowStart")).toMatchObject({ lead: "The opening loses them.", rest: "Half are gone by 2.4s. Typical in this campaign is 3.5s." });
    expect(read("cliff")).toMatchObject({ lead: "Sharp drop from 8s to 10s.", drop: { from: 8, to: 10 } });
    expect(read("holder").lead).toBe("Holds after the opening.");
    expect(read("steady").rest).toBe("Half are gone by 3.0s, then people stay: 26 in 100 are still watching at 14s.");
  });

  it("compares only with videos that run at least as long", () => {
    expect(read("short").typicalVideos).toBe(4);
    expect(read("cliff").typicalVideos).toBe(3); // the 9s one is left out
    const t = read("cliff").typical!;
    expect(t.every((x, i) => i === 0 || x <= t[i - 1])).toBe(true);
    expect(readDropoff(real.cliff, [real.short, real.holder])!.typical).toBeNull();
  });

  it("doesn't call a long video nobody finishes a short one", () => {
    const r = readDropoff(v([100, 60, 40, 20, 12, 8, 5, 3, 2, 1, 1, 0, 0, 0, 0], 0.002), [])!;
    expect(r).toMatchObject({ end: 10, ends: false });
    expect(r.rest).not.toMatch(/video ends/);
  });

  it("won't judge a handful of plays", () => {
    expect(readDropoff(v(real.cliff.curve!, 0.04, 312), [])).toMatchObject({ lead: "Too few plays to judge.", half: null, drop: null, typical: null });
  });
});

describe("watch time on the card", () => {
  const ad = (ad_id: string, video_id: string | null): AdDayRow => ({
    date: "2026-12-10", ad_id, ad_name: ad_id, adset_name: "s", campaign_id: "c", campaign_name: "SCALING Campaign (iOS)",
    effective_status: "ACTIVE", spend: 100, impressions: 1000, clicks: 10, video_id, video_3sec_views: 400, video_thruplays: 50, thumbnail_url: null, image_url: null,
  });

  it("stays inside the window, skips images and weights the campaign by plays", () => {
    const video = [
      day({ ad_id: "big", plays: 3000, avg_watch_s: 4 }),
      day({ ad_id: "small", plays: 1000, avg_watch_s: 8 }),
      day({ ad_id: "big", date: "2026-12-18", plays: 9000, avg_watch_s: 20 }),
      day({ ad_id: "img", plays: 0, avg_watch_s: 0 }),
    ];
    const c = buildWindow([ad("big", "v1"), ad("small", "v2"), ad("img", null)], [], 14, UNTIL, video).campaigns[0];
    const by = Object.fromEntries(c.ads.map((a) => [a.id, a]));
    expect(by.big.watch).toBeCloseTo(4);
    expect(by.img).toMatchObject({ watch: null, dropoff: null });
    expect(c.total.watch).toBeCloseTo(5);
  });

  it("treats an ad with plays as a video even when Meta gives no video_id", () => {
    const video = [day({ ad_id: "noid", plays: 2000, avg_watch_s: 6 })];
    const c = buildWindow([ad("noid", null), ad("img", null)], [], 14, UNTIL, video).campaigns[0];
    const by = Object.fromEntries(c.ads.map((a) => [a.id, a]));
    expect(by.noid).toMatchObject({ video: true });
    expect(by.noid.watch).toBeCloseTo(6);
    expect(by.noid.hook).toBeCloseTo(0.4);
    expect(by.img).toMatchObject({ video: false, watch: null, hook: null });
  });

  it("shows no watch time, not zero, when none was read", () => {
    const c = buildWindow([ad("a", "v")], [], 14, UNTIL).campaigns[0];
    expect(c.ads[0]).toMatchObject({ watch: null, dropoff: null });
  });
});

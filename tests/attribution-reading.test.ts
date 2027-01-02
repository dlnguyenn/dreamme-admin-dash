import { describe, expect, it } from "vitest";
import { describeStarts, readSource, summarizeAttribution } from "@/lib/attribution-reading";
import type { AttributionSection } from "@/lib/overview";

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

/** [today, prior 7 days] per source. */
function section(mix: Record<string, [number, number]>): AttributionSection {
  const todayTotal = Object.values(mix).reduce((s, [t]) => s + t, 0);
  const prior7dTotal = Object.values(mix).reduce((s, [, p]) => s + p, 0);
  return {
    rows: Object.entries(mix).map(([source, [today, prior]]) => ({
      source,
      today,
      prior7dTotal: prior,
      avgPerDay: prior / 7,
      todaySharePct: pct(today, todayTotal),
      priorSharePct: pct(prior, prior7dTotal),
      trials: null,
      trialRatePct: null,
      direct: null,
      directRatePct: null,
    })),
    todayTotal,
    prior7dTotal,
    unansweredToday: 0,
    coveragePct: 100,
    trialsTotal: null,
    trialRatePct: null,
    trialEventsOnDay: null,
    trialEventsFromEarlierCohorts: null,
    trialEventsUnattributed: null,
    directTotal: null,
    directEventsOnDay: null,
    directEventsFromEarlierCohorts: null,
    directEventsUnattributed: null,
  };
}

const read = (s: AttributionSection, source: string) =>
  readSource(s.rows.find((r) => r.source === source)!, s);

/** The day that prompted this: 2026-12-12, 43 answers in. */
const DEC_12 = section({
  facebook: [14, 206],
  instagram: [10, 78],
  app_store: [5, 151],
  tiktok: [5, 106],
  friend_family: [5, 49],
  other: [2, 47],
  google: [2, 7],
});

describe("readSource", () => {
  it("scales the usual mix to the day's answers, so a partial day isn't a collapse", () => {
    // 60 on a full day, 12 by mid-morning, same share: nothing happened.
    const s = section({ tiktok: [12, 420], facebook: [28, 980] });
    expect(read(s, "tiktok")).toMatchObject({ usual: 12, gap: 0, standsOut: false });
  });

  it("reports whole people that add up to the row's own count", () => {
    for (const r of DEC_12.rows) {
      const x = readSource(r, DEC_12);
      expect(x.usual! + x.gap!).toBe(r.today);
    }
    expect(read(DEC_12, "instagram")).toMatchObject({ usual: 5, gap: 5 });
    expect(read(DEC_12, "app_store")).toMatchObject({ usual: 10, gap: -5 });
  });

  it("does not flag a gap of five people on 43 answers", () => {
    expect(DEC_12.rows.some((r) => readSource(r, DEC_12).standsOut)).toBe(false);
  });

  it("flags the same shares once enough people have answered", () => {
    const s = section({ instagram: [42, 78], facebook: [138, 566] });
    expect(read(s, "instagram").standsOut).toBe(true);
  });

  it("never flags a tiny source on a handful of people", () => {
    const s = section({ youtube: [4, 0], facebook: [96, 700] });
    expect(read(s, "youtube").standsOut).toBe(false);
  });

  it("has no usual level without a baseline", () => {
    const s = section({ tiktok: [40, 0] });
    expect(read(s, "tiktok")).toMatchObject({ usual: null, gap: null, standsOut: false });
  });
});

describe("summarizeAttribution", () => {
  const say = (s: AttributionSection, today = true) => summarizeAttribution(s, today, (x) => x);

  it("says nothing stands out when the moves are within chance", () => {
    expect(say(DEC_12)).toBe("No source is clearly above or below its usual level today.");
    expect(say(DEC_12, false)).toBe("No source was clearly above or below its usual level.");
  });

  it("says it is too early on a small sample", () => {
    const s = section({ tiktok: [1, 300], facebook: [0, 300] });
    expect(say(s)).toBe("Only 1 answer so far, too few to compare with a usual day.");
    expect(say(s, false)).toContain("that day");
  });

  it("says so when there is no earlier week", () => {
    expect(say(section({ tiktok: [40, 0] }))).toBe("There is no earlier week to compare with.");
  });

  it("names one source with its numbers", () => {
    const s = section({ a: [30, 100], b: [23, 200], c: [23, 200], d: [24, 200] });
    expect(say(s)).toBe("a is well above usual: 30 signups so far, when about 14 would be usual.");
  });

  it("names the two biggest moves, strongest first", () => {
    const s = section({ a: [50, 100], b: [10, 300], c: [40, 300] });
    expect(say(s, false)).toBe("a was well above usual, and b was well below usual.");
  });
});

describe("describeStarts", () => {
  /** Jan 1, 2027, the day new iPhone users stopped getting a trial. */
  const jan1 = { ...section({ facebook: [173, 900] }), unansweredToday: 3 };

  it("adds the two paths and names each", () => {
    expect(describeStarts({ ...jan1, trialsTotal: 11, directTotal: 23 }, true)).toEqual({
      lead: "34 of 176 signups (19.3%)",
      rest: "started a trial or bought directly so far: 11 trials and 23 direct buys. More trials usually follow within two days.",
    });
  });

  it("names a failed lookup instead of counting it as 0", () => {
    expect(describeStarts({ ...jan1, trialsTotal: 11 }, false).rest).toBe(
      "started a trial. Direct buys couldn't be loaded.",
    );
    expect(describeStarts({ ...jan1, directTotal: 1 }, false).rest).toBe(
      "bought directly. Trial numbers couldn't be loaded.",
    );
    expect(describeStarts(jan1, true).lead).toBe(null);
  });
});

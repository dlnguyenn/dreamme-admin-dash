import { describe, expect, it } from "vitest";
import { axisTicks, waited, windowRange } from "@/lib/creator-performance-view";

const NOW = Date.parse("2026-12-10T15:00:00Z");

describe("creator performance page helpers", () => {
  it("names the days a window covers, today included", () => {
    expect(windowRange(NOW, 14)).toBe("Nov 27 – Dec 10");
    expect(windowRange(NOW, 30)).toBe("Nov 11 – Dec 10");
  });

  it("rounds the chart's top to 1, 2 or 5 times a power of ten, never below the floor", () => {
    expect(axisTicks(0)).toEqual([0, 5, 10]);
    expect(axisTicks(49)).toEqual([0, 20, 40, 60]);
    expect(axisTicks(140)).toEqual([0, 50, 100, 150]);
    expect(axisTicks(128_000)).toEqual([0, 50_000, 100_000, 150_000]);
    for (const max of [3, 17, 999, 4321]) {
      const t = axisTicks(max);
      expect(t[0]).toBe(0);
      expect(t[t.length - 1]).toBeGreaterThanOrEqual(max);
    }
  });

  it("says how long an ad video has waited", () => {
    expect(waited(null, NOW)).toBe("");
    expect(waited(new Date(NOW - 20 * 60_000).toISOString(), NOW)).toBe("just now");
    expect(waited(new Date(NOW - 11 * 3_600_000).toISOString(), NOW)).toBe("11h ago");
    expect(waited(new Date(NOW - 50 * 3_600_000).toISOString(), NOW)).toBe("2d ago");
  });
});

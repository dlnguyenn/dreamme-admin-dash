import { describe, expect, it } from "vitest";
import { STEPS, duration, finding, isSlow, outcome, stepStats, timeline, worstStep, type VisitRow } from "@/lib/web-quiz/visits";

const NOW = Date.parse("2027-01-03T12:00:00Z");
const visit = (path: [string, number][], minutesAgo = 60): VisitRow => ({
  no: 1, started_at: "2027-01-03T10:00:00Z", seen_at: new Date(NOW - minutesAgo * 60_000).toISOString(),
  ad_id: null, device: "iPhone", app: "Facebook", plan: null, path,
});
const at = (s: ReturnType<typeof stepStats>, id: string) => s.find((x) => x.id === id)!;

describe("web quiz visits", () => {
  it("counts a screen once per visit and adds up repeat stays", () => {
    const s = stepStats([visit([["start", 1000], ["hardest", 2000], ["start", 3000]])], NOW);
    expect(at(s, "start")).toMatchObject({ reached: 1, left: 1, medianMs: 4000 });
    expect(at(s, "hardest")).toMatchObject({ reached: 1, left: 0, medianMs: 2000 });
  });
  it("does not count someone still there, or a buyer, as leaving", () => {
    const here = visit([["start", 1000], ["email", 0]], 1);
    const buyer = visit([["start", 1000], ["paid", 9000]]);
    const s = stepStats([here, buyer], NOW);
    expect(s.every((x) => x.left === 0)).toBe(true);
    expect(at(s, "email").medianMs).toBeNull();
    expect(worstStep(s)).toBeNull();
    expect([outcome(here, NOW), outcome(buyer, NOW)]).toEqual(["here", "paid"]);
  });
  it("names the screen most people leave from", () => {
    const s = stepStats([visit([["start", 1]]), visit([["start", 1], ["email", 1]]), visit([["start", 1], ["email", 1]])], NOW);
    expect(worstStep(s)?.id).toBe("email");
  });
  it("says the finding in one line", () => {
    const say = (vs: VisitRow[]) => finding(vs, stepStats(vs, NOW), NOW);
    expect(say([])).toBe("No visitors match these filters");
    expect(say([visit([["start", 1], ["paid", 1]])])).toBe("This visitor paid");
    expect(say([visit([["start", 1]]), visit([["start", 1], ["email", 1]])])).toContain("No one screen stands out");
    expect(say([visit([["start", 1]]), visit([["start", 1], ["email", 1]]), visit([["start", 1], ["email", 1]])])).toBe("The biggest drop is at Email (2 of the 2 who got there)");
  });
  it("calls a stay slow only against what most people take", () => {
    expect([isSlow(60_000, 10_000), isSlow(60_000, 30_000), isSlow(9_000, 1_000), isSlow(60_000, null)]).toEqual([true, false, false, false]);
  });
  it("marks going back", () => {
    expect(timeline(visit([["start", 1], ["hardest", 1], ["start", 1]])).map((x) => x.back)).toEqual([false, false, true]);
  });
  it("writes times plainly", () => {
    expect([9400, 59_600, 65_000, 720_000].map(duration)).toEqual(["9 sec", "1 min", "1 min 5 sec", "12 min"]);
  });
  it("has no screen that gives away an answer", () => {
    const ids = STEPS.map((s) => s.id as string);
    for (const hidden of ["journey", "feel", "tried", "pace", "medname", "dose", "frequency", "shotday", "shotweek", "predict"]) expect(ids).not.toContain(hidden);
  });
});

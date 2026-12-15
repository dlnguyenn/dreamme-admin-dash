import { describe, expect, it } from "vitest";
import type { UrgentAlert } from "@/lib/overview-alerts";
import {
  actionWord,
  countRows,
  mergeNeedsYou,
  overviewLayout,
  STRIP_COLUMNS,
  verdictLine,
} from "@/lib/overview-first-screen";

const alert = (id: string, level: UrgentAlert["level"] = "warning"): UrgentAlert => ({
  id,
  fingerprint: "f",
  level,
  title: id,
  detail: "",
});

describe("action words", () => {
  it("names the job from the kind of item, then the level", () => {
    expect(actionWord(alert("support:urgent"))).toBe("Reply");
    expect(actionWord(alert("reviews:urgent"))).toBe("Reply");
    expect(actionWord(alert("count:support"))).toBe("Reply");
    expect(actionWord(alert("count:creator-review"))).toBe("Review");
    expect(actionWord(alert("competitor-format:1:ugc"))).toBe("Review");
    expect(actionWord(alert("creator-views"))).toBe("Review");
    expect(actionWord(alert("experiment-abc", "critical"))).toBe("Decide");
    expect(actionWord(alert("count:experiments"))).toBe("Decide");
    // the check itself stopping is a fault, not a decision
    expect(actionWord(alert("experiments-check-stopped", "critical"))).toBe("Fix");
    expect(actionWord(alert("ops:rc-sync", "critical"))).toBe("Fix");
    expect(actionWord(alert("errors:new:1"))).toBe("Check");
  });
});

describe("count rows", () => {
  it("adds a row per count above zero, with the count as fingerprint", () => {
    const rows = countRows({ supportUnread: 3, creatorReview: 5, experimentsNeedYou: 2 }, []);
    expect(rows.map((r) => [r.id, r.fingerprint, r.title])).toEqual([
      ["count:support", "3:0", "3 unread support messages"],
      ["count:creator-review", "5", "5 creator videos to review"],
      ["count:experiments", "2", "2 tests need a decision"],
    ]);
    expect(rows.every((r) => r.link && "tab" in r.link)).toBe(true);
  });

  it("leads with threads waiting over 24 hours", () => {
    const [r] = countRows({ supportUnread: 4, supportAttention: 1 }, []);
    expect(r.title).toBe("1 support thread waiting over 24 hours");
    expect(r.detail).toBe("4 unread in the support inbox.");
  });

  it("drops the unread line when nothing is unread", () => {
    const [r] = countRows({ supportUnread: 0, supportAttention: 1 }, []);
    expect(r.title).toBe("1 support thread waiting over 24 hours");
    expect(r.detail).toBe("");
  });

  it("lists ad comments, and says when they weren't checked", () => {
    const row = (adComments: number, adCommentsStale: boolean) => countRows({ adComments, adCommentsStale }, [])[0];
    expect(row(3, false)).toMatchObject({ id: "count:ad-comments", fingerprint: "3", title: "3 ad comments need you" });
    expect(row(1, true)).toMatchObject({ fingerprint: "1:stale", title: "1 ad comment needs you", detail: expect.stringContaining("may be more") });
    expect(row(0, true)).toMatchObject({ id: "ad-comments-check", title: "Ad comments weren't checked" });
    expect(row(0, false)).toBeUndefined();
    expect([actionWord(row(3, false)), actionWord(row(0, true))]).toEqual(["Review", "Check"]);
  });

  it("lists nothing for zeros and unknowns", () => {
    expect(countRows({ supportUnread: 0, creatorReview: null }, null)).toEqual([]);
  });

  it("drops what an alert already covers, even a dismissed one", () => {
    const alerts = [alert("support:urgent"), alert("experiment-a", "critical")];
    const rows = countRows({ supportUnread: 2, experimentsNeedYou: 3 }, alerts);
    expect(rows.map((r) => r.id)).toEqual(["count:experiments"]);
    expect(rows[0].title).toBe("2 more tests need a decision");
    expect(countRows({ experimentsNeedYou: 1 }, alerts)).toEqual([]);
  });
});

describe("merged list", () => {
  it("puts critical alerts, then support waiting, then other alerts, then counts", () => {
    const list = mergeNeedsYou([alert("w1"), alert("c1", "critical"), alert("w2")], {
      supportUnread: 1,
      supportAttention: 1,
      creatorReview: 2,
    });
    expect(list.map((a) => a.id)).toEqual(["c1", "count:support", "w1", "w2", "count:creator-review"]);
  });

  it("unread support with nothing overdue goes with the other counts", () => {
    const list = mergeNeedsYou([alert("w1")], { supportUnread: 1, creatorReview: 1 });
    expect(list.map((a) => a.id)).toEqual(["w1", "count:support", "count:creator-review"]);
  });

  it("still lists counts when the alerts failed to load", () => {
    expect(mergeNeedsYou(null, { creatorReview: 2 }).map((a) => a.id)).toEqual(["count:creator-review"]);
  });
});

describe("verdict line", () => {
  it("calls trials steady within 15% of usual", () => {
    expect(verdictLine({ trialsYesterday: 40, usualPerDay: 41.3, mrrChange7d: null })).toEqual([
      "Trials are steady at about 41 a day.",
    ]);
    expect(verdictLine({ trialsYesterday: 42, usualPerDay: 41.6, mrrChange7d: null })[0]).toBe("Trials are steady at about 42 a day.");
    expect(verdictLine({ trialsYesterday: 20, usualPerDay: 30.4, mrrChange7d: null })[0]).toBe(
      "Trials are down: 20 yesterday against 30 a day usually.",
    );
  });

  it("says up or down with the figures outside that", () => {
    expect(verdictLine({ trialsYesterday: 20, usualPerDay: 30, mrrChange7d: null })[0]).toBe(
      "Trials are down: 20 yesterday against 30 a day usually.",
    );
    expect(verdictLine({ trialsYesterday: 40, usualPerDay: 30, mrrChange7d: null })[0]).toContain("up");
  });

  it("adds MRR's 7-day change", () => {
    expect(verdictLine({ trialsYesterday: null, usualPerDay: 30, mrrChange7d: -1234.4 })).toEqual([
      "MRR is down $1,234 in 7 days.",
    ]);
    expect(verdictLine({ trialsYesterday: null, usualPerDay: null, mrrChange7d: 0.2 })).toEqual(["MRR is flat over 7 days."]);
    expect(verdictLine({ trialsYesterday: 10, usualPerDay: 10, mrrChange7d: 50 })).toHaveLength(2);
  });

  it("is empty when nothing is known", () => {
    expect(verdictLine({ trialsYesterday: null, usualPerDay: null, mrrChange7d: null })).toEqual([]);
    expect(verdictLine({ trialsYesterday: 5, usualPerDay: 0, mrrChange7d: undefined })).toEqual([]);
  });
});

describe("layout", () => {
  it("follows the Overview's own width, defaulting before it is measured", () => {
    expect(overviewLayout(0, false)).toBe("wide");
    expect(overviewLayout(0, true)).toBe("narrow");
    expect(overviewLayout(1106, false)).toBe("wide");
    expect(overviewLayout(950, false)).toBe("wide");
    expect(overviewLayout(800, false)).toBe("mid");
    expect(overviewLayout(500, false)).toBe("narrow");
    expect([STRIP_COLUMNS.wide, STRIP_COLUMNS.mid, STRIP_COLUMNS.narrow]).toEqual([6, 3, 2]);
  });
});

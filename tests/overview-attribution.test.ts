import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildAttribution, buildAttributionSeries } from "@/lib/overview";

/**
 * Source attribution: today's self-reported mix vs the prior 7 complete days.
 *
 * The comparison is on SHARE, not counts, because today is always a partial
 * day — at 3pm Eastern every raw count sits well below a full-day average, so
 * comparing counts would flag every source as collapsing every afternoon.
 * These tests pin that, plus the day-boundary handling.
 */
const NOW = new Date("2026-08-07T18:00:00Z"); // 2pm ET → today = 08-07

/** Unique per row, so trial joins can target one specific signup. */
let seq = 0;
const nextId = () => `u${++seq}`;

/** Eastern noon on `day`, i.e. unambiguously inside that Eastern date. */
const at = (day: string, source: string | null, id = nextId()) => ({
  id,
  joined_at: `${day}T16:00:00Z`,
  referral_source: source,
});

const many = (day: string, source: string | null, n: number) =>
  Array.from({ length: n }, () => at(day, source));

/** A trial start for `id`, fired on `day` (the day is irrelevant to cohorting). */
const trial = (id: string, day = "2026-08-07") => ({
  app_user_id: id,
  event_at: `${day}T18:00:00Z`,
});

describe("buildAttribution", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("splits today from the prior 7 days and computes both shares", () => {
    const a = buildAttribution([
      ...many("2026-08-07", "tiktok", 25),
      ...many("2026-08-07", "facebook", 75),
      ...many("2026-08-06", "tiktok", 70),
      ...many("2026-08-06", "facebook", 30),
    ]);
    const tiktok = a.rows.find((r) => r.source === "tiktok")!;
    expect(tiktok.today).toBe(25);
    expect(tiktok.prior7dTotal).toBe(70);
    expect(tiktok.todaySharePct).toBe(25);
    expect(tiktok.priorSharePct).toBe(70);
    expect(a.todayTotal).toBe(100);
    expect(a.prior7dTotal).toBe(100);
  });

  it("averages the baseline over 7 days, not over days seen", () => {
    // 70 signups on a single prior day is still 10/day against the window.
    const a = buildAttribution(many("2026-08-06", "tiktok", 70));
    expect(a.rows[0].avgPerDay).toBe(10);
  });

  /**
   * The real 2026-08-07 case: youtube appeared with 1 signup today and none
   * in the prior week. A hardcoded source list would have dropped it.
   */
  it("includes a source that is brand new today", () => {
    const a = buildAttribution([
      ...many("2026-08-07", "youtube", 1),
      ...many("2026-08-06", "tiktok", 99),
      ...many("2026-08-07", "tiktok", 9),
    ]);
    const yt = a.rows.find((r) => r.source === "youtube");
    expect(yt).toBeDefined();
    expect(yt!.prior7dTotal).toBe(0);
    expect(yt!.priorSharePct).toBe(0);
    expect(yt!.todaySharePct).toBe(10);
  });

  it("keeps a source that has dried up today", () => {
    const a = buildAttribution([
      ...many("2026-08-06", "google", 14),
      ...many("2026-08-07", "tiktok", 5),
    ]);
    const g = a.rows.find((r) => r.source === "google")!;
    expect(g.today).toBe(0);
    expect(g.todaySharePct).toBe(0);
    expect(g.avgPerDay).toBe(2);
  });

  it("excludes days older than the 7-day window", () => {
    const a = buildAttribution([
      ...many("2026-07-30", "tiktok", 500), // 8 days back — outside
      ...many("2026-07-31", "tiktok", 7), // 7 days back — inside
    ]);
    expect(a.prior7dTotal).toBe(7);
  });

  it("counts skipped answers for coverage but keeps them out of shares", () => {
    const a = buildAttribution([
      ...many("2026-08-07", "tiktok", 8),
      ...many("2026-08-07", null, 2),
    ]);
    expect(a.unansweredToday).toBe(2);
    expect(a.todayTotal).toBe(8); // share denominator excludes them
    expect(a.rows[0].todaySharePct).toBe(100);
    expect(a.coveragePct).toBe(80); // 8 answered of 10 signups
  });

  it("normalizes casing and whitespace so one source isn't split in two", () => {
    const a = buildAttribution([
      at("2026-08-07", "TikTok"),
      at("2026-08-07", " tiktok "),
    ]);
    expect(a.rows).toHaveLength(1);
    expect(a.rows[0].today).toBe(2);
  });

  it("sorts by today's volume so the panel scans top-down", () => {
    const a = buildAttribution([
      ...many("2026-08-07", "instagram", 3),
      ...many("2026-08-07", "tiktok", 20),
      ...many("2026-08-07", "facebook", 9),
    ]);
    expect(a.rows.map((r) => r.source)).toEqual([
      "tiktok",
      "facebook",
      "instagram",
    ]);
  });

  /** Just after Eastern midnight there is no data yet; nothing may divide. */
  it("returns null shares rather than dividing by zero", () => {
    const a = buildAttribution(many("2026-08-06", "tiktok", 5));
    expect(a.todayTotal).toBe(0);
    expect(a.rows[0].todaySharePct).toBe(null);
    expect(a.coveragePct).toBe(null);
  });

  it("degrades to empty when the source is unavailable", () => {
    expect(buildAttribution(null)).toMatchObject({
      rows: [],
      todayTotal: 0,
      coveragePct: null,
    });
  });
});

/**
 * The 30-day stepper. The load-bearing rule: each day's baseline is the 7 days
 * immediately before THAT day, never a trailing week anchored to today — which
 * would fold a day into its own baseline and mute the move being looked for.
 */
describe("buildAttributionSeries", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("returns the requested number of days, oldest first, today last", () => {
    const s = buildAttributionSeries(many("2026-08-07", "tiktok", 1), NOW, 30);
    expect(s.days).toHaveLength(30);
    expect(s.days[29]).toBe("2026-08-07");
    expect(s.days[0]).toBe("2026-07-09");
  });

  it("anchors each day's baseline to the 7 days before IT", () => {
    const s = buildAttributionSeries(
      [
        ...many("2026-08-05", "tiktok", 10), // the day under test
        ...many("2026-08-04", "tiktok", 3), // inside its baseline
        ...many("2026-07-29", "tiktok", 4), // inside its baseline (7 back)
        ...many("2026-07-28", "tiktok", 99), // 8 back — must be excluded
        ...many("2026-08-06", "tiktok", 50), // AFTER it — must be excluded
      ],
      NOW,
      30,
    );
    const day = s.byDay["2026-08-05"];
    expect(day.todayTotal).toBe(10);
    expect(day.prior7dTotal).toBe(7); // 3 + 4, not 106
  });

  it("aligns shareHistory to days and leaves gaps as null", () => {
    const s = buildAttributionSeries(
      [...many("2026-08-07", "tiktok", 2), ...many("2026-08-05", "tiktok", 4)],
      NOW,
      30,
    );
    const hist = s.shareHistory["tiktok"];
    expect(hist).toHaveLength(s.days.length);
    expect(hist[s.days.indexOf("2026-08-07")]).toBe(100);
    expect(hist[s.days.indexOf("2026-08-05")]).toBe(100);
    // A day with no signups is a gap, not a zero — otherwise the sparkline
    // draws a cliff to the floor for a day we simply have no data for.
    expect(hist[s.days.indexOf("2026-08-06")]).toBe(null);
  });

  it("gives a source a full-length history even when it appears once", () => {
    const s = buildAttributionSeries(
      [
        ...many("2026-08-07", "youtube", 1),
        ...many("2026-08-07", "tiktok", 9),
        ...many("2026-08-06", "tiktok", 10),
      ],
      NOW,
      30,
    );
    expect(s.shareHistory["youtube"]).toHaveLength(s.days.length);
    // Present on 08-06 as a real zero (that day HAD signups, just not this one).
    expect(s.shareHistory["youtube"][s.days.indexOf("2026-08-06")]).toBe(0);
    expect(s.shareHistory["youtube"][s.days.indexOf("2026-08-07")]).toBe(10);
  });

  it("agrees with buildAttribution for today", () => {
    const rows = [
      ...many("2026-08-07", "tiktok", 25),
      ...many("2026-08-07", "facebook", 75),
      ...many("2026-08-06", "tiktok", 70),
      ...many("2026-08-06", "facebook", 30),
    ];
    const s = buildAttributionSeries(rows, NOW, 30);
    expect(s.byDay["2026-08-07"]).toEqual(buildAttribution(rows, NOW));
  });

  it("degrades to empty when the source is unavailable", () => {
    expect(buildAttributionSeries(null, NOW, 30)).toEqual({
      days: [],
      byDay: {},
      shareHistory: {},
    });
  });
});

/**
 * Trials joined onto the SIGNUP-day cohort — "of the 74 TikTok signups on
 * Aug 5, how many started a trial", not "how many trials fired on Aug 5".
 * The trial event's own date is deliberately irrelevant: ~10% start on a
 * later day and must still count for the day the user signed up.
 */
describe("trial join", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("counts trials per source and rates them against that source's signups", () => {
    const tk = [at("2026-08-07", "tiktok"), at("2026-08-07", "tiktok")];
    const fb = [at("2026-08-07", "facebook"), at("2026-08-07", "facebook")];
    const a = buildAttribution([...tk, ...fb], NOW, [trial(tk[0].id)]);
    const tiktok = a.rows.find((r) => r.source === "tiktok")!;
    const facebook = a.rows.find((r) => r.source === "facebook")!;
    expect(tiktok.trials).toBe(1);
    expect(tiktok.trialRatePct).toBe(50);
    expect(facebook.trials).toBe(0);
    expect(facebook.trialRatePct).toBe(0);
  });

  it("credits the signup day even when the trial fires days later", () => {
    const u = at("2026-08-04", "tiktok");
    const s = buildAttributionSeries([u], NOW, 30, [trial(u.id, "2026-08-07")]);
    expect(s.byDay["2026-08-04"].trialsTotal).toBe(1);
    // Not the day the event fired.
    expect(s.byDay["2026-08-07"].trialsTotal).toBe(0);
  });

  it("ignores a trial that resolves to no signup in the window", () => {
    // ~2% of trial events don't map to a consumer user (orphaned/web-checkout
    // accounts). They must not inflate any source's count.
    const u = at("2026-08-07", "tiktok");
    const a = buildAttribution([u], NOW, [trial(u.id), trial("ghost-user")]);
    expect(a.rows[0].trials).toBe(1);
    expect(a.trialsTotal).toBe(1);
  });

  it("counts a trial from a signup who skipped the source question", () => {
    // Excluded from per-source rows (no source), but part of the cohort — so
    // the headline rate must not silently drop them.
    const anon = at("2026-08-07", null);
    const a = buildAttribution(
      [anon, at("2026-08-07", "tiktok")],
      NOW,
      [trial(anon.id)],
    );
    expect(a.rows.find((r) => r.source === "tiktok")!.trials).toBe(0);
    expect(a.trialsTotal).toBe(1);
    expect(a.trialRatePct).toBe(50); // 1 trial / 2 signups
  });

  it("rates the day against every signup, answered or not", () => {
    const rows = [
      at("2026-08-07", "tiktok"),
      at("2026-08-07", "tiktok"),
      at("2026-08-07", null),
      at("2026-08-07", null),
    ];
    const a = buildAttribution(rows, NOW, [trial(rows[0].id)]);
    expect(a.trialRatePct).toBe(25);
  });

  it("reports no trials rather than dividing by zero on an empty day", () => {
    const a = buildAttribution([], NOW, [trial("someone")]);
    expect(a.trialsTotal).toBe(0);
    expect(a.trialRatePct).toBe(null);
  });

  /**
   * A failed trial lookup must be visibly unknown. Rendering it as 0 would be
   * indistinguishable from "nobody converted" — a confident wrong number is
   * worse than an obvious gap.
   */
  it("reports unknown, not zero, when the trial query is unavailable", () => {
    const a = buildAttribution([at("2026-08-07", "tiktok")], NOW, null);
    expect(a.rows[0].trials).toBe(null);
    expect(a.rows[0].trialRatePct).toBe(null);
    expect(a.trialsTotal).toBe(null);
    expect(a.trialRatePct).toBe(null);
    // Signups and shares are unaffected — the panel still works.
    expect(a.rows[0].today).toBe(1);
    expect(a.rows[0].todaySharePct).toBe(100);
  });

  it("reports a real zero as zero when the query succeeded", () => {
    const a = buildAttribution([at("2026-08-07", "tiktok")], NOW, []);
    expect(a.rows[0].trials).toBe(0);
    expect(a.trialsTotal).toBe(0);
    expect(a.trialRatePct).toBe(0);
  });

  /**
   * The reconciliation line: the 2026-08-07 report was tile 46 vs cohort 37,
   * and the gap (8 earlier-day signups + 1 accountless event) read as a bug.
   * Events-on-day must decompose exactly so the footer can show the split.
   */
  it("splits the day's trial events into cohort / earlier / unattributed", () => {
    const todayUser = at("2026-08-07", "tiktok");
    const earlierUser = at("2026-08-05", "facebook");
    const a = buildAttribution([todayUser, earlierUser], NOW, [
      trial(todayUser.id, "2026-08-07"), // today's signup, fired today
      trial(earlierUser.id, "2026-08-07"), // Aug 5 signup, fired today
      trial("ghost-user", "2026-08-07"), // no consumer account
    ]);
    expect(a.trialsTotal).toBe(1); // cohort number: only today's signup
    expect(a.trialEventsOnDay).toBe(3); // the tile's number
    expect(a.trialEventsFromEarlierCohorts).toBe(1);
    expect(a.trialEventsUnattributed).toBe(1);
    // events = same-day cohort + earlier + unattributed, exactly.
    expect(a.trialEventsOnDay).toBe(
      1 + a.trialEventsFromEarlierCohorts! + a.trialEventsUnattributed!,
    );
  });

  it("counts a user's trial once even when duplicate events arrive", () => {
    const u = at("2026-08-07", "tiktok");
    const a = buildAttribution([u], NOW, [
      trial(u.id, "2026-08-07"),
      trial(u.id, "2026-08-07"),
    ]);
    expect(a.trialEventsOnDay).toBe(1);
    expect(a.trialsTotal).toBe(1);
  });

  /**
   * The live bug (2026-08-07 evening): a trial fired today by someone who
   * signed up BEFORE the fetch window has no signup row, and without the
   * supplemental join-date lookup it was counted as "without an account" —
   * the panel showed 7 orphans where the truth was 1 orphan + 6 older
   * signups. The extraJoinDates map is that lookup's result.
   */
  it("classifies out-of-window signups as earlier cohorts, not orphans", () => {
    const inWindow = at("2026-08-07", "tiktok");
    const trials = [
      trial(inWindow.id, "2026-08-07"),
      trial("old-timer", "2026-08-07"), // signed up before the window
      trial("true-ghost", "2026-08-07"), // genuinely no account
    ];
    const withoutLookup = buildAttribution([inWindow], NOW, trials);
    expect(withoutLookup.trialEventsUnattributed).toBe(2); // old-timer misread

    const withLookup = buildAttribution(
      [inWindow],
      NOW,
      trials,
      new Map([["old-timer", "2026-07-15T12:00:00Z"]]),
    );
    expect(withLookup.trialEventsFromEarlierCohorts).toBe(1);
    expect(withLookup.trialEventsUnattributed).toBe(1);
    // The lookup must not create a cohort: old-timer's signup day is outside
    // the window and contributes to no bucket or baseline.
    expect(withLookup.trialsTotal).toBe(1);
    expect(withLookup.prior7dTotal).toBe(0);
  });

  it("nulls the event split when the trial query is unavailable", () => {
    const a = buildAttribution([at("2026-08-07", "tiktok")], NOW, null);
    expect(a.trialEventsOnDay).toBe(null);
    expect(a.trialEventsFromEarlierCohorts).toBe(null);
    expect(a.trialEventsUnattributed).toBe(null);
  });
});

describe("direct buys (first purchase with no free trial)", () => {
  const DAY = "2026-08-07";
  const rows = [at(DAY, "facebook", "d1"), at(DAY, "facebook", "d2"), at(DAY, null, "d3"), at("2026-08-06", "tiktok", "old")];

  it("credits the signup's source and keeps skipped answers in the total only", () => {
    const a = buildAttribution(rows, NOW, [trial("d2")], null, [trial("d1"), trial("d3")]);
    const fb = a.rows.find((r) => r.source === "facebook")!;
    expect(fb).toMatchObject({ trials: 1, direct: 1, directRatePct: 50 });
    expect(a).toMatchObject({ trialsTotal: 1, directTotal: 2 });
  });

  it("counts someone who trialled and then bought once, as a trial", () => {
    const a = buildAttribution(rows, NOW, [trial("d1")], null, [trial("d1")]);
    expect(a).toMatchObject({ trialsTotal: 1, directTotal: 0 });
  });

  it("splits the day's direct buys by whose they were", () => {
    const a = buildAttribution(rows, NOW, [], null, [trial("d1"), trial("old"), trial("ghost")]);
    expect(a).toMatchObject({
      directTotal: 1,
      directEventsOnDay: 3,
      directEventsFromEarlierCohorts: 1,
      directEventsUnattributed: 1,
      trialEventsOnDay: 0,
    });
  });

  it("stays null, not 0, when only the direct-buy lookup failed", () => {
    const a = buildAttribution(rows, NOW, [trial("d1")]);
    expect(a.directTotal).toBe(null);
    expect(a.rows[0].direct).toBe(null);
    expect(a.trialsTotal).toBe(1);
  });
});

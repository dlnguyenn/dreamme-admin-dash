import { describe, expect, it } from "vitest";
import {
  addDays,
  aboutDollars,
  buildChangeDays,
  buildChanges,
  CHANGE_DAYS,
  datesBefore,
  experimentEvents,
  pickPins,
  spendByDate,
  spendSteps,
  staggerRows,
  trailingAverage,
  trialsByDate,
  type ChangeEvent,
} from "@/lib/overview-changes";

const TODAY = "2030-03-10";

/** n days ending the day before `end`, with spend from fn(i). */
const spendDays = (n: number, fn: (i: number) => number | null, end = TODAY) =>
  datesBefore(end, n).map((date, i) => ({ date, spend: fn(i) }));

describe("day alignment", () => {
  it("steps calendar days across month ends", () => {
    expect(addDays("2030-03-01", -1)).toBe("2030-02-28");
    expect(addDays("2030-12-31", 1)).toBe("2031-01-01");
    expect(datesBefore("2030-03-02", 3)).toEqual(["2030-02-27", "2030-02-28", "2030-03-01"]);
  });

  it("gives 56 complete days then today, oldest first", () => {
    const days = buildChangeDays({ today: TODAY, trials: new Map(), spend: new Map() });
    expect(days).toHaveLength(CHANGE_DAYS + 1);
    expect(days[days.length - 1]).toMatchObject({ date: TODAY, partial: true });
    expect(days[days.length - 2].date).toBe(addDays(TODAY, -1));
    expect(days[0].date).toBe(addDays(TODAY, -CHANGE_DAYS));
    expect(days.filter((d) => d.partial)).toHaveLength(1);
  });

  it("keeps missing days as gaps, not zeros, and today's trials as the tile does", () => {
    const trials = trialsByDate([
      { date: addDays(TODAY, -1), trial_starts: 12 },
      { date: `${addDays(TODAY, -3)}T00:00:00`, trial_starts: "9" },
    ]);
    const spend = spendByDate([
      { date: addDays(TODAY, -1), spend: 40 },
      { date: addDays(TODAY, -1), spend: "60.5" },
      { date: addDays(TODAY, -2), spend: null },
    ]);
    const days = buildChangeDays({ today: TODAY, trials, spend });
    const at = (d: string) => days.find((x) => x.date === d)!;
    expect(at(addDays(TODAY, -1)).trials).toBe(12);
    expect(at(addDays(TODAY, -2)).trials).toBeNull();
    expect(at(addDays(TODAY, -3)).trials).toBe(9);
    expect(at(addDays(TODAY, -1)).spend).toBe(100.5);
    // a row with null spend still means the day synced
    expect(at(addDays(TODAY, -2)).spend).toBe(0);
    expect(at(addDays(TODAY, -4)).spend).toBeNull();
    // today: no row yet reads 0 (like the "today" tile); spend never synced
    expect(at(TODAY)).toMatchObject({ trials: 0, spend: null, avg7: null });
  });

  it("a failed read is null everywhere, today included", () => {
    const days = buildChangeDays({ today: TODAY, trials: null, spend: null });
    expect(days.every((d) => d.trials == null && d.spend == null)).toBe(true);
  });
});

describe("7-day average", () => {
  it("needs a full window and leaves gaps out", () => {
    expect(trailingAverage([1, 2, 3], 3)).toEqual([null, null, 2]);
    expect(trailingAverage([1, null, 3, 4, 5], 3)).toEqual([null, null, null, null, 4]);
  });

  it("uses the lead-in so the first charted day has an average, and today has none", () => {
    const trials = new Map(datesBefore(TODAY, CHANGE_DAYS + 6).map((d) => [d, 10] as [string, number]));
    trials.set(TODAY, 3);
    const days = buildChangeDays({ today: TODAY, trials, spend: null });
    expect(days[0].avg7).toBe(10);
    expect(days[days.length - 2].avg7).toBe(10);
    expect(days[days.length - 1].avg7).toBeNull();
  });
});

describe("spend steps", () => {
  it("finds a sustained fall once, at the day it starts, with rounded figures", () => {
    // 20 days at ~$800, then 15 days at ~$200; the newest day is ignored.
    const days = spendDays(35, (i) => (i < 20 ? 800 + (i % 3) * 10 : 200 + (i % 2) * 5));
    const steps = spendSteps(days);
    expect(steps).toHaveLength(1);
    expect(steps[0].date).toBe(days[20].date);
    expect(steps[0].text).toBe("Ad spend fell from about $810 a day to about $200");
    expect(steps[0].kind).toBe("spend-step");
  });

  it("ignores a one-day spike", () => {
    const days = spendDays(30, (i) => (i === 15 ? 5000 : 300));
    expect(spendSteps(days)).toEqual([]);
  });

  it("ignores small moves in dollars or in ratio", () => {
    expect(spendSteps(spendDays(30, (i) => (i < 15 ? 100 : 160)))).toEqual([]); // +60%, only $60
    expect(spendSteps(spendDays(30, (i) => (i < 15 ? 1000 : 1300)))).toEqual([]); // +30%
  });

  it("needs data on every day around the step", () => {
    const days = spendDays(35, (i) => (i === 18 ? null : i < 20 ? 800 : 200));
    expect(spendSteps(days)).toEqual([]);
  });

  it("does not fire at the trailing edge", () => {
    // the drop is only 4 synced days old: not enough after-days
    const days = spendDays(30, (i) => (i < 26 ? 800 : 200));
    expect(spendSteps(days)).toEqual([]);
  });

  it("keeps at most three, the largest, oldest first", () => {
    const level = (i: number) => (i < 12 ? 300 : i < 24 ? 900 : i < 36 ? 400 : i < 48 ? 1500 : 800);
    const days = spendDays(66, level);
    const steps = spendSteps(days);
    // +$600, -$500, +$1,100, -$700: the -$500 step is the one left out
    expect(steps.map((s) => s.date)).toEqual([days[12].date, days[36].date, days[48].date]);
    expect(steps[0].text).toBe("Ad spend rose from about $300 a day to about $900");
  });

  it("finds a fall, the recovery a week later and the second fall", () => {
    // Made-up levels: about $600 a day, low Nov 17 to 22, back up Nov 23 to 29, low again from Nov 30.
    const wobble = [0, 15, -10, 5, -15, 10, -5];
    const days = datesBefore("2030-12-12", 58).map((date, i) => {
      const low = (date >= "2030-11-17" && date <= "2030-11-22") || date >= "2030-11-30";
      return { date, spend: (low ? 250 : 600) + wobble[i % 7] };
    });
    const steps = spendSteps(days);
    expect(steps.map((s) => [s.date, s.text])).toEqual([
      ["2030-11-17", "Ad spend fell from about $600 a day to about $250"],
      // the dip wobbles: its median is $255
      ["2030-11-23", "Ad spend rose from about $260 a day to about $600"],
      ["2030-11-30", "Ad spend fell from about $600 a day to about $250"],
    ]);
    // A cap of two would hide one of three real steps.
    expect(spendSteps(days, { maxSteps: 2 })).toHaveLength(2);
  });

  it("rounds to a believable step", () => {
    expect(aboutDollars(47)).toBe("$45");
    expect(aboutDollars(613)).toBe("$610");
    expect(aboutDollars(1234)).toBe("$1,250");
  });
});

describe("events", () => {
  const from = addDays(TODAY, -CHANGE_DAYS);
  const row = (o: Partial<Parameters<typeof experimentEvents>[0][number]>) => ({
    id: "x",
    title: "Test A",
    kind: "experiment",
    status: "running",
    start_date: null,
    end_date: null,
    ...o,
  });

  it("dates starts, ships and ends inside the window only", () => {
    const ev = experimentEvents(
      [
        row({ id: "a", start_date: addDays(TODAY, -10) }),
        row({ id: "b", kind: "change", title: "New card", start_date: addDays(TODAY, -5) }),
        row({ id: "c", status: "stopped", start_date: addDays(TODAY, -90), end_date: addDays(TODAY, -2) }),
        row({ id: "d", status: "planned", start_date: addDays(TODAY, -3) }),
        row({ id: "e", status: "draft", start_date: addDays(TODAY, -3) }),
        row({ id: "f", start_date: addDays(TODAY, 3) }),
        row({ id: "g", status: "running", end_date: addDays(TODAY, -1), start_date: addDays(TODAY, -100) }),
        // a kept change has no ending
        row({ id: "h", kind: "change", status: "decided", start_date: addDays(TODAY, -100), end_date: addDays(TODAY, -4) }),
        row({ id: "i", kind: "change", title: "Old card", status: "stopped", start_date: addDays(TODAY, -100), end_date: addDays(TODAY, -1) }),
      ],
      from,
      TODAY,
    );
    expect(ev.map((e) => [e.id, e.text])).toEqual([
      ["exp:a:start", "Test A started"],
      ["exp:b:start", "New card shipped"],
      ["exp:c:end", "Test A ended"],
      ["exp:i:end", "Old card ended"],
    ]);
  });

  describe("pins", () => {
    const ev = (id: string, daysAgo: number, kind: ChangeEvent["kind"]): ChangeEvent => ({
      id,
      date: addDays(TODAY, -daysAgo),
      kind,
      text: `Event ${id}`,
    });

    it("puts one pin on a date, led by its most important event", () => {
      const { pins, dates, total } = pickPins(
        [ev("c1", 5, "change"), ev("x1", 5, "experiment"), ev("s1", 5, "spend-step"), ev("c2", 5, "change")],
        from,
      );
      expect(total).toBe(4);
      expect(dates).toHaveLength(1);
      expect(pins).toHaveLength(1);
      expect(pins[0].n).toBe(1);
      expect(pins[0].lead.id).toBe("s1");
      expect(pins[0].events.map((e) => e.id)).toEqual(["s1", "x1", "c1", "c2"]);
    });

    it("chooses spend steps, then tests newest first, then changes newest first, and numbers by date", () => {
      const events = [
        // a busy last week of shipped changes and tests
        ...[1, 2, 3, 4].map((d) => ev(`c${d}`, d, "change")),
        ev("x5", 5, "experiment"),
        ev("x6", 6, "experiment"),
        ev("x30", 30, "experiment"),
        ev("x40", 40, "experiment"),
        // spend steps weeks earlier must not be crowded out
        ev("s20", 20, "spend-step"),
        ev("s26", 26, "spend-step"),
        ev("c50", 50, "change"),
      ];
      const { pins, dates, total } = pickPins(events, from);
      expect(total).toBe(11);
      expect(dates).toHaveLength(11);
      // 2 spend steps + all 4 test dates = 6; no shipped-change date makes it
      expect(pins.map((p) => p.lead.id)).toEqual(["x40", "x30", "s26", "s20", "x6", "x5"]);
      expect(pins.map((p) => p.n)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(dates.filter((d) => d.n == null).map((d) => d.lead.id)).toEqual(["c50", "c4", "c3", "c2", "c1"]);
    });

    it("fills spare pins with the newest shipped changes", () => {
      const { pins } = pickPins(
        [ev("s10", 10, "spend-step"), ...[1, 2, 3, 4, 5, 6, 7].map((d) => ev(`c${d}`, d, "change"))],
        from,
      );
      expect(pins.map((p) => p.lead.id)).toEqual(["s10", "c5", "c4", "c3", "c2", "c1"]);
    });

    it("drops older events in the 4-week view before choosing", () => {
      const { pins, total } = pickPins([ev("s40", 40, "spend-step"), ev("x3", 3, "experiment")], addDays(TODAY, -28));
      expect(total).toBe(1);
      expect(pins.map((p) => p.lead.id)).toEqual(["x3"]);
    });

    it("staggers labels that would touch so none overlap", () => {
      expect(staggerRows([10, 50, 90], 20)).toEqual([0, 0, 0]);
      expect(staggerRows([10, 21, 32, 60], 20)).toEqual([0, 1, 0, 0]);
      // three within one gap need three rows
      expect(staggerRows([10, 15, 20], 20)).toEqual([0, 1, 2]);
      // any order in, rows for each input position out
      expect(staggerRows([32, 10, 21], 20)).toEqual([0, 0, 1]);
      const xs = [5, 12, 19, 26, 33, 70, 74];
      const rows = staggerRows(xs, 20);
      for (let a = 0; a < xs.length; a++)
        for (let b = a + 1; b < xs.length; b++)
          if (rows[a] === rows[b]) expect(Math.abs(xs[a] - xs[b])).toBeGreaterThanOrEqual(20);
    });
  });

  it("assembles a payload and survives failed reads", () => {
    const p = buildChanges({
      now: new Date("2030-03-10T15:00:00Z"),
      today: TODAY,
      trialRows: null,
      spendRows: [{ date: addDays(TODAY, -2), spend: 50 }],
      logRows: null,
      errors: ["trial starts: boom"],
    });
    expect(p.days).toHaveLength(CHANGE_DAYS + 1);
    expect(p.events).toEqual([]);
    expect(p.spendThrough).toBe(addDays(TODAY, -2));
    expect(p.errors).toEqual(["trial starts: boom"]);
  });
});

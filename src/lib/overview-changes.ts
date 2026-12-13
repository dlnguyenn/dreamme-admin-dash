/**
 * Overview > What changed: daily trial starts and ad spend on one day axis,
 * with numbered pins for dated events. Pure shaping only (tested in
 * tests/overview-changes.test.ts); the reads live in overview-changes-data.ts.
 *
 * Days are YYYY-MM-DD strings. Trials are Eastern days (rc_trial_starts_daily);
 * spend is Meta's day from the synced ad_insights_daily table.
 */

/** Complete days in the long view. */
export const CHANGE_DAYS = 56;
/** Days of lead-in fetched so the first charted day has a 7-day average. */
export const AVG_WINDOW = 7;

export interface ChangeDay {
  date: string;
  /** null = no row for that day (a gap, never 0). */
  trials: number | null;
  /** Meta spend summed over every ad; null = the sync has no rows that day. */
  spend: number | null;
  /** Trailing 7-day average of trials, complete days only. */
  avg7: number | null;
  /** Today: still filling in. */
  partial: boolean;
}

export type ChangeEventKind = "experiment" | "change" | "spend-step";

export interface ChangeEvent {
  id: string;
  date: string;
  kind: ChangeEventKind;
  text: string;
}

export interface ChangesPayload {
  generatedAt: string;
  /** Eastern date the series ends on (the partial day). */
  today: string;
  /** CHANGE_DAYS complete days, oldest first, then today. */
  days: ChangeDay[];
  /** Every event in the window, oldest first. */
  events: ChangeEvent[];
  /** Newest date with synced spend, for the small print. */
  spendThrough: string | null;
  /** Reads that failed ("spend: Supabase 500 ..."); the rest still renders. */
  errors: string[];
}

/** `iso` moved by `n` calendar days (UTC arithmetic on a plain date). */
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The `n` dates before `today`, oldest first (today itself left out). */
export function datesBefore(today: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => addDays(today, i - n));
}

/** Trial rows by date. A day with no row is null, as on the strip's tiles. */
export function trialsByDate(rows: { date: string; trial_starts: number | string | null }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    const n = Number(r.trial_starts);
    if (Number.isFinite(n)) m.set(r.date.slice(0, 10), n);
  }
  return m;
}

/** Spend rows (one per ad per day) summed per date. Dates with no rows are absent. */
export function spendByDate(rows: { date: string; spend: number | string | null }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    const d = r.date.slice(0, 10);
    m.set(d, (m.get(d) ?? 0) + (Number(r.spend) || 0));
  }
  return m;
}

/** Trailing mean over `window` values ending at each index; null unless all are present. */
export function trailingAverage(values: (number | null)[], window = AVG_WINDOW): (number | null)[] {
  return values.map((_, i) => {
    if (i + 1 < window) return null;
    const slice = values.slice(i + 1 - window, i + 1);
    if (slice.some((v) => v == null)) return null;
    return (slice as number[]).reduce((a, b) => a + b, 0) / window;
  });
}

/**
 * The charted series: `days` complete days plus today. The average is worked
 * out over the lead-in too, so the first charted day has one, and today
 * (partial) never enters it. Today's trials follow the strip's tile (0 when
 * no row yet); its spend is always null because the sync never has today.
 */
export function buildChangeDays(input: {
  today: string;
  trials: Map<string, number> | null;
  spend: Map<string, number> | null;
  days?: number;
}): ChangeDay[] {
  const days = input.days ?? CHANGE_DAYS;
  const all = datesBefore(input.today, days + AVG_WINDOW - 1);
  const trials = all.map((d) => (input.trials ? (input.trials.get(d) ?? null) : null));
  const avg = trailingAverage(trials);
  const complete: ChangeDay[] = all.map((date, i) => ({
    date,
    trials: trials[i],
    spend: input.spend?.get(date) ?? null,
    avg7: avg[i],
    partial: false,
  }));
  return [
    ...complete.slice(-days),
    {
      date: input.today,
      trials: input.trials ? (input.trials.get(input.today) ?? 0) : null,
      spend: null,
      avg7: null,
      partial: true,
    },
  ];
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** "about $610": rounded so it never reads more exact than it is. */
export function aboutDollars(n: number): string {
  const step = n < 100 ? 5 : n < 1000 ? 10 : 50;
  const r = Math.round(n / step) * step;
  return `$${r.toLocaleString("en-US")}`;
}

export interface SpendStepOptions {
  before?: number;
  after?: number;
  /** Relative change between the two medians, against the before median. */
  minRatio?: number;
  /** Dollars a day the medians must differ by. */
  minDollars?: number;
  maxSteps?: number;
  /** Candidates this many days or fewer from a picked step are the same step. */
  minGap?: number;
}

/**
 * Sustained steps in daily ad spend. A candidate day D needs every day in the
 * 7 before it and the 5 from it on to have spend, and the median of the after
 * days to differ from the median of the before days by at least 40% and $75
 * a day, with all but one day on each side at its own level. Medians, so
 * one odd day can't make a step; the day picked is the
 * one where the window means differ most. The newest synced day is
 * never used (it can be partial). A real step fires on several days in a row;
 * the strongest wins and candidates within `minGap` days of it are dropped
 * (the level checks keep a step's own candidates within a day of it). At most
 * three, oldest first, so a fall, a recovery and a second fall a week apart
 * all show.
 */
export function spendSteps(days: { date: string; spend: number | null }[], opts: SpendStepOptions = {}): ChangeEvent[] {
  const before = opts.before ?? 7;
  const after = opts.after ?? 5;
  const minRatio = opts.minRatio ?? 0.4;
  const minDollars = opts.minDollars ?? 75;
  const maxSteps = opts.maxSteps ?? 3;
  const minGap = opts.minGap ?? 3;

  let last = -1;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].spend != null) {
      last = i;
      break;
    }
  }
  const usableEnd = last - 1; // drop the newest synced day

  const candidates: { i: number; prev: number; next: number; size: number }[] = [];
  for (let i = before; i + after - 1 <= usableEnd; i++) {
    const prevDays = days.slice(i - before, i).map((d) => d.spend);
    const nextDays = days.slice(i, i + after).map((d) => d.spend);
    if (prevDays.some((v) => v == null) || nextDays.some((v) => v == null)) continue;
    const prev = median(prevDays as number[]);
    const next = median(nextDays as number[]);
    if (prev <= 0) continue;
    const diff = Math.abs(next - prev);
    if (diff / prev < minRatio || diff < minDollars) continue;
    // Most days on each side must sit at their own level, so a window that
    // straddles the change (and would date it early) doesn't count.
    const nearer = (v: number, own: number, other: number) => Math.abs(v - own) < Math.abs(v - other);
    if ((nextDays as number[]).filter((v) => nearer(v, next, prev)).length < after - 1) continue;
    if ((prevDays as number[]).filter((v) => nearer(v, prev, next)).length < before - 1) continue;
    // Ranked by the gap between the means of the same number of days on each
    // side: it peaks on the day the level actually changes, where the medians
    // stay flat for a few days around it. Equal sides, so a short dip before
    // a recovery doesn't push the recovery a day late.
    const size = Math.abs(mean(nextDays as number[]) - mean((prevDays as number[]).slice(-after)));
    candidates.push({ i, prev, next, size });
  }

  const picked: typeof candidates = [];
  for (const c of [...candidates].sort((a, b) => b.size - a.size || a.i - b.i)) {
    if (picked.length >= maxSteps) break;
    if (picked.some((p) => Math.abs(p.i - c.i) <= minGap)) continue;
    picked.push(c);
  }

  return picked
    .sort((a, b) => a.i - b.i)
    .map((c) => ({
      id: `spend-step:${days[c.i].date}`,
      date: days[c.i].date,
      kind: "spend-step" as const,
      text: `Ad spend ${c.next < c.prev ? "fell" : "rose"} from about ${aboutDollars(c.prev)} a day to about ${aboutDollars(c.next)}`,
    }));
}

export interface ExperimentLogRow {
  id: string;
  title: string;
  kind: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
}

/**
 * Dated experiment-log entries inside [from, today]: "<title> started" (or
 * "shipped" for a change) on the start date, "<title> ended" on the end date
 * once it is stopped (or, for an experiment, decided; a decided change was
 * kept). Planned and draft entries are skipped.
 */
export function experimentEvents(rows: ExperimentLogRow[], from: string, today: string): ChangeEvent[] {
  const out: ChangeEvent[] = [];
  const inRange = (d: string | null): d is string => !!d && d.slice(0, 10) >= from && d.slice(0, 10) <= today;
  for (const r of rows) {
    if (r.status === "planned" || r.status === "draft") continue;
    const kind: ChangeEventKind = r.kind === "change" ? "change" : "experiment";
    const title = r.title.trim();
    if (!title) continue;
    if (inRange(r.start_date)) {
      out.push({
        id: `exp:${r.id}:start`,
        date: r.start_date.slice(0, 10),
        kind,
        text: `${title} ${kind === "change" ? "shipped" : "started"}`,
      });
    }
    // A change marked "decided" was kept, so its end date isn't an ending.
    const ended = r.status === "stopped" || (r.status === "decided" && kind === "experiment");
    if (ended && inRange(r.end_date)) {
      out.push({ id: `exp:${r.id}:end`, date: r.end_date.slice(0, 10), kind, text: `${title} ended` });
    }
  }
  return sortEvents(out);
}

/** Oldest first; ties keep a stable order by id. */
export function sortEvents(events: ChangeEvent[]): ChangeEvent[] {
  return [...events].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Pins shown by default. */
export const MAX_PINS = 6;

/** One date on the chart: its most important event leads. */
export interface PinDate {
  date: string;
  /** Pin number (1 = oldest pinned date), or null when the date isn't pinned. */
  n: number | null;
  lead: ChangeEvent;
  /** Every event that day, most important first. */
  events: ChangeEvent[];
}

/** Spend steps matter most, then tests starting or ending, then shipped changes. */
function eventRank(e: ChangeEvent): number {
  return e.kind === "spend-step" ? 0 : e.kind === "experiment" ? 1 : 2;
}

/**
 * Pins for the chart: one per date, never more than `max` dates. Dates are
 * chosen in this order: every date with a spend step; then dates where a test
 * started or ended, newest first; then dates with only shipped changes,
 * newest first. The chosen dates are numbered oldest = 1, so the list reads
 * left to right like the chart. `dates` is every date on or after `from`,
 * oldest first, with its number when it is pinned.
 */
export function pickPins(
  events: ChangeEvent[],
  from: string,
  max = MAX_PINS,
): { pins: PinDate[]; dates: PinDate[]; total: number } {
  const inRange = sortEvents(events.filter((e) => e.date >= from));
  const byDate = new Map<string, ChangeEvent[]>();
  for (const e of inRange) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  const dates: PinDate[] = [...byDate.entries()].map(([date, evs]) => {
    const sorted = [...evs].sort((a, b) => eventRank(a) - eventRank(b));
    return { date, n: null, lead: sorted[0], events: sorted };
  });

  const tier = (d: PinDate) => eventRank(d.lead);
  const chosen = new Set(
    [...dates]
      .sort((a, b) => tier(a) - tier(b) || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .slice(0, Math.max(0, max))
      .map((d) => d.date),
  );
  let n = 0;
  for (const d of dates) if (chosen.has(d.date)) d.n = ++n;
  return { pins: dates.filter((d) => d.n != null), dates, total: inRange.length };
}

/**
 * Rows for pin labels at x positions (any order): each goes on the first row
 * where it sits at least `gap` px from every other label on that row, so two
 * labels never overlap. Row 0 is the one nearest the plot.
 */
export function staggerRows(xs: number[], gap: number): number[] {
  const order = xs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
  const lastX: number[] = [];
  const rows = new Array<number>(xs.length).fill(0);
  for (const { x, i } of order) {
    let r = 0;
    while (r < lastX.length && x - lastX[r] < gap) r++;
    lastX[r] = x;
    rows[i] = r;
  }
  return rows;
}

/** Assemble the payload from what the reads returned (null = that read failed). */
export function buildChanges(input: {
  now: Date;
  today: string;
  trialRows: { date: string; trial_starts: number | string | null }[] | null;
  spendRows: { date: string; spend: number | string | null }[] | null;
  logRows: ExperimentLogRow[] | null;
  errors: string[];
}): ChangesPayload {
  const spend = input.spendRows ? spendByDate(input.spendRows) : null;
  const days = buildChangeDays({
    today: input.today,
    trials: input.trialRows ? trialsByDate(input.trialRows) : null,
    spend,
  });
  const from = days[0].date;
  const spendDates = spend ? [...spend.keys()].filter((d) => d < input.today).sort() : [];
  const events = sortEvents([
    ...(input.logRows ? experimentEvents(input.logRows, from, input.today) : []),
    ...(spend ? spendSteps(days.filter((d) => !d.partial)) : []),
  ]);
  return {
    generatedAt: input.now.toISOString(),
    today: input.today,
    days,
    events,
    spendThrough: spendDates[spendDates.length - 1] ?? null,
    errors: input.errors,
  };
}

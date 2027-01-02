/**
 * Turns one day of "where they heard about us" into plain words.
 *
 * Kept free of server imports so the client panel and the tests share it.
 *
 * "Usual" is always the prior 7 days' MIX applied to this day's answers, never
 * a raw daily average. Today is a partial day, so a raw average would show
 * every source collapsing every afternoon (see overview-attribution.test.ts).
 */
import type { AttributionRow, AttributionSection } from "./overview";

/** Below this many answers there is no mix to speak of yet. */
export const MIN_ANSWERS = 30;
/**
 * How far outside chance a source must be. A day has about 7 sources, so the
 * common "2" would flag a normal day roughly one time in four.
 */
export const MIN_Z = 2.5;
/** And the gap must be real people, not a rounding artefact of a tiny source. */
export const MIN_GAP_PEOPLE = 5;

export interface SourceReading {
  source: string;
  /** signups this source would bring on a usual mix; null with no baseline */
  usual: number | null;
  /** today minus `usual`, both whole people, so the row always adds up */
  gap: number | null;
  /** too big to be chance on this many answers */
  standsOut: boolean;
  /** strength of the move, for ordering the summary */
  z: number;
}

export function readSource(row: AttributionRow, section: AttributionSection): SourceReading {
  const n = section.todayTotal;
  const m = section.prior7dTotal;
  if (n === 0 || m === 0) {
    return { source: row.source, usual: null, gap: null, standsOut: false, z: 0 };
  }
  const expected = (row.prior7dTotal / m) * n;
  const usual = Math.round(expected);
  const pooled = (row.today + row.prior7dTotal) / (n + m);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n + 1 / m));
  const z = se > 0 ? (row.today / n - row.prior7dTotal / m) / se : 0;
  return {
    source: row.source,
    usual,
    gap: row.today - usual,
    standsOut:
      n >= MIN_ANSWERS &&
      Math.abs(z) >= MIN_Z &&
      Math.abs(row.today - expected) >= MIN_GAP_PEOPLE,
    z,
  };
}

/** The one sentence above the table. */
export function summarizeAttribution(
  section: AttributionSection,
  isToday: boolean,
  label: (source: string) => string,
): string {
  const n = section.todayTotal;
  const answers = `${n} ${n === 1 ? "answer" : "answers"}`;
  if (section.prior7dTotal === 0) return "There is no earlier week to compare with.";
  if (n < MIN_ANSWERS) {
    return isToday
      ? `Only ${answers} so far, too few to compare with a usual day.`
      : `Only ${answers} that day, too few to compare with a usual day.`;
  }

  const moved = section.rows
    .map((row) => ({ row, reading: readSource(row, section) }))
    .filter((r) => r.reading.standsOut)
    .sort((a, b) => Math.abs(b.reading.z) - Math.abs(a.reading.z));

  const verb = isToday ? "is" : "was";
  if (moved.length === 0) {
    return isToday
      ? "No source is clearly above or below its usual level today."
      : "No source was clearly above or below its usual level.";
  }
  const direction = (r: (typeof moved)[number]) =>
    (r.reading.gap ?? 0) > 0 ? "well above usual" : "well below usual";
  const [first, second] = moved;
  if (!second) {
    const brought = isToday ? "so far" : "that day";
    const people = first.row.today === 1 ? "signup" : "signups";
    return `${label(first.row.source)} ${verb} ${direction(first)}: ${first.row.today} ${people} ${brought}, when about ${first.reading.usual} would be usual.`;
  }
  return direction(first) === direction(second)
    ? `${label(first.row.source)} and ${label(second.row.source)} ${isToday ? "are" : "were"} ${direction(first)}.`
    : `${label(first.row.source)} ${verb} ${direction(first)}, and ${label(second.row.source)} ${verb} ${direction(second)}.`;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The line under the table: how many of the day's signups took either path.
 * `lead` is the bold part. A path whose lookup failed is named, never read as 0.
 */
export function describeStarts(
  section: AttributionSection,
  stillMaturing: boolean,
): { lead: string | null; rest: string } {
  const { trialsTotal: trials, directTotal: direct } = section;
  if (trials == null && direct == null) {
    return { lead: null, rest: "Trial and purchase numbers couldn't be loaded." };
  }
  const signups = section.todayTotal + section.unansweredToday;
  const n = (trials ?? 0) + (direct ?? 0);
  const rate = signups > 0 ? ` (${((n / signups) * 100).toFixed(1)}%)` : "";
  const lead = `${n} of ${count(signups, "signup", "signups")}${rate}`;
  const did =
    direct == null
      ? "started a trial"
      : trials == null
        ? "bought directly"
        : "started a trial or bought directly";
  const split =
    trials != null && direct != null
      ? `: ${count(trials, "trial", "trials")} and ${count(direct, "direct buy", "direct buys")}`
      : "";
  const tail = [
    stillMaturing && trials != null ? " More trials usually follow within two days." : "",
    trials == null ? " Trial numbers couldn't be loaded." : "",
    direct == null ? " Direct buys couldn't be loaded." : "",
  ].join("");
  return { lead, rest: `${did}${stillMaturing ? " so far" : ""}${split}.${tail}` };
}

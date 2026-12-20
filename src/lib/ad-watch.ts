/**
 * Watch time and drop-off for Meta video ads. Pure, tested in
 * tests/ad-watch.test.ts.
 *
 * Meta's daily figures are an average and percentages of that day's plays, so
 * days and ads are always combined weighted by plays, never summed or plainly
 * averaged. Everything here is a share of PLAYS; the card's hook rate is a
 * share of impressions, so the two never match exactly.
 */

/** Seconds 0 to 14. Meta's later curve entries cover wider steps, so they are not used. */
export const CURVE_SECONDS = 15;

export interface VideoDayRow {
  ad_id: string;
  date: string;
  plays: number | null;
  avg_watch_s: number | string | null;
  finished: number | null;
  curve: number[] | null;
}

export interface WatchSums {
  plays: number;
  /** Plays on days Meta gave an average, and their watched seconds. */
  avgPlays: number;
  seconds: number;
  finished: number;
  /** Plays on days Meta gave a curve, and plays x % still watching at each second. */
  curvePlays: number;
  curve: number[];
}

export interface AdWatch {
  plays: number;
  /** Average seconds watched per play. */
  avg: number | null;
  /** Share of plays that reached the end, 0..1. */
  finished: number;
  /** % of plays still watching at second 0, 1, ... 14. */
  curve: number[] | null;
}

export const zeroWatch = (): WatchSums => ({ plays: 0, avgPlays: 0, seconds: 0, finished: 0, curvePlays: 0, curve: new Array<number>(CURVE_SECONDS).fill(0) });

export function addWatch(a: WatchSums, b: WatchSums): WatchSums {
  a.plays += b.plays;
  a.avgPlays += b.avgPlays;
  a.seconds += b.seconds;
  a.finished += b.finished;
  a.curvePlays += b.curvePlays;
  for (let i = 0; i < CURVE_SECONDS; i++) a.curve[i] += b.curve[i];
  return a;
}

export function watchOfDay(r: VideoDayRow): WatchSums {
  const s = zeroWatch();
  const plays = Number(r.plays ?? 0) || 0;
  if (plays <= 0) return s;
  s.plays = plays;
  s.finished = Number(r.finished ?? 0) || 0;
  if (r.avg_watch_s != null && Number.isFinite(Number(r.avg_watch_s))) {
    s.avgPlays = plays;
    s.seconds = plays * Number(r.avg_watch_s);
  }
  if (r.curve?.length) {
    s.curvePlays = plays;
    for (let i = 0; i < CURVE_SECONDS; i++) s.curve[i] = plays * (Number(r.curve[i] ?? 0) || 0);
  }
  return s;
}

export function toWatch(s: WatchSums): AdWatch | null {
  if (s.plays <= 0) return null;
  return {
    plays: s.plays,
    avg: s.avgPlays > 0 ? s.seconds / s.avgPlays : null,
    finished: s.finished / s.plays,
    curve: s.curvePlays > 0 ? s.curve.map((v) => v / s.curvePlays) : null,
  };
}

// ---------------------------------------------------------------------------
// Where people leave: one sentence per video

/** Under this many plays the line still jumps around. */
export const WATCH_MIN_PLAYS = 1000;
/** A sharp drop loses this share of those still watching, in a second ... */
const DROP_REL = 0.2;
/** ... and this many times the video's usual loss ... */
const DROP_VS_USUAL = 2;
/** ... and this many of every 100 who started. */
const DROP_MIN_POINTS = 12;
/** Losing this share every second means there is no one moment to blame. */
const STEADY_REL = 0.15;
/** Half gone this many seconds before the campaign's usual is a weak opening. */
const HALF_GAP = 0.8;
export const TYPICAL_MIN_VIDEOS = 3;

export interface DropoffRead {
  lead: string;
  rest: string;
  /** Last second to draw. */
  end: number;
  /** The video itself ends there, so the fall to zero is not people leaving. */
  ends: boolean;
  /** Seconds until half have left. null if they never do, or too few plays. */
  half: number | null;
  drop: { from: number; to: number } | null;
  /** Middle value per second of the campaign's other videos at least this long. */
  typical: number[] | null;
  typicalVideos: number;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function endOf(w: AdWatch): { end: number; ends: boolean } {
  const c = w.curve ?? [];
  let end = CURVE_SECONDS - 1;
  while (end > 0 && !(c[end] >= 0.5)) end--;
  // Meta rounds to whole percents, so a long video few people finish also
  // reaches 0. It only ended here if at least 1% got to the end.
  return { end, ends: end < CURVE_SECONDS - 1 && w.finished >= 0.01 };
}

function halfOf(w: AdWatch): number | null {
  const c = w.curve ?? [];
  const { end } = endOf(w);
  for (let i = 1; i <= end; i++) if (c[i] <= 50) return i - 1 + (c[i - 1] - 50) / (c[i - 1] - c[i]);
  return null;
}

/** The biggest stand-out fall after second 3, and the video's usual loss per second. */
function dropOf(c: number[], end: number): { drop: { from: number; to: number } | null; usual: number | null } {
  const loss = (i: number) => (c[i - 1] > 0 ? (c[i - 1] - c[i]) / c[i - 1] : 0);
  const all: number[] = [];
  for (let i = 4; i <= end; i++) all.push(loss(i));
  const usual = all.length < 3 ? null : median(all);
  if (usual == null) return { drop: null, usual: null };
  const sharp = (i: number) => loss(i) >= DROP_REL && loss(i) >= DROP_VS_USUAL * usual;
  let drop: { from: number; to: number } | null = null;
  for (let i = 4; i <= end; i++) {
    if (!sharp(i)) continue;
    const from = i - 1;
    while (i + 1 <= end && sharp(i + 1)) i++;
    const lost = c[from] - c[i];
    if (lost >= DROP_MIN_POINTS && (!drop || lost > c[drop.from] - c[drop.to])) drop = { from, to: i };
  }
  return { drop, usual };
}

const sec = (n: number) => `${n.toFixed(1)}s`;

/** `others`: the other videos in the same campaign, one entry per video. */
export function readDropoff(w: AdWatch, others: AdWatch[]): DropoffRead | null {
  const c = w.curve;
  if (!c) return null;
  const { end, ends } = endOf(w);
  const base = { end, ends, half: null, drop: null, typical: null, typicalVideos: 0 };
  if (w.plays < WATCH_MIN_PLAYS) {
    return { ...base, lead: "Too few plays to judge.", rest: `${w.plays.toLocaleString("en-US")} so far. The line settles at about ${WATCH_MIN_PLAYS.toLocaleString("en-US")}.` };
  }
  const peers = others.filter((o) => o.curve && o.plays >= WATCH_MIN_PLAYS);
  const halves = peers.map(halfOf).filter((h): h is number => h != null);
  const usualHalf = halves.length >= TYPICAL_MIN_VIDEOS ? median(halves) : null;
  // One fixed set for the whole line, or it would rise when a short video ends.
  const asLong = peers.filter((o) => endOf(o).end >= end);
  const typical = asLong.length >= TYPICAL_MIN_VIDEOS ? c.slice(0, end + 1).map((_, i) => median(asLong.map((o) => o.curve![i]))!) : null;

  const half = halfOf(w);
  const { drop, usual } = dropOf(c, end);
  const tail = ends ? ` The video ends at about ${end + 1}s.` : "";
  const at = (i: number) => Math.round(c[i]);
  let lead: string;
  let rest: string;
  if (half != null && (usualHalf != null ? half < usualHalf - HALF_GAP : half <= 2)) {
    lead = "The opening loses them.";
    rest = `Half are gone by ${sec(half)}.${usualHalf != null ? ` Typical in this campaign is ${sec(usualHalf)}.` : ""}${drop ? ` Then a sharp drop from ${drop.from}s to ${drop.to}s.` : ""}`;
  } else if (drop) {
    lead = `Sharp drop from ${drop.from}s to ${drop.to}s.`;
    rest = `Of every 100 who started, ${at(drop.from)} were still watching at ${drop.from}s and ${at(drop.to)} at ${drop.to}s.`;
  } else if (usual != null && usual >= STEADY_REL) {
    lead = "No single bad moment.";
    rest = `People leave all the way through, about 1 in ${Math.round(1 / usual)} every second.`;
  } else if (half == null) {
    lead = "Holds well.";
    rest = `More than half are still watching at ${end}s.`;
  } else {
    lead = "Holds after the opening.";
    rest = `Half are gone by ${sec(half)}, then people stay: ${at(end)} in 100 are still watching at ${end}s.`;
  }
  return { lead, rest: rest + tail, end, ends, half, drop, typical, typicalVideos: typical ? asLong.length : 0 };
}

/**
 * Overview > Ad performance: every iOS Meta ad with its creative stats (hook,
 * hold, CTR) beside what Singular says it produced (installs, trials, cost per
 * trial), plus the patterns: does a stat track with trials yet?
 *
 * Pure rules, tested in tests/overview-ads.test.ts. Reads are in
 * overview-ads-data.ts.
 *
 * What to keep true when editing:
 *  - iOS only. Singular barely covers Android, so an Android cost per trial
 *    from Singular would be wrong, not just rough.
 *  - Both sources use the same days, and the newest days are left out
 *    (SINGULAR_MATURE_DAYS): Singular trials keep arriving after the install.
 *  - Cost per trial is Meta spend ÷ Singular trials (Dan, 2026-11-24). It ranks
 *    ads; it is not comparable with the Meta-reported kill and graduate bars.
 *  - Payers and their revenue use OLDER days than the rest of the row: the same
 *    number of days, ending PAYER_LAG_DAYS ago. People pay about a week after
 *    they install, so on the row's own days every ad would look far too dear.
 *  - Campaigns are never ranked against each other: they optimize for
 *    different things.
 */

import type { UrgentAlert } from "@/lib/overview-alerts";
import { addWatch, readDropoff, toWatch, watchOfDay, zeroWatch, type AdWatch, type DropoffRead, type VideoDayRow, type WatchSums } from "@/lib/ad-watch";

export const AD_WINDOWS = [14, 30, 56] as const;
export type AdWindow = (typeof AD_WINDOWS)[number];
/** Patterns always read the longest window: there are few enough videos as it is. */
export const PATTERN_WINDOW: AdWindow = 56;

/** Under this many Singular trials an ad's cost per trial is mostly luck. */
export const MIN_TRIALS = 10;
/** Under this spend a row is hidden behind "Show all". */
export const MIN_ROW_SPEND = 25;

/** Singular counts payers and revenue over an install's first 14 days. */
export const PAYER_LAG_DAYS = 14;
/** Days `until` already sits back: SINGULAR_MATURE_DAYS, copied because overview-paid.ts is server code (a test keeps them equal). */
export const UNTIL_LAG_DAYS = 3;
/** RevenueCat payments reach Singular in full for installs from this day (migration 0116). */
export const PAYER_FLOOR = "2026-10-30";
/** Before this day `subscribes` also fired on trial starts, so it can't be read as a direct purchase. */
export const DIRECT_BUY_FROM = "2026-11-23";
/** Under this many payers, cost and revenue per payer are mostly luck (vault rule: about 20 per ad). */
export const MIN_PAYERS = 20;

export interface AdDayRow {
  date: string;
  ad_id: string;
  ad_name: string | null;
  adset_name: string | null;
  campaign_id: string | null;
  campaign_name: string | null;
  effective_status: string | null;
  spend: number | string | null;
  impressions: number | null;
  clicks: number | null;
  video_id: string | null;
  video_3sec_views: number | null;
  video_thruplays: number | null;
  thumbnail_url: string | null;
  image_url: string | null;
}

export interface SingularAdRow {
  date: string;
  ad_id: string | null;
  campaign_id?: string | null;
  installs: number | null;
  trial_starts: number | null;
  /** Trials that turned into a payment within 14 days of the install. */
  paid_conversions?: number | null;
  /** Purchases with no trial first, from DIRECT_BUY_FROM on. */
  subscribes?: number | null;
  /** Revenue in the 14 days after the install: refunds taken off, store fee not. */
  revenue?: number | string | null;
}

/** What an ad's installs paid, over the payer days (AdWindowData.payerDays). */
export interface PayStats {
  spend: number;
  payers: number;
  revenue: number;
  costPerPayer: number | null;
  revenuePerPayer: number | null;
  /** Fewer than MIN_PAYERS payers: too few to judge. */
  thin: boolean;
}

export interface AdStats {
  spend: number;
  /** 3-second views ÷ impressions. null for images. */
  hook: number | null;
  /** ThruPlays ÷ 3-second views. null for images. */
  hold: number | null;
  /** All clicks ÷ impressions, as on the Growth AI leaderboard. */
  ctr: number | null;
  installs: number;
  trials: number;
  /** Singular installs ÷ clicks. */
  clickToInstall: number | null;
  /** Singular trials ÷ Singular installs. */
  installToTrial: number | null;
  costPerTrial: number | null;
  /** Average seconds watched per play. null for images. */
  watch: number | null;
  /** Fewer than MIN_TRIALS trials: too few to judge. */
  thin: boolean;
}

export interface AdRow extends AdStats {
  id: string;
  name: string;
  adset: string | null;
  live: boolean;
  video: boolean;
  thumb: string | null;
  /** Drop-off for this ad. null for images and until Meta has plays. */
  dropoff: (AdWatch & { read: DropoffRead | null }) | null;
  /** null when the ad spent nothing in the payer days: too new to know. */
  pay: PayStats | null;
}

export interface AdCampaign {
  id: string;
  name: string;
  /** Optimizes for installs, so its trial numbers are not a fair comparison. */
  installGoal: boolean;
  /** The ads below added up, so an ad compares like for like. */
  total: AdStats;
  /** Trials Singular credits to the campaign but not to one of these ads. */
  untiedTrials: number;
  /** Cost per trial with those included, as on the Paid card. null when there are none. */
  costWithUntied: number | null;
  /** Every ad the campaign ran in the payer days, also ones since switched off. */
  pay: PayStats | null;
  ads: AdRow[];
}

export interface AdWindowData {
  days: AdWindow;
  since: string;
  until: string;
  /** Install days behind payers and revenue. null when they predate PAYER_FLOOR. */
  payerDays: { since: string; until: string } | null;
  total: AdStats;
  campaigns: AdCampaign[];
}

export type PatternStat = "hook" | "hold" | "ctr";
export const PATTERN_STAT_LABEL: Record<PatternStat, string> = { hook: "hook rate", hold: "hold rate", ctr: "CTR" };
/**
 * clear: strong enough to notify. hint: leaning that way, could be luck.
 * none: enough videos, no link. waiting: not enough videos yet.
 */
export type PatternState = "clear" | "hint" | "none" | "waiting";

export interface PatternHalf {
  videos: number;
  /** Lowest and highest value of the stat in this half. */
  from: number;
  to: number;
  spend: number;
  trials: number;
  costPerTrial: number | null;
  /** Trials against the usual for the same spend in the same campaigns (1 = usual). */
  vsUsual: number;
}

export interface PatternPoint {
  name: string;
  /** The stat, 0..1. */
  x: number;
  /** Trials against what its campaigns usually get for that spend (1 = usual). */
  y: number;
  /** Trials its spend would usually buy. */
  expected: number;
  spend: number;
  trials: number;
}

export interface AdPattern {
  stat: PatternStat;
  state: PatternState;
  /** up: higher stat goes with more trials per dollar. */
  direction: "up" | "down" | null;
  videos: number;
  needed: number;
  rho: number | null;
  /** Chance of a link this strong from luck alone, two-sided. */
  p: number | null;
  high: PatternHalf | null;
  low: PatternHalf | null;
  points: PatternPoint[];
}

export interface OverviewAdsPayload {
  generatedAt: string;
  windows: AdWindowData[];
  patterns: AdPattern[];
  /** Singular's newest finished sync, or null. */
  singularSyncedAt: string | null;
}

const num = (v: number | string | null | undefined) => Number(v ?? 0) || 0;
const div = (a: number, b: number) => (b > 0 ? a / b : null);

export function isoMinus(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export const isIosCampaign = (name: string | null) => /\bios\b|_ios_/i.test(name ?? "") && !/website|web\b/i.test(name ?? "");
/** Same naming the launches use: "FB_iOS_US_Install · C". */
export const isInstallGoal = (name: string | null) => /(^|[_\s·-])installs?($|[_\s·-])/i.test(name ?? "");

interface Sums {
  spend: number;
  impressions: number;
  clicks: number;
  v3: number;
  thru: number;
  /** Impressions on video ads only, so an image never drags a hook rate down. */
  videoImpressions: number;
  installs: number;
  trials: number;
}
const zero = (): Sums => ({ spend: 0, impressions: 0, clicks: 0, v3: 0, thru: 0, videoImpressions: 0, installs: 0, trials: 0 });
function add(a: Sums, b: Sums): Sums {
  for (const k of Object.keys(a) as (keyof Sums)[]) a[k] += b[k];
  return a;
}

export function toStats(s: Sums, w?: WatchSums): AdStats {
  return {
    spend: s.spend,
    hook: div(s.v3, s.videoImpressions),
    hold: s.videoImpressions > 0 ? div(s.thru, s.v3) : null,
    ctr: div(s.clicks, s.impressions),
    installs: s.installs,
    trials: s.trials,
    clickToInstall: div(s.installs, s.clicks),
    installToTrial: div(s.trials, s.installs),
    costPerTrial: div(s.spend, s.trials),
    watch: w ? (toWatch(w)?.avg ?? null) : null,
    thin: s.trials < MIN_TRIALS,
  };
}

interface PaySums {
  spend: number;
  payers: number;
  revenue: number;
}

export function toPay(s: PaySums | undefined): PayStats | null {
  if (!s || s.spend <= 0) return null;
  return { ...s, costPerPayer: div(s.spend, s.payers), revenuePerPayer: div(s.revenue, s.payers), thin: s.payers < MIN_PAYERS };
}

export function payerDays(days: number, until: string): { since: string; until: string } | null {
  const last = isoMinus(until, PAYER_LAG_DAYS - UNTIL_LAG_DAYS);
  if (last < PAYER_FLOOR) return null;
  const first = isoMinus(last, days - 1);
  return { since: first < PAYER_FLOOR ? PAYER_FLOOR : first, until: last };
}

/** Meta spend beside Singular payers and revenue on the same install days, by ad and by campaign. */
function paySums(meta: AdDayRow[], singular: SingularAdRow[], span: { since: string; until: string } | null) {
  const byAd = new Map<string, PaySums>();
  const byCampaign = new Map<string, PaySums>();
  if (!span) return { byAd, byCampaign };
  const inside = (d: string) => d >= span.since && d <= span.until;
  const campaignOf = new Map<string, string>();
  const bump = (m: Map<string, PaySums>, id: string, x: PaySums) => {
    const s = m.get(id) ?? { spend: 0, payers: 0, revenue: 0 };
    m.set(id, { spend: s.spend + x.spend, payers: s.payers + x.payers, revenue: s.revenue + x.revenue });
  };
  const both = (ad: string, x: PaySums) => {
    bump(byAd, ad, x);
    bump(byCampaign, campaignOf.get(ad)!, x);
  };
  for (const r of meta) {
    if (!inside(r.date) || !isIosCampaign(r.campaign_name)) continue;
    campaignOf.set(r.ad_id, r.campaign_id ?? "unknown");
    both(r.ad_id, { spend: num(r.spend), payers: 0, revenue: 0 });
  }
  for (const r of singular) {
    if (!r.ad_id || !inside(r.date) || !campaignOf.has(r.ad_id)) continue;
    both(r.ad_id, { spend: 0, payers: num(r.paid_conversions) + (r.date >= DIRECT_BUY_FROM ? num(r.subscribes) : 0), revenue: num(r.revenue) });
  }
  return { byAd, byCampaign };
}

interface AdAgg {
  id: string;
  name: string;
  adset: string | null;
  campaignId: string;
  campaignName: string;
  status: string;
  videoId: string | null;
  thumb: string | null;
  last: string;
  sums: Sums;
  watch: WatchSums;
}

/** One entry per ad over [since, until], Meta and Singular on the same days. */
export function aggregate(meta: AdDayRow[], singular: SingularAdRow[], since: string, until: string, video: VideoDayRow[] = []): AdAgg[] {
  const inside = (d: string) => d >= since && d <= until;
  const videoIds = new Map<string, string>();
  for (const r of meta) if (r.video_id) videoIds.set(r.ad_id, r.video_id);
  // Meta leaves video_id empty on some video ads (dynamic creatives, some
  // partnership ads). Plays prove it is a video, so key it by its own ad.
  for (const r of video) if ((r.plays ?? 0) > 0 && !videoIds.has(r.ad_id)) videoIds.set(r.ad_id, `ad:${r.ad_id}`);

  const ads = new Map<string, AdAgg>();
  for (const r of meta) {
    if (!inside(r.date) || !isIosCampaign(r.campaign_name)) continue;
    const videoId = videoIds.get(r.ad_id) ?? null;
    let a = ads.get(r.ad_id);
    if (!a) {
      a = { id: r.ad_id, name: "", adset: null, campaignId: "", campaignName: "", status: "", videoId, thumb: null, last: "", sums: zero(), watch: zeroWatch() };
      ads.set(r.ad_id, a);
    }
    add(a.sums, {
      spend: num(r.spend),
      impressions: num(r.impressions),
      clicks: num(r.clicks),
      v3: videoId ? num(r.video_3sec_views) : 0,
      thru: videoId ? num(r.video_thruplays) : 0,
      videoImpressions: videoId ? num(r.impressions) : 0,
      installs: 0,
      trials: 0,
    });
    if (r.date >= a.last) {
      a.last = r.date;
      a.name = r.ad_name ?? a.name;
      a.adset = r.adset_name ?? a.adset;
      a.campaignId = r.campaign_id ?? "unknown";
      a.campaignName = r.campaign_name ?? "Unknown campaign";
      a.status = r.effective_status ?? a.status;
      a.thumb = r.thumbnail_url || r.image_url || a.thumb;
    }
  }
  for (const r of singular) {
    if (!r.ad_id || !inside(r.date)) continue;
    const a = ads.get(r.ad_id);
    if (!a) continue;
    a.sums.installs += num(r.installs);
    a.sums.trials += num(r.trial_starts);
  }
  for (const r of video) {
    const a = inside(r.date) ? ads.get(r.ad_id) : undefined;
    // No stored video means the card treats it as an image, even if Meta counts a few plays.
    if (a?.videoId) addWatch(a.watch, watchOfDay(r));
  }
  return [...ads.values()].filter((a) => a.sums.spend > 0);
}

/** Each ad's drop-off, read against the campaign's other videos (not other ads: one video often runs as several). */
function dropoffs(list: AdAgg[]): Map<string, AdRow["dropoff"]> {
  const byVideo = new Map<string, WatchSums>();
  for (const a of list) if (a.videoId) byVideo.set(a.videoId, addWatch(byVideo.get(a.videoId) ?? zeroWatch(), a.watch));
  const videos = [...byVideo].map(([id, s]) => ({ id, watch: toWatch(s) }));
  return new Map(
    list.map((a) => {
      const w = toWatch(a.watch);
      const others = videos.flatMap((v) => (v.id !== a.videoId && v.watch ? [v.watch] : []));
      return [a.id, w && { ...w, read: readDropoff(w, others) }];
    }),
  );
}

export function buildWindow(meta: AdDayRow[], singular: SingularAdRow[], days: AdWindow, until: string, video: VideoDayRow[] = []): AdWindowData {
  const since = isoMinus(until, days - 1);
  const ads = aggregate(meta, singular, since, until, video);
  const span = payerDays(days, until);
  const pay = paySums(meta, singular, span);
  const byCampaign = new Map<string, AdAgg[]>();
  for (const a of ads) byCampaign.set(a.campaignId, [...(byCampaign.get(a.campaignId) ?? []), a]);
  const sumOf = (list: AdAgg[]) => toStats(list.reduce((s, a) => add(s, a.sums), zero()), list.reduce((s, a) => addWatch(s, a.watch), zeroWatch()));
  const known = new Set(ads.map((a) => a.id));
  const untied = new Map<string, number>();
  for (const r of singular) {
    if (r.date < since || r.date > until || !r.campaign_id || (r.ad_id && known.has(r.ad_id))) continue;
    untied.set(r.campaign_id, (untied.get(r.campaign_id) ?? 0) + num(r.trial_starts));
  }
  const campaigns = [...byCampaign.entries()]
    .map(([id, list]): AdCampaign => {
      const drop = dropoffs(list);
      return {
      id,
      name: list.reduce((n, a) => (a.last >= n.last ? a : n), list[0]).campaignName,
      installGoal: isInstallGoal(list[0].campaignName),
      total: sumOf(list),
      untiedTrials: untied.get(id) ?? 0,
      costWithUntied: untied.get(id) ? div(list.reduce((s, a) => s + a.sums.spend, 0), list.reduce((s, a) => s + a.sums.trials, 0) + untied.get(id)!) : null,
      pay: toPay(pay.byCampaign.get(id)),
      ads: list
        .sort((a, b) => b.sums.spend - a.sums.spend)
        .map((a) => ({
          id: a.id,
          name: a.name || a.id,
          adset: a.adset,
          live: a.status === "ACTIVE",
          video: !!a.videoId,
          thumb: a.thumb,
          ...toStats(a.sums, a.watch),
          dropoff: drop.get(a.id) ?? null,
          pay: toPay(pay.byAd.get(a.id)),
        })),
      };
    })
    .sort((a, b) => Number(a.installGoal) - Number(b.installGoal) || b.total.spend - a.total.spend);
  return { days, since, until, payerDays: span, total: sumOf(ads), campaigns };
}

// ---------------------------------------------------------------------------
// Patterns

export const PATTERN_ALERT_PREFIX = "ad-pattern:";
/** A video needs this much spend before its trials mean anything. */
export const PATTERN_MIN_SPEND = 100;
export const PATTERN_MIN_VIDEOS = 10;
/** Three stats are tested at once, so each has to clear 5% ÷ 3. */
export const CLEAR_P = 0.05 / 3;
export const HINT_P = 0.1;

function ranks(xs: number[]): number[] {
  const order = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) out[order[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

function pearson(a: number[], b: number[]): number | null {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : null;
}

/** Spearman rank correlation; null when either side never varies. */
export const spearman = (a: number[], b: number[]) => (a.length < 3 ? null : pearson(ranks(a), ranks(b)));

/**
 * Two-sided p by shuffling: how often a random pairing is at least this
 * strong. Seeded, so the same data always gives the same answer.
 */
export function permutationP(a: number[], b: number[], rho: number, rounds = 5000): number {
  const ra = ranks(a);
  const rb = ranks(b);
  let seed = 20261220;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let hits = 0;
  for (let r = 0; r < rounds; r++) {
    for (let i = rb.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [rb[i], rb[j]] = [rb[j], rb[i]];
    }
    if (Math.abs(pearson(ra, rb) ?? 0) >= Math.abs(rho) - 1e-9) hits++;
  }
  return (hits + 1) / (rounds + 1);
}

interface Creative {
  name: string;
  sums: Sums;
  expected: number;
}

/**
 * One entry per VIDEO, not per ad: the same video often runs as two or three
 * ads, and counting it three times would invent a pattern. `expected` is the
 * trials its spend would have bought at each campaign's own rate, so a video
 * isn't marked down for running in a pricier campaign.
 */
export function creatives(ads: AdAgg[]): Creative[] {
  const rate = new Map<string, Sums>();
  const usable = ads.filter((a) => !isInstallGoal(a.campaignName));
  for (const a of usable) rate.set(a.campaignId, add(rate.get(a.campaignId) ?? zero(), a.sums));
  const out = new Map<string, Creative & { top: number }>();
  for (const a of usable) {
    if (!a.videoId) continue;
    const c = rate.get(a.campaignId)!;
    const cur = out.get(a.videoId) ?? { name: a.name, sums: zero(), expected: 0, top: -1 };
    if (a.sums.spend > cur.top) {
      cur.top = a.sums.spend;
      cur.name = a.name;
    }
    add(cur.sums, a.sums);
    cur.expected += a.sums.spend * (c.spend > 0 ? c.trials / c.spend : 0);
    out.set(a.videoId, cur);
  }
  return [...out.values()].filter((c) => c.sums.spend >= PATTERN_MIN_SPEND && c.expected > 0);
}

export function buildPattern(stat: PatternStat, list: Creative[]): AdPattern {
  const points = list
    .map((c) => ({
      name: c.name,
      x: toStats(c.sums)[stat],
      y: c.sums.trials / c.expected,
      expected: c.expected,
      spend: c.sums.spend,
      trials: c.sums.trials,
    }))
    .filter((p): p is PatternPoint => p.x != null)
    .sort((a, b) => a.x - b.x);
  const base = { stat, videos: points.length, needed: PATTERN_MIN_VIDEOS, points };
  if (points.length < PATTERN_MIN_VIDEOS) {
    return { ...base, state: "waiting", direction: null, rho: null, p: null, high: null, low: null };
  }
  const half = (ps: PatternPoint[]): PatternHalf => {
    const spend = ps.reduce((s, p) => s + p.spend, 0);
    const trials = ps.reduce((s, p) => s + p.trials, 0);
    return { videos: ps.length, from: ps[0].x, to: ps[ps.length - 1].x, spend, trials, costPerTrial: div(spend, trials), vsUsual: trials / ps.reduce((s, p) => s + p.expected, 0) };
  };
  const mid = Math.floor(points.length / 2);
  const low = half(points.slice(0, mid));
  const high = half(points.slice(mid));
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const rho = spearman(xs, ys);
  if (rho == null) return { ...base, state: "none", direction: null, rho, p: null, high, low };
  const p = permutationP(xs, ys, rho);
  // The ranks count every video once, the halves weigh them by spend. If the
  // two disagree, big and small videos tell different stories: not a pattern.
  const agree = rho > 0 === high.vsUsual > low.vsUsual;
  const state: PatternState = !agree ? "none" : p <= CLEAR_P ? "clear" : p <= HINT_P ? "hint" : "none";
  return { ...base, state, direction: state === "none" ? null : rho > 0 ? "up" : "down", rho, p, high, low };
}

/**
 * A "Needs you" row per clear pattern. Dismissing one lasts until the pattern
 * changes direction, so it doesn't nag every day it stays true.
 */
export function patternAlerts(payload: OverviewAdsPayload | null): UrgentAlert[] {
  return (payload?.patterns ?? []).flatMap((p): UrgentAlert[] => {
    if (p.state !== "clear" || !p.high || !p.low) return [];
    const stat = PATTERN_STAT_LABEL[p.stat];
    const x = (n: number) => `${n.toFixed(2)}x`;
    return [
      {
        id: `${PATTERN_ALERT_PREFIX}${p.stat}`,
        fingerprint: `${p.stat}:${p.direction}`,
        level: "warning",
        title: p.direction === "up" ? `${stat[0].toUpperCase()}${stat.slice(1)} now tracks with trials` : `Higher ${stat} now tracks with fewer trials`,
        detail: `Highest ${p.high.videos} videos got ${x(p.high.vsUsual)} the usual trials, lowest ${p.low.videos} got ${x(p.low.vsUsual)}.`,
        link: { tab: "overview", label: "Ad performance" },
      },
    ];
  });
}

export function buildOverviewAds(input: {
  now: Date;
  /** Newest day both sources have settled. */
  until: string;
  meta: AdDayRow[];
  singular: SingularAdRow[];
  /** Watch time per ad per day; empty when it could not be read. */
  video?: VideoDayRow[];
  singularSyncedAt: string | null;
}): OverviewAdsPayload {
  const { meta, singular, until, video = [] } = input;
  const list = creatives(aggregate(meta, singular, isoMinus(until, PATTERN_WINDOW - 1), until));
  return {
    generatedAt: input.now.toISOString(),
    windows: AD_WINDOWS.map((d) => buildWindow(meta, singular, d, until, video)),
    patterns: (["hook", "hold", "ctr"] as const).map((s) => buildPattern(s, list)),
    singularSyncedAt: input.singularSyncedAt,
  };
}

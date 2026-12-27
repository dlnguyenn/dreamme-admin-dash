/**
 * Organic Pipeline tab: posts Dan makes himself on DreamMe's own social
 * accounts, from draft to posted, and how the posted ones do. Rows come from
 * organic_posts and organic_post_stats (migration 0156). Pure, so it is tested.
 */

export type OrganicStatus =
  | "draft" | "pending_approval" | "queued" | "posting" | "posted" | "partially_posted" | "cancelled" | "processing" | "failed";

export const STATUSES: readonly OrganicStatus[] = [
  "draft", "pending_approval", "queued", "posting", "posted", "partially_posted", "cancelled", "processing", "failed",
];
export const PLATFORMS = ["facebook", "instagram", "tiktok", "youtube"] as const;

export interface Share { label: string; percent: number }

/** A deep read of one post from the posting tool (migration 0172). Every field can be missing: each platform shows different ones. */
export interface PostInsights {
  /** Day it was read. */
  read_on: string;
  views_at_read: number | null;
  /** Viewers the platform based it on. */
  viewers: number | null;
  avg_watch_seconds: number | null;
  watched_full_percent: number | null;
  /** Gone in the first 3 seconds. */
  skip_percent: number | null;
  saves: number | null;
  new_followers: number | null;
  /** Percent still watching at each second. */
  retention: { second: number; percent: number }[];
  age: Share[];
  gender: Share[];
  locations: Share[];
}

export interface OrganicPost {
  post_id: string;
  source: string;
  platform: string;
  account_id: string | null;
  account_name: string | null;
  story: string | null;
  story_label: string | null;
  video: string | null;
  repost_of: string | null;
  first_line: string | null;
  clip: string | null;
  media_url: string | null;
  thumbnail_url: string | null;
  status: OrganicStatus;
  caption: string | null;
  /** All of the on-screen text (migration 0169). */
  full_text?: string | null;
  /** What is left to do before it goes out. */
  notes?: string | null;
  /** Set = do not post, and why. */
  hold_reason?: string | null;
  insights?: PostInsights | null;
  /** When it is booked to go out (Pamba), and when it was queued (HumanPost, which picks the time itself). Migration 0173. */
  scheduled_for?: string | null;
  queued_at?: string | null;
  post_url: string | null;
  posted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganicStat {
  post_id: string;
  day: string; // YYYY-MM-DD
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
}

/** Where a post is on its way out, in the words the page uses. */
export type Stage = "draft" | "scheduled" | "live" | "stopped";

export function stageOf(s: OrganicStatus): Stage {
  if (s === "posted" || s === "partially_posted") return "live";
  if (s === "cancelled" || s === "failed") return "stopped";
  if (s === "queued" || s === "posting" || s === "processing" || s === "pending_approval") return "scheduled";
  return "draft";
}

export interface AccountColumn {
  account_id: string | null;
  account_name: string;
  posts: OrganicPost[];
  counts: Record<Stage, number>;
}

/**
 * The page no longer draws these, but the daily sync script outside this repo
 * (organic-sync.js) reads every tracked post from the API's `columns`: keep it.
 *
 * One column per account a post is meant for, accounts with the most posts
 * going out first. In a column: posts still going out first, then the
 * posted ones newest first; inside a story the first telling before its reposts.
 */
export function columns(posts: OrganicPost[]): AccountColumn[] {
  const by = new Map<string, AccountColumn>();
  for (const p of posts) {
    const key = p.account_id ?? "none";
    let col = by.get(key);
    if (!col) {
      col = { account_id: p.account_id, account_name: p.account_name ?? "No account yet", posts: [], counts: { draft: 0, scheduled: 0, live: 0, stopped: 0 } };
      by.set(key, col);
    }
    col.posts.push(p);
    col.counts[stageOf(p.status)]++;
  }
  const order: Record<Stage, number> = { scheduled: 0, draft: 1, live: 2, stopped: 3 };
  for (const col of by.values()) {
    col.posts.sort((a, b) => {
      const sa = stageOf(a.status);
      const sb = stageOf(b.status);
      if (sa !== sb) return order[sa] - order[sb];
      if (sa === "live") return (b.posted_at ?? "").localeCompare(a.posted_at ?? "");
      const st = (a.story ?? "").localeCompare(b.story ?? "");
      if (st) return st;
      if (!a.repost_of !== !b.repost_of) return a.repost_of ? 1 : -1;
      return (a.video ?? a.post_id).localeCompare(b.video ?? b.post_id);
    });
  }
  const pending = (c: AccountColumn) => c.counts.draft + c.counts.scheduled;
  return [...by.values()].sort((a, b) => pending(b) - pending(a) || a.account_name.localeCompare(b.account_name));
}

export type Tool = "Pamba" | "HumanPost";

/**
 * Which tool posts it, or null while it only exists in the DAD. A draft made in
 * the DAD and queued in Pamba keeps source "dad"; the sync finds it by the
 * "Pamba post <id>" line in its notes, so this reads the same line.
 */
export function toolOf(p: Pick<OrganicPost, "source" | "notes">): Tool | null {
  if (p.source === "humanpost") return "HumanPost";
  if (p.source === "pamba" || /\bPamba post\b/i.test(p.notes ?? "")) return "Pamba";
  return null;
}

/** The posts in one stage, by account, then by story with the first telling before its reposts. */
export function waiting(posts: OrganicPost[], stage: Stage): OrganicPost[] {
  return posts
    .filter((p) => stageOf(p.status) === stage)
    .sort(
      (a, b) =>
        (a.account_name ?? "").localeCompare(b.account_name ?? "") ||
        (a.story ?? "").localeCompare(b.story ?? "") ||
        Number(!!a.repost_of) - Number(!!b.repost_of) ||
        (a.video ?? a.post_id).localeCompare(b.video ?? b.post_id),
    );
}

const DAY = 86_400_000;
export const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

export interface PerfPost extends OrganicPost {
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  /** Day of the latest reading. */
  readAt: string | null;
  /** Total views at each reading, oldest first. */
  history: { day: string; views: number }[];
}

type Counts = Pick<PerfPost, "views" | "likes" | "comments" | "shares">;
const interactions = (p: Counts) => (p.likes ?? 0) + (p.comments ?? 0) + (p.shares ?? 0);

/**
 * Likes, comments and shares as a percent of views, over the posts that have
 * views. Null when none has, so an unread post is never shown as 0%.
 */
export function engagementRate(posts: Counts[]): number | null {
  const read = posts.filter((p) => (p.views ?? 0) > 0);
  const views = read.reduce((n, p) => n + (p.views ?? 0), 0);
  return views ? (read.reduce((n, p) => n + interactions(p), 0) / views) * 100 : null;
}

/** The middle post by views: one hit doesn't move it. Null with no readings. */
export function typicalViews(posts: Counts[]): number | null {
  const v = posts.map((p) => p.views).filter((x): x is number => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
}

export type PostSort = "views" | "newest" | "engagement" | "likes" | "comments";
/** Under this many views one like swings the rate, so the engagement sort lists those posts after the rest. */
export const ENGAGEMENT_MIN_VIEWS = 50;

export function sortPosts(posts: PerfPost[], by: PostSort): PerfPost[] {
  const newest = (a: PerfPost, b: PerfPost) => (b.posted_at ?? "").localeCompare(a.posted_at ?? "");
  const key = (p: PerfPost): number => {
    if (by === "newest") return 0;
    if (by !== "engagement") return p[by] ?? -1;
    const rate = engagementRate([p]);
    return rate == null ? -1 : (p.views ?? 0) >= ENGAGEMENT_MIN_VIEWS ? 1000 + rate : rate / 1000;
  };
  return [...posts].sort((a, b) => key(b) - key(a) || newest(a, b));
}

export interface GroupStats { key: string; name: string; platform: string; posts: number; read: number; views: number; typical: number | null; engagement: number | null }

/** The same numbers per account or per platform, most views first. */
export function groupStats(posts: PerfPost[], by: "account" | "platform"): GroupStats[] {
  const groups = new Map<string, PerfPost[]>();
  for (const p of posts) {
    const key = by === "platform" ? p.platform : p.account_id ?? "none";
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups]
    .map(([key, g]) => ({
      key,
      name: by === "platform" ? key : g[0].account_name ?? "No account",
      platform: g[0].platform,
      posts: g.length,
      read: g.filter((p) => p.views != null).length,
      views: sum(g.map((p) => p.views)),
      typical: typicalViews(g),
      engagement: engagementRate(g),
    }))
    .sort((a, b) => b.views - a.views || b.posts - a.posts);
}

export interface StoryGroup {
  story: string;
  label: string;
  views: number;
  posts: PerfPost[];
}

export interface PerfWindow {
  days: number;
  posted: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  /** Views gained each day over all live posts; null on a day with no reading. */
  daily: { date: string; gained: number | null }[];
  /** Every post that went live in these days, newest first. */
  live: PerfPost[];
  stories: StoryGroup[];
}

/** The latest reading of each post, by post id. */
export function latestStats(stats: OrganicStat[]): Map<string, OrganicStat> {
  const out = new Map<string, OrganicStat>();
  for (const s of stats) {
    const cur = out.get(s.post_id);
    if (!cur || s.day > cur.day) out.set(s.post_id, s);
  }
  return out;
}

/**
 * Views gained per day across every live post. A post's gain on a day is its
 * views that day less its views the day before; its first reading counts in
 * full only when it was taken on the day it went up or the day after (a post
 * that goes up in the evening is first read the next morning); later than
 * that, the views it gathered earlier would all land on one day. A day where no post had a
 * reading to compare is null, so the chart breaks there instead of dipping to 0.
 */
export function dailyGains(posts: OrganicPost[], stats: OrganicStat[], now: number, days: number): { date: string; gained: number | null }[] {
  const gains = gainsByPost(posts, stats);
  return Array.from({ length: days }, (_, i) => {
    const date = isoDay(now - (days - 1 - i) * DAY);
    const that = [...gains.values()].map((m) => m.get(date)).filter((v): v is number => v != null);
    return { date, gained: that.length ? sum(that) : null };
  });
}

/** Views each post gained on each day it can be worked out for, by the rule on dailyGains. */
function gainsByPost(posts: OrganicPost[], stats: OrganicStat[]): Map<string, Map<string, number>> {
  const postedDay = new Map(posts.filter((p) => p.posted_at).map((p) => [p.post_id, isoDay(Date.parse(p.posted_at as string))]));
  const out = new Map<string, Map<string, number>>();
  for (const [id, m] of viewsByPost(stats)) {
    const gains = new Map<string, number>();
    for (const [date, v] of m) {
      const prev = isoDay(Date.parse(date) - DAY);
      const before = m.get(prev);
      if (before != null) gains.set(date, Math.max(0, v - before));
      else if (postedDay.get(id) === date || postedDay.get(id) === prev) gains.set(date, v);
    }
    out.set(id, gains);
  }
  return out;
}

/** Total views at each reading, by post, then by day. */
function viewsByPost(stats: OrganicStat[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const s of stats) {
    if (s.views == null) continue;
    let m = out.get(s.post_id);
    if (!m) out.set(s.post_id, (m = new Map()));
    m.set(s.day, s.views);
  }
  return out;
}

const sum = (xs: (number | null)[]) => xs.reduce<number>((n, x) => n + (x ?? 0), 0);

/** Totals, chart and tables for the posts that went live in the last `days` days, today included. */
export function perfWindow(posts: OrganicPost[], stats: OrganicStat[], now: number, days: number): PerfWindow {
  const since = isoDay(now - (days - 1) * DAY);
  const latest = latestStats(stats);
  const history = new Map<string, { day: string; views: number }[]>();
  for (const s of stats) if (s.views != null) history.set(s.post_id, [...(history.get(s.post_id) ?? []), { day: s.day, views: s.views }]);
  const live: PerfPost[] = posts
    .filter((p) => stageOf(p.status) === "live" && p.posted_at && p.posted_at.slice(0, 10) >= since)
    .map((p) => {
      const s = latest.get(p.post_id);
      return { ...p, views: s?.views ?? null, likes: s?.likes ?? null, comments: s?.comments ?? null, shares: s?.shares ?? null, readAt: s?.day ?? null, history: (history.get(p.post_id) ?? []).sort((a, b) => a.day.localeCompare(b.day)) };
    });
  const groups = new Map<string, StoryGroup>();
  for (const p of live) {
    const key = p.story ?? p.post_id;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { story: key, label: p.story_label ?? p.first_line ?? "Untitled", views: 0, posts: [] }));
    g.posts.push(p);
    g.views += p.views ?? 0;
  }
  for (const g of groups.values()) g.posts.sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  return {
    days,
    posted: live.length,
    views: sum(live.map((p) => p.views)),
    likes: sum(live.map((p) => p.likes)),
    comments: sum(live.map((p) => p.comments)),
    shares: sum(live.map((p) => p.shares)),
    daily: dailyGains(posts.filter((p) => stageOf(p.status) === "live"), stats, now, days),
    live: [...live].sort((a, b) => (b.posted_at ?? "").localeCompare(a.posted_at ?? "")),
    stories: [...groups.values()].sort((a, b) => b.views - a.views),
  };
}

// ---------------------------------------------------------------------------
// Which posts won a day, and which formats start best

export interface DayPost {
  post_id: string;
  /** Views gained that day. */
  gained: number;
  /** Its views at the end of that day. */
  total: number;
  /** This is the day its first views came in. */
  isNew: boolean;
}

export interface DayResult {
  date: string;
  gained: number;
  /** Posts that gained views, most first. */
  posts: DayPost[];
  /** Posts already live by then that nobody could read that day, by platform. They are not zeros. */
  unread: Record<string, number>;
}

/**
 * The finished days, newest first. The day of the newest reading is left out:
 * it was read partway through, so it always looks like a bad day. Days are UTC,
 * like the readings, so a post that goes up in the US evening has its first
 * day counted whole on the next date. Totals match the chart (dailyGains).
 */
export function dayResults(posts: OrganicPost[], stats: OrganicStat[], days: number): DayResult[] {
  const live = posts.filter((p) => stageOf(p.status) === "live");
  const last = newestReading(stats);
  if (!last) return [];
  const views = viewsByPost(stats);
  const gains = gainsByPost(live, stats);
  const out: DayResult[] = [];
  for (let i = 1; i <= days; i++) {
    const date = isoDay(Date.parse(last) - i * DAY);
    const won: DayPost[] = [];
    const unread: Record<string, number> = {};
    let read = 0;
    for (const p of live) {
      const gained = gains.get(p.post_id)?.get(date);
      if (gained == null) {
        if (p.posted_at && isoDay(Date.parse(p.posted_at)) <= date) unread[p.platform] = (unread[p.platform] ?? 0) + 1;
        continue;
      }
      read++;
      const mine = views.get(p.post_id);
      if (gained > 0) won.push({ post_id: p.post_id, gained, total: mine?.get(date) ?? gained, isNew: mine?.get(isoDay(Date.parse(date) - DAY)) == null });
    }
    if (read) out.push({ date, gained: sum(won.map((w) => w.gained)), posts: won.sort((a, b) => b.gained - a.gained), unread });
  }
  return out;
}

const newestReading = (stats: OrganicStat[]) => stats.reduce<string | null>((m, s) => (m == null || s.day > m ? s.day : m), null);

/**
 * A post's views about a day after it went up, so old and new posts compare
 * fairly. Readings are at the end of a UTC day: a post from before noon UTC uses
 * that day's, a later one the next day's. Null while that day isn't finished.
 */
export function firstDayViews(post: OrganicPost, readings: Map<string, number> | undefined, last: string | null): number | null {
  const day = firstDay(post);
  return day && last && day < last ? readings?.get(day) ?? null : null;
}

function firstDay(post: OrganicPost): string | null {
  if (!post.posted_at) return null;
  const at = Date.parse(post.posted_at);
  return isoDay(at + (new Date(at).getUTCHours() >= 12 ? DAY : 0));
}

/** The format a story label starts with ("Ask: hair" is "Ask"). Null when it starts with the account's own name, as the first posts' labels do. */
export function formatOf(p: Pick<OrganicPost, "story_label" | "account_name">): string | null {
  const m = p.story_label?.match(/^([^:]{2,40}):\s/);
  if (!m) return null;
  const owner = m[1].split(" ")[0].toLowerCase();
  return (p.account_name ?? "").toLowerCase().split(/\s+/).some((w) => w.replace(/'s$/, "") === owner) ? null : m[1].trim();
}

export interface FormatResult {
  format: string;
  posts: number;
  /** The middle post's first-day views. */
  typical: number;
  best: { post_id: string; views: number };
}

export interface FormatResults {
  platform: string;
  /** Best typical first day first. */
  formats: FormatResult[];
}

/**
 * Formats by first-day views. A platform is left out when fewer than half its
 * posts have a first-day reading: the few that do would speak for the rest.
 */
export function formatResults(posts: OrganicPost[], stats: OrganicStat[]): FormatResults[] {
  const live = posts.filter((p) => stageOf(p.status) === "live");
  const views = viewsByPost(stats);
  const last = newestReading(stats);
  return [...new Set(live.map((p) => p.platform))].flatMap((platform) => {
    const done = live.filter((p) => p.platform === platform && last && (firstDay(p) ?? last) < last);
    let read = 0;
    const by = new Map<string, { post_id: string; views: number }[]>();
    for (const p of done) {
      const format = formatOf(p);
      const v = firstDayViews(p, views.get(p.post_id), last);
      if (v != null) read++;
      if (format && v != null) by.set(format, [...(by.get(format) ?? []), { post_id: p.post_id, views: v }]);
    }
    if (read * 2 < done.length) return [];
    const formats = [...by].map(([format, g]) => ({
      format,
      posts: g.length,
      typical: typicalViews(g.map((x) => ({ views: x.views, likes: null, comments: null, shares: null }))) ?? 0,
      best: g.reduce((a, b) => (b.views > a.views ? b : a)),
    }));
    return formats.length ? [{ platform, formats: formats.sort((a, b) => b.typical - a.typical) }] : [];
  });
}

export interface OrganicPipelineView {
  ok: true;
  columns: AccountColumn[];
  scheduled: OrganicPost[];
  drafts: OrganicPost[];
  windows: Record<"d14" | "d30", PerfWindow>;
  /** Finished days, newest first: which posts brought the views. */
  days: DayResult[];
  formats: FormatResults[];
  /** Newest reading of any post, or null before the first one. */
  lastRead: string | null;
  totals: Record<Stage, number>;
}

export function buildView(posts: OrganicPost[], stats: OrganicStat[], now: number): OrganicPipelineView {
  const totals: Record<Stage, number> = { draft: 0, scheduled: 0, live: 0, stopped: 0 };
  for (const p of posts) totals[stageOf(p.status)]++;
  return {
    ok: true,
    columns: columns(posts.filter((p) => stageOf(p.status) !== "stopped")),
    scheduled: waiting(posts, "scheduled"),
    drafts: waiting(posts, "draft"),
    windows: { d14: perfWindow(posts, stats, now, 14), d30: perfWindow(posts, stats, now, 30) },
    days: dayResults(posts, stats, 14),
    formats: formatResults(posts, stats),
    lastRead: newestReading(stats),
    totals,
  };
}

// ---------------------------------------------------------------------------
// Writes: what the API route accepts. Only these keys are stored.

const POST_KEYS = [
  "source", "platform", "account_id", "account_name", "story", "story_label", "video", "repost_of", "first_line",
  "clip", "media_url", "thumbnail_url", "status", "caption", "full_text", "notes", "hold_reason", "post_url", "posted_at",
  "scheduled_for", "queued_at",
] as const;

const str = (v: unknown, max = 2000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

/** Keeps only the known fields, so a caller can't store a whole API answer. Null when there is no read day. */
export function parseInsights(v: unknown): PostInsights | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const read_on = str(o.read_on, 10);
  if (!read_on || !/^\d{4}-\d{2}-\d{2}$/.test(read_on)) return null;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);
  const rows = (x: unknown) => (Array.isArray(x) ? x.slice(0, 200).filter((r) => r && typeof r === "object") : []) as Record<string, unknown>[];
  const shares = (x: unknown): Share[] => rows(x).flatMap((r) => {
    const label = str(r.label, 60);
    const percent = n(r.percent);
    return label && percent != null ? [{ label, percent }] : [];
  });
  return {
    read_on,
    views_at_read: n(o.views_at_read),
    viewers: n(o.viewers),
    avg_watch_seconds: n(o.avg_watch_seconds),
    watched_full_percent: n(o.watched_full_percent),
    skip_percent: n(o.skip_percent),
    saves: n(o.saves),
    new_followers: n(o.new_followers),
    retention: rows(o.retention).flatMap((r) => {
      const second = n(r.second);
      const percent = n(r.percent);
      return second != null && percent != null ? [{ second, percent }] : [];
    }),
    age: shares(o.age),
    gender: shares(o.gender),
    locations: shares(o.locations),
  };
}

export function parsePostInput(b: unknown): { row: Record<string, unknown> } | { error: string } {
  if (!b || typeof b !== "object") return { error: "post must be an object" };
  const o = b as Record<string, unknown>;
  const id = str(o.post_id, 200);
  if (!id) return { error: "post_id required" };
  const row: Record<string, unknown> = { post_id: id };
  for (const k of POST_KEYS) {
    if (!(k in o)) continue;
    row[k] = str(o[k]);
  }
  if (o.insights != null) {
    row.insights = parseInsights(o.insights);
    if (!row.insights) return { error: `insights needs read_on (YYYY-MM-DD) for ${id}` };
  }
  if ("status" in row && !(STATUSES as readonly string[]).includes(String(row.status))) return { error: `bad status for ${id}` };
  if ("platform" in row && row.platform != null && !(PLATFORMS as readonly string[]).includes(String(row.platform))) return { error: `bad platform for ${id}` };
  for (const k of ["posted_at", "scheduled_for", "queued_at"] as const) {
    if (row[k] != null && Number.isNaN(Date.parse(String(row[k])))) return { error: `bad ${k} for ${id}` };
  }
  for (const k of ["media_url", "thumbnail_url", "post_url"] as const) {
    if (row[k] != null && !/^https:\/\//.test(String(row[k]))) return { error: `${k} must be an https link for ${id}` };
  }
  return { row };
}

export function parseStatInput(b: unknown): { row: OrganicStat } | { error: string } {
  if (!b || typeof b !== "object") return { error: "stat must be an object" };
  const o = b as Record<string, unknown>;
  const id = str(o.post_id, 200);
  const day = str(o.day, 10);
  if (!id || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "stat needs post_id and day (YYYY-MM-DD)" };
  return { row: { post_id: id, day, views: int(o.views), likes: int(o.likes), comments: int(o.comments), shares: int(o.shares) } };
}

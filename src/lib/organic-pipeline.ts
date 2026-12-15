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

const DAY = 86_400_000;
export const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

export interface PerfPost extends OrganicPost {
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  /** Day of the latest reading. */
  readAt: string | null;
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
  top: PerfPost[];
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
 * full only when it was taken on the day it went up (otherwise the views it
 * gathered earlier would land on one day). A day where no post had a
 * reading to compare is null, so the chart breaks there instead of dipping to 0.
 */
export function dailyGains(posts: OrganicPost[], stats: OrganicStat[], now: number, days: number): { date: string; gained: number | null }[] {
  const byPost = new Map<string, Map<string, number>>();
  for (const s of stats) {
    if (s.views == null) continue;
    let m = byPost.get(s.post_id);
    if (!m) byPost.set(s.post_id, (m = new Map()));
    m.set(s.day, s.views);
  }
  const postedDay = new Map(posts.filter((p) => p.posted_at).map((p) => [p.post_id, (p.posted_at as string).slice(0, 10)]));
  const out: { date: string; gained: number | null }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = isoDay(now - i * DAY);
    const prev = isoDay(now - (i + 1) * DAY);
    let total = 0;
    let seen = false;
    for (const [id, m] of byPost) {
      const v = m.get(date);
      if (v == null) continue;
      const before = m.get(prev);
      if (before != null) {
        total += Math.max(0, v - before);
        seen = true;
      } else if (postedDay.get(id) === date) {
        total += v;
        seen = true;
      }
    }
    out.push({ date, gained: seen ? total : null });
  }
  return out;
}

const sum = (xs: (number | null)[]) => xs.reduce<number>((n, x) => n + (x ?? 0), 0);

/** Totals, chart and tables for the posts that went live in the last `days` days, today included. */
export function perfWindow(posts: OrganicPost[], stats: OrganicStat[], now: number, days: number): PerfWindow {
  const since = isoDay(now - (days - 1) * DAY);
  const latest = latestStats(stats);
  const live: PerfPost[] = posts
    .filter((p) => stageOf(p.status) === "live" && p.posted_at && p.posted_at.slice(0, 10) >= since)
    .map((p) => {
      const s = latest.get(p.post_id);
      return { ...p, views: s?.views ?? null, likes: s?.likes ?? null, comments: s?.comments ?? null, shares: s?.shares ?? null, readAt: s?.day ?? null };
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
    top: [...live].sort((a, b) => (b.views ?? -1) - (a.views ?? -1)).slice(0, 5),
    stories: [...groups.values()].sort((a, b) => b.views - a.views),
  };
}

export interface OrganicPipelineView {
  ok: true;
  columns: AccountColumn[];
  windows: Record<"d14" | "d30", PerfWindow>;
  /** Newest reading of any post, or null before the first one. */
  lastRead: string | null;
  totals: Record<Stage, number>;
}

export function buildView(posts: OrganicPost[], stats: OrganicStat[], now: number): OrganicPipelineView {
  const totals: Record<Stage, number> = { draft: 0, scheduled: 0, live: 0, stopped: 0 };
  for (const p of posts) totals[stageOf(p.status)]++;
  const lastRead = stats.reduce<string | null>((m, s) => (m == null || s.day > m ? s.day : m), null);
  return {
    ok: true,
    columns: columns(posts.filter((p) => stageOf(p.status) !== "stopped")),
    windows: { d14: perfWindow(posts, stats, now, 14), d30: perfWindow(posts, stats, now, 30) },
    lastRead,
    totals,
  };
}

// ---------------------------------------------------------------------------
// Writes: what the API route accepts. Only these keys are stored.

const POST_KEYS = [
  "source", "platform", "account_id", "account_name", "story", "story_label", "video", "repost_of", "first_line",
  "clip", "media_url", "thumbnail_url", "status", "caption", "full_text", "notes", "hold_reason", "post_url", "posted_at",
] as const;

const str = (v: unknown, max = 2000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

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
  if ("status" in row && !(STATUSES as readonly string[]).includes(String(row.status))) return { error: `bad status for ${id}` };
  if ("platform" in row && row.platform != null && !(PLATFORMS as readonly string[]).includes(String(row.platform))) return { error: `bad platform for ${id}` };
  if (row.posted_at != null && Number.isNaN(Date.parse(String(row.posted_at)))) return { error: `bad posted_at for ${id}` };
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

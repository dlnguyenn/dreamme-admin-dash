/**
 * Reads comments on our Meta ads: the active ones, and any that ran in the last 14 days,
 * so a comment isn't missed because its ad was paused before the next check. GET requests only: this file has no way to
 * reply, hide or delete (the test checks that). Server only.
 *
 * Where comments live:
 *  - Facebook: the Page post behind the ad. Readable when our own Page owns it.
 *    A creator's post (partnership ad) needs moderation access on the creator's Page.
 *  - Instagram: the media behind the ad. Readable on our own and creators' ads.
 *  - Threads: not readable with a Facebook login.
 * For what can't be read, Meta's own comment count per ad says when to look by hand.
 */
import type { AdPost, ReadComment, UnreadableAd } from "./ad-comments";

const API = process.env.META_API_VERSION ?? "v22.0";
const PAGE_ID = process.env.META_PAGE_ID ?? "935570636301545";
const IG_USER_ID = process.env.META_IG_USER_ID ?? "17841479655295639";
/** Most comments read per post. */
const MAX_PER_POST = 1000;

export class GraphError extends Error {}

type Params = Record<string, string>;
interface Paged<T> {
  data?: T[];
  paging?: { next?: string };
  error?: { message?: string };
}

/** Meta repeats the token in paging links, so an error never carries a URL. */
async function getJson<T>(url: string, label: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) }).catch(() => {
    throw new GraphError(`${label}: no answer from Meta`);
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok || body.error) throw new GraphError(`${label}: ${body.error?.message ?? res.status}`);
  return body;
}

const graph = <T>(path: string, token: string, params: Params = {}) =>
  getJson<T>(`https://graph.facebook.com/${API}/${path}?${new URLSearchParams({ ...params, access_token: token })}`, path);

async function graphAll<T>(path: string, token: string, params: Params, cap: number): Promise<T[]> {
  const out: T[] = [];
  let page = await graph<Paged<T>>(path, token, params);
  out.push(...(page.data ?? []));
  while (page.paging?.next && out.length < cap) {
    page = await getJson<Paged<T>>(page.paging.next, path);
    out.push(...(page.data ?? []));
  }
  return out;
}

export interface AdRow {
  id: string;
  name: string;
  preview_shareable_link?: string;
  creative?: { effective_object_story_id?: string; effective_instagram_media_id?: string; instagram_permalink_url?: string };
}

interface InsightRow {
  ad_id: string;
  spend?: string;
  publisher_platform?: string;
  actions?: Array<{ action_type: string; value: string }>;
}

/** Meta's comment count per ad and place: "adId:facebook" -> n. */
export function commentCounts(rows: readonly InsightRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const n = (r.actions ?? []).filter((a) => a.action_type === "comment").reduce((s, a) => s + Number(a.value || 0), 0);
    const key = `${r.ad_id}:${r.publisher_platform}`;
    if (n > 0) out.set(key, (out.get(key) ?? 0) + n);
  }
  return out;
}

/** Posts to read (ads sharing one are merged under the biggest spender) and ads we can't read. */
export function planReads(
  ads: readonly AdRow[],
  spend: ReadonlyMap<string, number>,
  counts: ReadonlyMap<string, number>,
  pageId = PAGE_ID,
  recent: ReadonlyMap<string, number> = new Map(),
): { posts: AdPost[]; unreadable: UnreadableAd[] } {
  const posts = new Map<string, AdPost>();
  const unreadable: UnreadableAd[] = [];
  const bySpend = [...ads].sort((a, b) => (spend.get(b.id) ?? 0) - (spend.get(a.id) ?? 0));
  for (const ad of bySpend) {
    const s = spend.get(ad.id) ?? 0;
    const story = ad.creative?.effective_object_story_id;
    const media = ad.creative?.effective_instagram_media_id;
    const ours = !!story?.startsWith(`${pageId}_`);
    const add = (objectId: string, platform: "fb" | "ig") => {
      const p = posts.get(objectId);
      if (p) {
        p.adCount++;
        p.spend7d += s;
      } else posts.set(objectId, { objectId, platform, adId: ad.id, adName: ad.name, adCount: 1, spend7d: s });
    };
    if (story && ours) add(story, "fb");
    else {
      unreadable.push({
        ad_id: ad.id, ad_name: ad.name, where: "creator_post", spend_7d: s,
        comments: counts.get(`${ad.id}:facebook`) ?? 0,
        recent: recent.get(`${ad.id}:facebook`) ?? 0,
        link: ad.preview_shareable_link ?? (story ? `https://www.facebook.com/${story}` : null),
      });
    }
    if (media) add(media, "ig");
    const threads = counts.get(`${ad.id}:threads`) ?? 0;
    if (threads > 0) {
      unreadable.push({ ad_id: ad.id, ad_name: ad.name, where: "threads", spend_7d: s, comments: threads, recent: recent.get(`${ad.id}:threads`) ?? 0, link: ad.preview_shareable_link ?? null });
    }
  }
  return { posts: [...posts.values()], unreadable };
}

interface FbComment {
  id: string;
  message?: string;
  created_time: string;
  is_hidden?: boolean;
  permalink_url?: string;
  parent?: { id: string };
  from?: { id: string };
}

export const fromFb = (c: FbComment, objectId: string, pageId = PAGE_ID): ReadComment => ({
  id: c.id,
  platform: "fb",
  objectId,
  threadId: c.parent?.id ?? c.id,
  text: c.message ?? "",
  createdAt: new Date(c.created_time).toISOString(),
  ours: c.from?.id === pageId,
  hidden: !!c.is_hidden,
  link: c.permalink_url ?? null,
});

interface IgComment {
  id: string;
  text?: string;
  timestamp: string;
  hidden?: boolean;
  username?: string;
  replies?: { data?: IgComment[] };
}

export function fromIg(c: IgComment, objectId: string, ourName: string, link: string | null): ReadComment[] {
  const one = (x: IgComment, threadId: string): ReadComment => ({
    id: x.id,
    platform: "ig",
    objectId,
    threadId,
    text: x.text ?? "",
    createdAt: new Date(x.timestamp).toISOString(),
    ours: x.username === ourName,
    hidden: !!x.hidden,
    link,
  });
  return [one(c, c.id), ...(c.replies?.data ?? []).map((r) => one(r, c.id))];
}

export interface Collected {
  activeAds: number;
  /** Not active now, but ran in the last 14 days. */
  pausedAds: number;
  posts: AdPost[];
  comments: ReadComment[];
  /** Posts read in full, so a comment missing from them is really gone. */
  readObjects: Set<string>;
  unreadable: UnreadableAd[];
}

/** Ids go in the URL, so a few at a time. */
const chunks = <T>(list: readonly T[], size = 50): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const idFilter = (field: string, ids: readonly string[]) => JSON.stringify([{ field, operator: "IN", value: ids }]);

export async function collectAdComments(meta: { token: string; account: string }): Promise<Collected> {
  const page = await graph<{ access_token?: string }>(PAGE_ID, meta.token, { fields: "access_token" });
  if (!page.access_token) throw new GraphError("Meta gave no access to the DreamMe Page");
  const pageToken = page.access_token;
  const ourName = (await graph<{ username?: string }>(IG_USER_ID, pageToken, { fields: "username" })).username;
  if (!ourName) throw new GraphError("Meta gave no access to the DreamMe Instagram account");

  // Today included: last_14d stops at yesterday.
  const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const insights = (params: Params) =>
    graphAll<InsightRow>(`${meta.account}/insights`, meta.token, { level: "ad", limit: "200", ...params }, 5000);
  const fields = "id,name,preview_shareable_link,creative{effective_object_story_id,effective_instagram_media_id,instagram_permalink_url}";
  const [active, spendRows, recentRows] = await Promise.all([
    graphAll<AdRow>(`${meta.account}/ads`, meta.token, { effective_status: JSON.stringify(["ACTIVE"]), fields, limit: "100" }, 1000),
    insights({ date_preset: "last_7d", fields: "ad_id,spend" }),
    // Every ad that ran lately, whatever its status: Meta doesn't say when an ad was paused.
    insights({ time_range: JSON.stringify({ since: day(14), until: day(0) }), fields: "ad_id,actions", breakdowns: "publisher_platform" }),
  ]);
  const ads = [...active];
  const activeIds = new Set(active.map((a) => a.id));
  const stopped = [...new Set(recentRows.map((r) => r.ad_id))].filter((id) => !activeIds.has(id));
  for (const ids of chunks(stopped)) {
    ads.push(...await graphAll<AdRow>(`${meta.account}/ads`, meta.token, { filtering: idFilter("id", ids), fields, limit: "100" }, 1000));
  }
  const countRows: InsightRow[] = [];
  for (const ids of chunks(ads.map((a) => a.id))) {
    countRows.push(...await insights({ date_preset: "maximum", fields: "ad_id,actions", breakdowns: "publisher_platform", filtering: idFilter("ad.id", ids) }));
  }
  const spend = new Map(spendRows.map((r) => [r.ad_id, Number(r.spend ?? 0)]));
  const { posts, unreadable } = planReads(ads, spend, commentCounts(countRows), PAGE_ID, commentCounts(recentRows));
  const igLinks = new Map(ads.map((a) => [a.creative?.effective_instagram_media_id, a.creative?.instagram_permalink_url ?? null]));

  const comments: ReadComment[] = [];
  const readObjects = new Set<string>();
  for (const p of posts) {
    try {
      let rows: ReadComment[];
      let top: number;
      if (p.platform === "fb") {
        const raw = await graphAll<FbComment>(`${p.objectId}/comments`, pageToken, {
          fields: "id,message,created_time,is_hidden,permalink_url,parent{id},from{id}",
          filter: "stream", order: "reverse_chronological", limit: "100",
        }, MAX_PER_POST);
        top = raw.length;
        rows = raw.map((c) => fromFb(c, p.objectId));
      } else {
        const raw = await graphAll<IgComment>(`${p.objectId}/comments`, pageToken, {
          fields: "id,text,timestamp,username,hidden,replies.limit(50){id,text,timestamp,username,hidden}", limit: "50",
        }, MAX_PER_POST);
        top = raw.length;
        rows = raw.flatMap((c) => fromIg(c, p.objectId, ourName, igLinks.get(p.objectId) ?? null));
      }
      comments.push(...rows);
      if (top < MAX_PER_POST) readObjects.add(p.objectId);
    } catch (e) {
      // Deliberately not the message: it names the post. The page shows which ad.
      console.warn(`ad-comments: one ${p.platform} post could not be read (${e instanceof GraphError ? "Meta error" : "error"})`);
      unreadable.push({ ad_id: p.adId, ad_name: p.adName, where: "read_failed", spend_7d: p.spend7d, comments: 0, link: null });
    }
  }
  return { activeAds: active.length, pausedAds: ads.length - active.length, posts, comments, readObjects, unreadable };
}

/** When Meta stops answering for this login (its 90-day data access), or null if it won't say. */
export async function accessEnds(token: string): Promise<string | null> {
  const id = process.env.META_OAUTH_APP_ID;
  const secret = process.env.META_OAUTH_CLIENT_SECRET;
  if (!id || !secret) return null;
  try {
    const r = await graph<{ data?: { data_access_expires_at?: number; expires_at?: number } }>("debug_token", `${id}|${secret}`, { input_token: token });
    const ends = [r.data?.data_access_expires_at, r.data?.expires_at].filter((n): n is number => !!n);
    return ends.length ? new Date(Math.min(...ends) * 1000).toISOString() : null;
  } catch {
    return null;
  }
}

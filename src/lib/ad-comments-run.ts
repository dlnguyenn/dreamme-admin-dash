/** One check: read, sort, save, and email Dan only if something new needs him. Server only. */
import { anthropicConfigured, callClaude, firstJson } from "./anthropic";
import {
  ACCESS_WARN_DAYS, SORT_BATCH, SORT_SYSTEM, answeredIds, buildAlert, draftFor, isTrivial, needsYou, newUnreadable,
  nextState, parseSorted, sortInput, type AdCommentRow, type ReadComment, type Sorted,
} from "./ad-comments";
import { accessEnds, collectAdComments, type Collected } from "./ad-comments-collect";
import { allRows, doneIds, lastCheck, markAlerted, saveCheck, upsertRows } from "./ad-comments-db";
import { resolveMeta } from "./meta-resolve";
import { sendOperationalAlert } from "./support/mailer";

const MODEL = "claude-sonnet-5-5";
export const DASH_URL = "https://dreamme-admin-dash.vercel.app/?tab=comments";

export async function sortComments(comments: readonly ReadComment[]): Promise<Map<string, Sorted>> {
  const out = new Map<string, Sorted>();
  const todo = comments.filter((c) => {
    if (!isTrivial(c.text)) return true;
    out.set(c.id, { category: "none", topic: "none", reason: "", draft: null });
    return false;
  });
  for (let i = 0; i < todo.length; i += SORT_BATCH) {
    const batch = todo.slice(i, i + SORT_BATCH);
    const text = await callClaude({ model: MODEL, system: SORT_SYSTEM, content: [{ type: "text", text: sortInput(batch) }], maxTokens: 8000 });
    for (const [id, v] of parseSorted(firstJson(text), batch.map((c) => c.id))) out.set(id, v);
  }
  return out;
}

/** Every row to write after a read. Pure, so the tests can walk a comment through its life. */
export function mergeRows(
  got: Pick<Collected, "posts" | "comments" | "readObjects">,
  prior: readonly AdCommentRow[],
  sorted: ReadonlyMap<string, Sorted>,
  nowIso: string,
): AdCommentRow[] {
  const now = Date.parse(nowIso);
  const before = new Map(prior.map((r) => [r.comment_id, r]));
  const posts = new Map(got.posts.map((p) => [p.objectId, p]));
  const answered = answeredIds(got.comments);
  const live = new Set(got.comments.map((c) => c.id));
  // The first check, or an ad that just came back, brings old comments: show them, don't email them.
  const firstRun = prior.length === 0;
  const old = (iso: string) => now - Date.parse(iso) > 14 * 86_400_000;
  const out: AdCommentRow[] = [];
  for (const c of got.comments) {
    const post = posts.get(c.objectId);
    const was = before.get(c.id);
    const s: Sorted | undefined = was && was.comment_text === c.text.slice(0, 2000)
      ? { category: was.category, topic: was.topic, reason: was.reason, draft: draftFor(was.category, was.topic, was.draft) }
      : sorted.get(c.id);
    if (c.ours || !post || !s) continue;
    const state = nextState(s.category, { hidden: c.hidden, answered: answered.has(c.id) }, was?.state);
    const needs = state === "open" && needsYou(s.category, c.createdAt, now);
    out.push({
      comment_id: c.id, platform: c.platform, object_id: c.objectId,
      ad_id: post.adId, ad_name: post.adName, ad_count: post.adCount, spend_7d: post.spend7d,
      comment_text: c.text.slice(0, 2000), commented_at: c.createdAt, link: c.link,
      ...s, state, needs_you: needs,
      alerted_at: was?.alerted_at ?? (needs && (firstRun || (!was && old(c.createdAt))) ? nowIso : null),
      done_at: was?.done_at ?? null, first_seen_at: was?.first_seen_at ?? nowIso, checked_at: nowIso,
    });
  }
  for (const r of prior) {
    if (live.has(r.comment_id) || r.state === "done") continue;
    // A post we failed to read says nothing about its comments: leave those rows alone.
    const state = !posts.has(r.object_id) ? "ad_off" : got.readObjects.has(r.object_id) ? "gone" : null;
    if (state && r.state !== state) out.push({ ...r, state, needs_you: false, checked_at: nowIso });
  }
  return out;
}

/** Comments whose text is new to us. */
export const toSort = (comments: readonly ReadComment[], prior: readonly AdCommentRow[]): ReadComment[] => {
  const known = new Map(prior.map((r) => [r.comment_id, r.comment_text]));
  return comments.filter((c) => !c.ours && !c.hidden && known.get(c.id) !== c.text.slice(0, 2000));
};

export interface RunResult {
  ok: boolean;
  dry: boolean;
  error?: string;
  stats: Record<string, number>;
  emailed: boolean;
}

export async function runAdCommentCheck(opts: { dry: boolean }): Promise<RunResult> {
  const nowIso = new Date().toISOString();
  // A dry run works before the table exists.
  const orDry = async <T>(p: Promise<T>, fallback: T) => (opts.dry ? p.catch(() => fallback) : p);
  const prevAny = await orDry(lastCheck(), null);
  const meta = await resolveMeta();
  const ends = meta ? await accessEnds(meta.token) : null;
  const alerted: string[] = [];
  let emailed = false;
  const warn = async (key: string, subject: string, bodyText: string) => {
    if (prevAny?.alerted.includes(key)) {
      alerted.push(key); // told already; stays marked until the problem clears
      return;
    }
    if (opts.dry) return;
    await sendOperationalAlert({ subject, bodyText });
    emailed = true;
    alerted.push(key);
  };

  let stats: Record<string, number> = {};
  let unreadable: Collected["unreadable"] = [];
  let error: string | null = null;
  try {
    if (!meta) throw new Error("Meta is not connected");
    if (!anthropicConfigured()) throw new Error("ANTHROPIC_API_KEY missing");
    const [got, prior, prevOk] = await Promise.all([collectAdComments(meta), orDry(allRows(), []), orDry(lastCheck(true), null)]);
    unreadable = got.unreadable;
    const fresh = toSort(got.comments, prior);
    const rows = mergeRows(got, prior, await sortComments(fresh), nowIso);
    const needs = rows.filter((r) => r.needs_you);
    const newOnes = needs.filter((r) => !r.alerted_at);
    const newHidden = newUnreadable(got.unreadable, prevOk?.unreadable ?? null);
    const failedPosts = got.unreadable.filter((u) => u.where === "read_failed").length;
    const knownIds = new Set(rows.map((r) => r.comment_id));
    stats = {
      active_ads: got.activeAds, paused_ads: got.pausedAds, posts: got.posts.length, posts_failed: failedPosts,
      comments: got.comments.length, sorted_now: fresh.length,
      unsorted: got.comments.filter((c) => !c.ours && !c.hidden && !knownIds.has(c.id)).length,
      needs_you: needs.length, new_needs_you: newOnes.length, unreadable_new: newHidden.length,
    };
    for (const r of rows) if (r.state === "open" || r.state === "answered") stats[`is_${r.category}`] = (stats[`is_${r.category}`] ?? 0) + 1;
    if (!opts.dry) {
      const done = await doneIds(nowIso); // he may have pressed a button while this ran
      await upsertRows(rows.filter((r) => r.state === "done" || !done.has(r.comment_id)));
      const mail = buildAlert(newOnes, newHidden, DASH_URL);
      if (mail) {
        await sendOperationalAlert(mail);
        emailed = true;
        await markAlerted(newOnes.map((r) => r.comment_id), nowIso);
      }
    }
    if (failedPosts > 0) error = `${failedPosts} of ${got.posts.length} posts could not be read`;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  if (error) {
    await warn("failed", "Ad comments could not be checked", `The daily check of comments on our ads did not finish, so a quiet list may not mean quiet ads.\n\n${error}\n\n${DASH_URL}\n\nYou get this once, not every day, until it works again.`).catch(() => {});
  }
  if (ends && Date.parse(ends) - Date.parse(nowIso) < ACCESS_WARN_DAYS * 86_400_000) {
    await warn("access", "Reconnect Meta on the dashboard this week", `Meta stops sharing comments and ad data with the dashboard on ${ends.slice(0, 10)}. Open Integrations and press Login with Facebook, keeping every permission ticked:\nhttps://dreamme-admin-dash.vercel.app/?tab=integrations`).catch(() => {});
  }
  if (!opts.dry) await saveCheck({ ran_at: nowIso, ok: !error, error, stats, unreadable, access_ends: ends, alerted });
  return { ok: !error, dry: opts.dry, ...(error ? { error } : {}), stats, emailed };
}

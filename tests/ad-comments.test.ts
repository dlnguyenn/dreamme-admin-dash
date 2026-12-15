import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  adCommentWhy, answeredIds, checkIsStale, buildAlert, draftFor, needsYou, newUnreadable, nextState, parseSorted, REPLIES, safeDraft,
  sortForDan, suggestedAction, type AdCommentRow, type AdPost, type Category, type ReadComment, type Sorted, type UnreadableAd,
} from "@/lib/ad-comments";
import { commentCounts, fromFb, fromIg, planReads, type AdRow } from "@/lib/ad-comments-collect";
import { mergeRows, toSort } from "@/lib/ad-comments-run";

// Every comment and ad name here is invented. Keep it that way: the repo is public.
const NOW = "2026-01-31T12:00:00.000Z";
const now = Date.parse(NOW);
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();

const comment = (p: Partial<ReadComment> & { id: string }): ReadComment => ({
  platform: "fb", objectId: "post1", threadId: p.id, text: `text ${p.id}`, createdAt: ago(1),
  ours: false, hidden: false, link: null, ...p,
});
const post = (p: Partial<AdPost> = {}): AdPost => ({
  objectId: "post1", platform: "fb", adId: "ad1", adName: "Example ad", adCount: 1, spend7d: 10, ...p,
});
const sorted = (category: Category, p: Partial<Sorted> = {}): Sorted => ({ category, topic: "none", reason: "why", draft: null, ...p });
const run = (comments: ReadComment[], prior: AdCommentRow[], s: Record<string, Sorted>, posts = [post()], read = ["post1"], at = NOW) =>
  mergeRows({ posts, comments, readObjects: new Set(read) }, prior, new Map(Object.entries(s)), at);

describe("needsYou", () => {
  it("keeps harmful comments however old, and lets old questions go", () => {
    for (const c of ["misleading", "spam", "abuse"] as const) expect(needsYou(c, ago(200), now)).toBe(true);
    expect(needsYou("question", ago(29), now)).toBe(true);
    expect(needsYou("question", ago(31), now)).toBe(false);
    expect(needsYou("complaint", ago(31), now)).toBe(false);
  });
  it("gives the price auto-replier a day first", () => {
    expect(needsYou("price", ago(0.5), now)).toBe(false);
    expect(needsYou("price", ago(2), now)).toBe(true);
    expect(needsYou("other_app", ago(0.5), now)).toBe(false);
    expect(needsYou("other_app", ago(2), now)).toBe(true);
  });
  it("never flags praise or chat", () => {
    expect(needsYou("positive", ago(0), now)).toBe(false);
    expect(needsYou("none", ago(0), now)).toBe(false);
  });
});

describe("suggestions", () => {
  it("hides misleading claims instead of answering them", () => {
    expect(suggestedAction("misleading")).toBe("hide");
    expect(draftFor("misleading", "medical", "Actually that is wrong")).toBeNull();
  });
  it("answers anything medical from the fixed text, never the model's", () => {
    expect(draftFor("question", "medical", "Try a lower dose")).toBe(REPLIES.medical);
    expect(draftFor("complaint", "medical", "Stop taking it")).toBe(REPLIES.medical);
  });
  it("drops model replies that turn medical, carry links or run long", () => {
    expect(safeDraft("Yes, you can scan food with a photo!")).toBe("Yes, you can scan food with a photo!");
    for (const bad of ["Take 5 mg weekly", "Ask about your dose", "It is safe for everyone", "See https://example.com", "Yes — it does", "x".repeat(241), "", null]) {
      expect(safeDraft(bad)).toBeNull();
    }
  });
  it("uses no long dashes or exclamation marks in the fixed replies", () => {
    for (const r of Object.values(REPLIES)) expect(r).not.toMatch(/[–—!]/);
  });
});

describe("answeredIds", () => {
  it("counts our later reply in the thread, not an earlier one", () => {
    const ids = answeredIds([
      comment({ id: "a", createdAt: ago(5) }),
      comment({ id: "ours", threadId: "a", ours: true, createdAt: ago(4) }),
      comment({ id: "late", threadId: "a", createdAt: ago(3) }),
      comment({ id: "b", createdAt: ago(5) }),
    ]);
    expect([...ids]).toEqual(["a"]);
  });
  it("follows a reply to a reply up to the top comment", () => {
    const ids = answeredIds([
      comment({ id: "a", createdAt: ago(5) }),
      comment({ id: "r", threadId: "a", createdAt: ago(4) }),
      comment({ id: "ours", threadId: "r", ours: true, createdAt: ago(3) }),
    ]);
    expect([...ids].sort()).toEqual(["a", "r"]);
  });
  it("does not treat our own top comment as a reply", () => {
    expect(answeredIds([comment({ id: "a" }), comment({ id: "o", ours: true, createdAt: ago(0) })]).size).toBe(0);
  });
});

it("nextState: done sticks, hidden closes, a reply closes all but spam and abuse", () => {
  expect(nextState("question", { hidden: true, answered: true }, "done")).toBe("done");
  expect(nextState("abuse", { hidden: true, answered: false })).toBe("hidden");
  expect(nextState("question", { hidden: false, answered: true })).toBe("answered");
  expect(nextState("misleading", { hidden: false, answered: true })).toBe("answered");
  expect(nextState("spam", { hidden: false, answered: true })).toBe("open");
});

it("sortForDan: questions and false claims on the biggest ads first, spam last", () => {
  const r = (id: string, category: Category, spend_7d: number) => ({ id, category, spend_7d, commented_at: NOW });
  expect(sortForDan([r("spam", "spam", 900), r("q-small", "question", 1), r("m-big", "misleading", 500), r("q-big", "question", 500), r("c", "complaint", 900)]).map((x) => x.id))
    .toEqual(["m-big", "q-big", "q-small", "c", "spam"]);
});

describe("parseSorted", () => {
  it("drops unknown ids, unknown categories and junk", () => {
    const m = parseSorted([{ id: "a", category: "spam", topic: "weird", reason: "Sells — things" }, { id: "x", category: "spam" }, { id: "b", category: "nope" }, 3], ["a", "b"]);
    expect([...m.keys()]).toEqual(["a"]);
    expect(m.get("a")).toEqual({ category: "spam", topic: "none", reason: "Sells, things", draft: null });
    expect(parseSorted("no", ["a"]).size).toBe(0);
  });
});

describe("mergeRows", () => {
  const first = run([comment({ id: "q" }), comment({ id: "chat" })], [], { q: sorted("question"), chat: sorted("none") });
  it("shows the first-run backlog without queueing an email", () => {
    expect(first.find((r) => r.comment_id === "q")).toMatchObject({ state: "open", needs_you: true, alerted_at: NOW });
    expect(first.find((r) => r.comment_id === "chat")).toMatchObject({ needs_you: false, alerted_at: null });
  });
  it("queues an email only for what is new after that", () => {
    const rows = run([comment({ id: "q" }), comment({ id: "q2" })], first, { q2: sorted("question") });
    expect(rows.filter((r) => r.needs_you && !r.alerted_at).map((r) => r.comment_id)).toEqual(["q2"]);
  });
  it("closes comments that were answered, hidden or removed on Meta", () => {
    const by = (rows: AdCommentRow[]) => rows.find((r) => r.comment_id === "q");
    expect(by(run([comment({ id: "q" }), comment({ id: "o", threadId: "q", ours: true, createdAt: ago(0) })], first, {}))).toMatchObject({ state: "answered", needs_you: false });
    expect(by(run([comment({ id: "q", hidden: true })], first, {}))).toMatchObject({ state: "hidden", needs_you: false });
    expect(by(run([], first, {}))).toMatchObject({ state: "gone", needs_you: false });
    expect(by(run([], first, {}, [post({ objectId: "other" })]))).toMatchObject({ state: "ad_off", needs_you: false });
  });
  it("lists old comments on a newly covered ad without an email, and emails recent ones", () => {
    const rows = run([comment({ id: "old", objectId: "p2", createdAt: ago(60) }), comment({ id: "new", objectId: "p2", createdAt: ago(2) })], first,
      { old: sorted("misleading"), new: sorted("misleading") }, [post(), post({ objectId: "p2" })], ["p2"]);
    expect(rows.map((r) => [r.comment_id, r.needs_you, !!r.alerted_at])).toEqual([["old", true, true], ["new", true, false]]);
  });
  it("leaves comments alone when their post could not be read", () => {
    expect(run([], first, {}, [post()], [])).toEqual([]);
  });
  it("keeps Dan's done", () => {
    const done = first.map((r) => ({ ...r, state: "done" as const, done_at: NOW }));
    expect(run([comment({ id: "q" })], done, {})[0]).toMatchObject({ state: "done", needs_you: false, done_at: NOW });
    expect(run([], done, {})).toEqual([]);
  });
  it("skips our own comments and any Claude did not sort, so they are retried", () => {
    expect(run([comment({ id: "o", ours: true }), comment({ id: "new" })], [], {})).toEqual([]);
  });
  it("refreshes an old stored reply", () => {
    const [old] = run([comment({ id: "p", createdAt: ago(2) })], [], { p: sorted("price", { draft: "old words" }) });
    expect(run([comment({ id: "p", createdAt: ago(2) })], [old], {})[0].draft).toBe(REPLIES.price);
  });
  it("sorts again only when the text changed", () => {
    expect(toSort([comment({ id: "q" }), comment({ id: "chat", text: "edited" }), comment({ id: "h", hidden: true })], first).map((c) => c.id)).toEqual(["chat"]);
  });
});

describe("planReads", () => {
  const ads: AdRow[] = [
    { id: "1", name: "Small", creative: { effective_object_story_id: "PAGE_9", effective_instagram_media_id: "m1" } },
    { id: "2", name: "Big", creative: { effective_object_story_id: "PAGE_9" } },
    { id: "3", name: "Creator", preview_shareable_link: "https://fb.me/x", creative: { effective_object_story_id: "OTHER_1", effective_instagram_media_id: "m3" } },
  ];
  const counts = commentCounts([
    { ad_id: "3", publisher_platform: "facebook", actions: [{ action_type: "comment", value: "2" }, { action_type: "like", value: "9" }] },
    { ad_id: "2", publisher_platform: "threads", actions: [{ action_type: "comment", value: "4" }] },
  ]);
  const { posts, unreadable } = planReads(ads, new Map([["1", 5], ["2", 50]]), counts, "PAGE");
  it("merges ads that share a post under the biggest one", () => {
    expect(posts.find((p) => p.objectId === "PAGE_9")).toEqual({ objectId: "PAGE_9", platform: "fb", adId: "2", adName: "Big", adCount: 2, spend7d: 55 });
    expect(posts.map((p) => p.objectId).sort()).toEqual(["PAGE_9", "m1", "m3"]);
  });
  it("lists creator posts and Threads with Meta's own count", () => {
    expect(unreadable.map((u) => [u.ad_id, u.where, u.comments])).toEqual([["2", "threads", 4], ["3", "creator_post", 2]]);
  });
});

it("reads Facebook and Instagram comments into one shape, without names", () => {
  expect(fromFb({ id: "c", message: "hi", created_time: "2026-01-01T00:00:00+0000", parent: { id: "p" }, from: { id: "PAGE" } }, "post", "PAGE"))
    .toEqual({ id: "c", platform: "fb", objectId: "post", threadId: "p", text: "hi", createdAt: "2026-01-01T00:00:00.000Z", ours: true, hidden: false, link: null });
  const ig = fromIg({ id: "c", text: "hi", timestamp: "2026-01-01T00:00:00+0000", username: "someone", replies: { data: [{ id: "r", timestamp: "2026-01-02T00:00:00+0000", username: "us" }] } }, "m", "us", "link");
  expect(ig.map((c) => [c.id, c.threadId, c.ours])).toEqual([["c", "c", false], ["r", "c", true]]);
  expect(JSON.stringify(ig)).not.toContain("someone");
});

it("checkIsStale: failed or over 36 hours, never-run is not", () => {
  const h = (hours: number, ok = true) => ({ ran_at: ago(hours / 24), ok });
  expect([checkIsStale(null, now), checkIsStale(h(1, false), now), checkIsStale(h(37), now), checkIsStale(h(35), now)]).toEqual([false, true, true, false]);
});

it("adCommentWhy: one sentence, with the auto-replier note only where it fits", () => {
  expect(adCommentWhy({ category: "question", reason: "asks if it works offline. " })).toBe("Asks if it works offline.");
  expect(adCommentWhy({ category: "spam", reason: "" })).toBe("Looks like spam.");
  expect(adCommentWhy({ category: "price", reason: "" })).toContain("The auto-replier didn't handle it");
});

describe("alerts", () => {
  const ad = (p: Partial<UnreadableAd> = {}): UnreadableAd => ({ ad_id: "1", ad_name: "Creator ad", where: "creator_post", spend_7d: 1, comments: 2, link: null, ...p });
  it("says nothing on a quiet day", () => expect(buildAlert([], [], "url")).toBeNull());
  it("lists what is new and says nothing was sent", () => {
    const [row] = run([comment({ id: "q", text: "Does it work offline?" })], [], { q: sorted("question") });
    const mail = buildAlert([row], [], "https://dash")!;
    expect(mail.subject).toContain("1 ad comment");
    expect(mail.bodyText).toContain("Does it work offline?");
    expect(mail.bodyText).toContain("https://dash");
  });
  it("suggests hiding false claims and warns that Instagram opens the post", () => {
    const [row] = run([comment({ id: "m", link: "https://ig" })], [], { m: sorted("misleading") });
    const body = buildAlert([{ ...row, platform: "ig" }], [], "url")!.bodyText;
    expect(body).toContain("Suggested: hide it, no reply");
    expect(body).toContain("https://ig (opens the post, not the comment)");
  });
  it("notices new comments it can't read, but not on the first check or a failed read", () => {
    expect(newUnreadable([ad()], null)).toEqual([]);
    expect(newUnreadable([ad()], [ad()])).toEqual([]);
    expect(newUnreadable([ad({ comments: 3 })], [ad()])).toHaveLength(1);
    expect(newUnreadable([ad({ where: "read_failed", comments: 9 })], [])).toEqual([]);
    // Not covered last time: only its recent comments count as new.
    expect(newUnreadable([ad({ comments: 40, recent: 0 })], [])).toEqual([]);
    expect(newUnreadable([ad({ comments: 40, recent: 1 })], [])).toHaveLength(1);
  });
});

it("has no way to write to Meta", () => {
  const src = readFileSync("src/lib/ad-comments-collect.ts", "utf8");
  expect(src).not.toMatch(/method:|"POST"|"DELETE"|is_hidden=|hide=/);
  for (const f of ["src/lib/ad-comments-run.ts", "src/lib/ad-comments-db.ts", "src/app/api/ad-comments/route.ts"]) {
    expect(readFileSync(f, "utf8")).not.toContain("graph.facebook.com");
  }
});

import { describe, expect, it } from "vitest";
import { buildView, columns, dailyGains, dayResults, firstDayViews, formatOf, formatResults, engagementRate, groupStats, parseInsights, parsePostInput, parseStatInput, perfWindow, sortPosts, toolOf, typicalViews, type OrganicPost, type OrganicStat } from "@/lib/organic-pipeline";
import { organicAnswer } from "@/lib/dad-mcp/organic-answer";

const NOW = Date.parse("2026-12-20T15:00:00Z");
const post = (o: Partial<OrganicPost>): OrganicPost => ({
  post_id: "p", source: "humanpost", platform: "facebook", account_id: "a1", account_name: "Page A", story: "s1", story_label: "Story one",
  video: "v", repost_of: null, first_line: "line", clip: null, media_url: null, thumbnail_url: null, status: "draft", caption: null,
  post_url: null, posted_at: null, created_at: "2026-12-11T00:00:00Z", updated_at: "2026-12-11T00:00:00Z", ...o,
});

describe("columns", () => {
  it("groups by account, accounts with most going out first, first telling before reposts", () => {
    const cols = columns([
      post({ post_id: "1", account_id: "a1", account_name: "A", video: "x-r2", repost_of: "x" }),
      post({ post_id: "2", account_id: "a1", account_name: "A", video: "x" }),
      post({ post_id: "3", account_id: "a2", account_name: "B" }),
      post({ post_id: "4", account_id: "a1", account_name: "A", status: "posted", posted_at: "2026-12-15T00:00:00Z" }),
    ]);
    expect(cols.map((c) => c.account_name)).toEqual(["A", "B"]);
    expect(cols[0].posts.map((p) => p.post_id)).toEqual(["2", "1", "4"]);
    expect(cols[0].counts).toEqual({ draft: 2, scheduled: 0, live: 1, stopped: 0 });
  });
});

describe("buildView lists", () => {
  it("puts every live post in the window's list and the rest under scheduled or drafts", () => {
    const v = buildView([
      post({ post_id: "1", account_name: "B", video: "x-r2", repost_of: "x" }),
      post({ post_id: "2", account_name: "B", video: "x" }),
      post({ post_id: "3", account_name: "A" }),
      post({ post_id: "4", status: "posted", posted_at: "2026-12-15T00:00:00Z" }),
      post({ post_id: "5", status: "posted", posted_at: "2026-12-19T00:00:00Z", source: "pamba" }),
      post({ post_id: "6", status: "posting" }),
      post({ post_id: "7", status: "cancelled" }),
    ], [], NOW);
    expect(v.windows.d14.live.map((p) => p.post_id)).toEqual(["5", "4"]); // no reading yet, still listed
    expect(v.columns.flatMap((c) => c.posts)).toHaveLength(6); // the sync script needs every tracked post
    expect(v.scheduled.map((p) => p.post_id)).toEqual(["6"]);
    expect(v.drafts.map((p) => p.post_id)).toEqual(["3", "2", "1"]);
  });
});

describe("post statistics", () => {
  const live = (id: string, views: number | null, likes = 0, o: Partial<OrganicPost> = {}) => ({
    p: post({ post_id: id, status: "posted", posted_at: "2026-12-18T12:00:00Z", ...o }),
    s: { post_id: id, day: "2026-12-19", views, likes: views == null ? null : likes, comments: 0, shares: 0 } as OrganicStat,
  });
  const rows = [
    live("hit", 800, 32, { platform: "tiktok", account_id: "t" }),
    live("tiny", 10, 1),
    live("mid", 100, 1),
    live("unread", null),
  ];
  const w = perfWindow(rows.map((r) => r.p), [...rows.map((r) => r.s), { post_id: "hit", day: "2026-12-18", views: 300, likes: 5, comments: 0, shares: 0 }], NOW, 14);

  it("leaves unread posts out of the rate and the typical post", () => {
    expect(engagementRate(w.live)).toBeCloseTo((34 / 910) * 100);
    expect(typicalViews(w.live)).toBe(100);
    expect(engagementRate(w.live.filter((p) => p.post_id === "unread"))).toBeNull();
    expect(typicalViews([])).toBeNull();
  });
  it("sorts by engagement with barely seen posts after the rest, unread last", () => {
    expect(sortPosts(w.live, "engagement").map((p) => p.post_id)).toEqual(["hit", "mid", "tiny", "unread"]);
    expect(sortPosts(w.live, "views").map((p) => p.post_id)).toEqual(["hit", "mid", "tiny", "unread"]);
  });
  it("groups by platform and keeps each post's readings in order", () => {
    expect(groupStats(w.live, "platform").map((g) => [g.key, g.posts, g.read, g.views])).toEqual([["tiktok", 1, 1, 800], ["facebook", 3, 2, 110]]);
    expect(w.live.find((p) => p.post_id === "hit")?.history).toEqual([{ day: "2026-12-18", views: 300 }, { day: "2026-12-19", views: 800 }]);
  });
});

describe("parseInsights", () => {
  it("keeps known fields, drops the rest, and needs a read day", () => {
    const r = parseInsights({ read_on: "2026-12-20", avg_watch_seconds: 6.2, retention: [{ second: 0, percent: 100 }, { second: "x" }], age: [{ label: "35-44", percent: 42 }], frames: ["big"] });
    expect(r).toMatchObject({ read_on: "2026-12-20", avg_watch_seconds: 6.2, skip_percent: null, retention: [{ second: 0, percent: 100 }], age: [{ label: "35-44", percent: 42 }] });
    expect(r).not.toHaveProperty("frames");
    expect(parseInsights({ avg_watch_seconds: 6 })).toBeNull();
    expect(parsePostInput({ post_id: "a", insights: {} })).toHaveProperty("error");
    expect(parsePostInput({ post_id: "a", status: "posted" })).toEqual({ row: { post_id: "a", status: "posted" } });
  });
});

describe("toolOf", () => {
  it("names the tool, including a DAD draft that was queued in Pamba", () => {
    expect(toolOf({ source: "pamba", notes: null })).toBe("Pamba");
    expect(toolOf({ source: "dad", notes: "Pamba post be869ed8" })).toBe("Pamba");
    expect(toolOf({ source: "humanpost", notes: null })).toBe("HumanPost");
    expect(toolOf({ source: "dad", notes: "Not in HumanPost" })).toBeNull();
  });
});

describe("dailyGains", () => {
  it("counts day-over-day gains, the first reading only on its posting day, and null with no reading", () => {
    const posts = [post({ post_id: "1", status: "posted", posted_at: "2026-12-18T10:00:00Z" }), post({ post_id: "2", status: "posted", posted_at: "2026-12-01T10:00:00Z" })];
    const stats: OrganicStat[] = [
      { post_id: "1", day: "2026-12-18", views: 100, likes: 0, comments: 0, shares: 0 },
      { post_id: "1", day: "2026-12-19", views: 250, likes: 0, comments: 0, shares: 0 },
      { post_id: "2", day: "2026-12-19", views: 5000, likes: 0, comments: 0, shares: 0 }, // first reading long after posting: not a gain
    ];
    const d = dailyGains(posts, stats, NOW, 4);
    expect(d).toEqual([
      { date: "2026-12-17", gained: null },
      { date: "2026-12-18", gained: 100 },
      { date: "2026-12-19", gained: 150 },
      { date: "2026-12-20", gained: null },
    ]);
  });
});

describe("dailyGains, first read the morning after", () => {
  it("counts the first reading of a post that went up the evening before", () => {
    const posts = [post({ post_id: "1", status: "posted", posted_at: "2026-12-18T23:39:00Z" })];
    const d = dailyGains(posts, [{ post_id: "1", day: "2026-12-19", views: 500, likes: 0, comments: 0, shares: 0 }], NOW, 3);
    expect(d.map((x) => x.gained)).toEqual([null, 500, null]);
  });
});

describe("perfWindow", () => {
  it("totals only posts live in the window, from each post's latest reading, grouped by story", () => {
    const posts = [
      post({ post_id: "1", status: "posted", posted_at: "2026-12-18T10:00:00Z" }),
      post({ post_id: "2", status: "posted", posted_at: "2026-12-19T10:00:00Z", repost_of: "v" }),
      post({ post_id: "3", status: "posted", posted_at: "2026-11-01T10:00:00Z" }),
      post({ post_id: "4", status: "draft" }),
    ];
    const stats: OrganicStat[] = [
      { post_id: "1", day: "2026-12-18", views: 100, likes: 1, comments: 0, shares: 0 },
      { post_id: "1", day: "2026-12-19", views: 300, likes: 4, comments: 2, shares: 1 },
      { post_id: "2", day: "2026-12-19", views: 50, likes: 0, comments: 0, shares: 0 },
    ];
    const w = perfWindow(posts, stats, NOW, 14);
    expect(w.posted).toBe(2);
    expect(w.views).toBe(350);
    expect(w.likes).toBe(4);
    expect(w.stories).toHaveLength(1);
    expect(w.stories[0].posts.map((p) => p.post_id)).toEqual(["1", "2"]);
  });

  it("is empty, not zero-filled, before anything posts", () => {
    const v = buildView([post({ post_id: "1" })], [], NOW);
    expect(v.windows.d14.posted).toBe(0);
    expect(v.windows.d14.daily.every((d) => d.gained == null)).toBe(true);
    expect(v.lastRead).toBeNull();
    expect(v.totals.draft).toBe(1);
  });
});

describe("organic_pipeline_videos answer", () => {
  const posts = [
    post({ post_id: "1", account_name: "Page A", full_text: "line\nrest", hold_reason: "Practice only" }),
    post({ post_id: "2", account_name: "Page B" }),
    post({ post_id: "3", account_name: "Page A", status: "posted" }),
  ];

  it("gives drafts by default, with the whole text and the hold reason", () => {
    const a = organicAnswer(posts, {});
    expect(a.videos.map((v) => v.post_id)).toEqual(["1", "2"]);
    expect(a.videos[0]).toMatchObject({ full_text: "line\nrest", do_not_post: "Practice only" });
    expect(a.on_hold).toBe(1);
  });

  it("reads a row without the new columns as null, and filters by account and stage", () => {
    expect(organicAnswer(posts, { account: "page b" }).videos).toMatchObject([{ post_id: "2", full_text: null, notes: null, do_not_post: null }]);
    expect(organicAnswer(posts, { account: "page a", stage: "all" }).matched).toBe(2);
    expect(organicAnswer(posts, { account: "nobody" }).note).toBeTruthy();
  });

  it("stores the text, notes and hold reason it is sent", () => {
    const row = { post_id: "d1", full_text: "a\n\nb", notes: "n", hold_reason: "h" };
    expect(parsePostInput(row)).toEqual({ row });
  });
});

describe("input checks", () => {
  it("keeps only known keys and refuses bad status or links", () => {
    const ok = parsePostInput({ post_id: "api_1", status: "draft", account_name: " Page ", junk: "x" });
    expect(ok).toEqual({ row: { post_id: "api_1", status: "draft", account_name: "Page" } });
    expect(parsePostInput({ post_id: "api_1", status: "live" })).toHaveProperty("error");
    expect(parsePostInput({ post_id: "api_1", media_url: "http://x" })).toHaveProperty("error");
    expect(parseStatInput({ post_id: "api_1", day: "2026-12-20", views: 12.4, likes: -1 })).toEqual({
      row: { post_id: "api_1", day: "2026-12-20", views: 12, likes: null, comments: null, shares: null },
    });
  });
});

describe("which posts won a day", () => {
  const live = (id: string, posted_at: string, o: Partial<OrganicPost> = {}) => post({ post_id: id, status: "posted", posted_at, platform: "tiktok", ...o });
  const read = (post_id: string, day: string, views: number): OrganicStat => ({ post_id, day, views, likes: 0, comments: 0, shares: 0 });
  const posts = [
    live("old", "2026-12-15T12:00:00Z", { story_label: "Ask: a" }),
    live("new", "2026-12-19T02:00:00Z", { story_label: "Ask: b" }),
    live("tonight", "2026-12-20T02:00:00Z", { story_label: "Ask: c" }),
    live("dark", "2026-12-17T12:00:00Z", { platform: "facebook" }),
    live("later", "2026-12-20T02:00:00Z", { platform: "facebook" }),
  ];
  const stats = [read("old", "2026-12-16", 50), read("old", "2026-12-18", 100), read("old", "2026-12-19", 140), read("old", "2026-12-20", 141), read("new", "2026-12-19", 300), read("new", "2026-12-20", 310), read("tonight", "2026-12-20", 90)];

  it("starts at the last finished day, not today's part-day reading", () => {
    const [d] = dayResults(posts, stats, 14);
    expect(d).toEqual({
      date: "2026-12-19",
      gained: 340,
      posts: [{ post_id: "new", gained: 300, total: 300, isNew: true }, { post_id: "old", gained: 40, total: 140, isNew: false }],
      unread: { facebook: 1 },
    });
  });
  it("adds up to the chart, and skips days with nothing to compare", () => {
    const days = dayResults(posts, stats, 14);
    const chart = new Map(dailyGains(posts, stats, NOW, 14).map((d) => [d.date, d.gained]));
    for (const d of days) expect(d.gained).toBe(chart.get(d.date));
    expect(days.map((d) => d.date)).toEqual(["2026-12-19", "2026-12-16"]);
    expect(dayResults(posts, [], 14)).toEqual([]);
  });
  it("reads a post about a day after it went up, never from an unfinished day", () => {
    const r = new Map([["2026-12-18", 10], ["2026-12-19", 80], ["2026-12-20", 90]]);
    expect(firstDayViews(live("x", "2026-12-18T23:00:00Z"), r, "2026-12-20")).toBe(80);
    expect(firstDayViews(live("x", "2026-12-18T02:00:00Z"), r, "2026-12-20")).toBe(10);
    expect(firstDayViews(live("x", "2026-12-20T02:00:00Z"), r, "2026-12-20")).toBeNull();
  });
  it("takes the format from the label, unless the label starts with the account's name", () => {
    expect(formatOf({ story_label: "Ask: hair", account_name: "Page A" })).toBe("Ask");
    expect(formatOf({ story_label: "Jo: the sister story", account_name: "Jo's Page" })).toBeNull();
    expect(formatOf({ story_label: "Easy list", account_name: "Page A" })).toBeNull();
  });
  it("compares formats by first day, only where most posts are read", () => {
    const fb = ["f1", "f2", "f3"].map((id) => live(id, "2026-12-16T02:00:00Z", { platform: "facebook", story_label: "Ask: d" }));
    expect(formatResults([...posts, ...fb], [...stats, read("f1", "2026-12-16", 1)])).toEqual([{ platform: "tiktok", formats: [{ format: "Ask", posts: 2, typical: 175, best: { post_id: "new", views: 300 } }] }]);
  });
});

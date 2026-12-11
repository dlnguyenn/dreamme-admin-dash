import { describe, expect, it } from "vitest";
import { buildView, columns, dailyGains, parsePostInput, parseStatInput, perfWindow, type OrganicPost, type OrganicStat } from "@/lib/organic-pipeline";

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

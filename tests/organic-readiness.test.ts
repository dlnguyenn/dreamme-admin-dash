import { describe, expect, it } from "vitest";
import { accountReadiness } from "@/lib/organic-readiness";
import type { OrganicPost } from "@/lib/organic-pipeline";

const NOW = Date.parse("2026-12-20T18:00:00Z"); // 1 PM in New York
let n = 0;
const post = (o: Partial<OrganicPost>): OrganicPost =>
  ({ post_id: `p${n++}`, source: "humanpost", platform: "facebook", account_id: "a", account_name: "A", status: "queued", posted_at: null, hold_reason: null, notes: null, scheduled_for: null, queued_at: null, ...o }) as OrganicPost;
const one = (...posts: Partial<OrganicPost>[]) => accountReadiness(posts.map(post), NOW)[0];
const strip = (r: ReturnType<typeof one>) => r.days.map((d) => d.state[0]).join("");

describe("accountReadiness", () => {
  it("an account with only old posts is empty", () => {
    const r = one({ status: "posted", posted_at: "2026-12-18T20:00:00Z" });
    expect([r.state, r.through, strip(r)]).toEqual(["empty", null, "eeeeeee"]);
  });
  it("posted today but nothing after is still empty ahead", () => {
    const r = one({ status: "posted", posted_at: "2026-12-20T15:00:00Z" });
    expect([r.state, r.through, strip(r)]).toEqual(["empty", "2026-12-20", "peeeeee"]);
  });
  it("uses New York days: 10 PM on the 19th is not today", () => {
    expect(strip(one({ status: "posted", posted_at: "2026-12-20T03:00:00Z" }))).toBe("eeeeeee");
  });
  it("booked posts land on their day, and a hole tomorrow is a gap", () => {
    const r = one({ scheduled_for: "2026-12-20T22:30:00Z" }, { scheduled_for: "2026-12-22T22:30:00Z" });
    expect([r.state, strip(r)]).toEqual(["gap", "bebeeee"]);
  });
  it("posts with no time fill one open day each", () => {
    const q = "2026-12-20T16:00:00Z";
    const r = one({ queued_at: q }, { queued_at: q }, { status: "posted", posted_at: "2026-12-20T15:00:00Z" });
    expect([r.state, r.through, strip(r)]).toEqual(["ready", "2026-12-22", "pqqeeee"]);
  });
  it("a post stuck in the queue is late and covers nothing", () => {
    const r = one({ status: "queued", queued_at: "2026-12-18T01:21:00Z" });
    expect([r.state, r.late, r.late_since, strip(r)]).toEqual(["late", 1, "2026-12-18T01:21:00Z", "eeeeeee"]);
  });
  it("an old post on posting is unconfirmed, not stuck, and covers nothing", () => {
    const old = { status: "posting", queued_at: "2026-12-18T01:21:00Z" } as const;
    const r = one(old, old);
    expect([r.state, r.late, r.late_since, r.unconfirmed, strip(r)]).toEqual(["late", 0, null, 2, "eeeeeee"]);
    const mixed = one(old, { status: "queued", queued_at: "2026-12-18T02:00:00Z" });
    expect([mixed.late, mixed.unconfirmed]).toEqual([1, 1]);
  });
  it("a booked time that passed hours ago is late; one that just passed is not", () => {
    expect(one({ scheduled_for: "2026-12-20T13:00:00Z" }).state).toBe("late");
    expect(strip(one({ scheduled_for: "2026-12-20T17:30:00Z" }))).toBe("beeeeee");
  });
  it("counts usable drafts, skips stopped posts, and puts empty accounts first", () => {
    const rows = accountReadiness([
      post({ account_id: "ok", account_name: "Ok", scheduled_for: "2026-12-20T22:00:00Z" }),
      post({ account_id: "ok", account_name: "Ok", scheduled_for: "2026-12-21T22:00:00Z" }),
      post({ account_id: "none", account_name: "None", status: "draft" }),
      post({ account_id: "none", account_name: "None", status: "draft", hold_reason: "no" }),
      post({ account_id: "gone", status: "cancelled" }),
    ], NOW);
    expect(rows.map((r) => [r.account_id, r.state, r.drafts])).toEqual([["none", "empty", 1], ["ok", "ready", 0]]);
  });
});

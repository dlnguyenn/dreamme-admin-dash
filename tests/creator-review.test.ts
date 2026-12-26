import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkDecision, checkTable, editQueue, isTabled, isToReview, needsEdit, noCopyText, parseEditNote, reviewQueue, reviewState, SOURCE_DECISIONS, teamOf, versionLabel, withDecisions, type Submission } from "@/lib/creator-review";
import { resolveTabLink } from "@/lib/creator-tabs";
import { teamGroup, type TeamMember } from "@/lib/creator-team";

const NOW = Date.parse("2026-01-10T12:00:00Z");
const sub = (p: Partial<Submission>): Submission => ({
  source: "trybe", submission_id: "s1", member_id: "c1", team: "paid", creator_name: "Test Creator", campaign: null,
  title: null, creator_note: null, status: "pending", version: null, revises_id: null, submitted_at: "2026-01-08T12:00:00Z",
  video_url: "https://example.com/v.mp4", poster_url: null, trimmed: false, transcript: null, review_url: null,
  decision: null, decision_note: null, decided_at: null, sent_at: null, send_error: null, tabled_until: null, loaded_at: "2026-01-10T08:00:00Z", ...p,
});
const member = (p: Partial<TeamMember>): TeamMember => ({
  source: "trybe", member_id: "c1", team: "paid", name: "Test Creator", campaign: null, pipeline_id: null,
  call_at: "2026-01-05T15:00:00Z", signed_at: "2026-01-05T16:00:00Z", on_team: true, pipeline_stage: null,
  pending: 2, approved: 1, revisions: 0, rejected: 0, oldest_pending_at: "2026-01-08T12:00:00Z", last_upload_at: null,
  videos_30d: null, posts_30d: null, last_post_at: null, review_url: null, note: null, waiting_on: null,
  loaded_at: "2026-01-10T08:00:00Z", ...p,
});

describe("reviewState", () => {
  it("walks a video from the queue to sent", () => {
    expect(reviewState(sub({}))).toBe("to_review");
    expect(reviewState(sub({ decision: "approve", decided_at: "2026-01-10T09:00:00Z" }))).toBe("to_send");
    expect(reviewState(sub({ decision: "approve", send_error: "brand_required" }))).toBe("send_failed");
    expect(reviewState(sub({ decision: "approve", sent_at: "2026-01-10T10:00:00Z", status: "approved" }))).toBe("sent");
  });
  it("closes a video reviewed on the platform itself", () => {
    expect(reviewState(sub({ status: "approved" }))).toBe("closed");
  });
});

describe("checkDecision", () => {
  it("needs a note to request changes, since the creator reads it", () => {
    expect(checkDecision(sub({}), "revise", "  ")).toMatch(/Write what to change/);
    expect(checkDecision(sub({}), "revise", "Say the app name in the first line")).toBeNull();
    expect(checkDecision(sub({}), "approve", null)).toBeNull();
  });
  it("allows reject on every platform, Kora included", () => {
    for (const source of ["sideshift", "trybe", "kora"] as const) {
      expect(SOURCE_DECISIONS[source]).toContain("reject");
      expect(checkDecision(sub({ source }), "reject", null)).toBeNull();
    }
  });
  it("can't change or undo once sent, or once the platform moved on", () => {
    expect(checkDecision(sub({ sent_at: "2026-01-10T10:00:00Z" }), null, null)).toMatch(/Already sent/);
    expect(checkDecision(sub({ status: "approved" }), "approve", null)).toMatch(/already reviewed/);
    expect(checkDecision(sub({ decision: "approve" }), null, null)).toBeNull();
  });
});

describe("reviewQueue", () => {
  it("puts the longest wait first and keeps two weeks of history", () => {
    const q = reviewQueue([
      sub({ submission_id: "new", submitted_at: "2026-01-09T12:00:00Z" }),
      sub({ submission_id: "old", submitted_at: "2026-01-02T12:00:00Z" }),
      sub({ submission_id: "decided", decision: "revise", decision_note: "x", decided_at: "2026-01-10T09:00:00Z" }),
      sub({ submission_id: "recent", status: "approved", submitted_at: "2026-01-05T12:00:00Z" }),
      sub({ submission_id: "ancient", status: "approved", submitted_at: "2025-11-01T12:00:00Z" }),
    ], NOW);
    expect(q.to_review.map((s) => s.submission_id)).toEqual(["old", "new"]);
    expect(q.to_send.map((s) => s.submission_id)).toEqual(["decided"]);
    expect(q.done.map((s) => s.submission_id)).toEqual(["recent"]);
  });
});

describe("withDecisions", () => {
  it("moves a decided video out of the Team's to-review count before the next refresh", () => {
    const [m] = withDecisions([member({ pending: 1, approved: 1 })], [sub({ decision: "approve", decided_at: "2026-01-10T09:00:00Z" })]);
    expect(m.pending).toBe(0);
    expect(m.approved).toBe(2);
    expect(teamGroup(m, NOW)).toBe("up");
  });
  it("sends a creator with changes asked to 'waiting on them'", () => {
    const [m] = withDecisions([member({ pending: 1, approved: 0 })], [sub({ decision: "revise", decision_note: "x" })]);
    expect(teamGroup(m, NOW)).toBe("them");
  });
  it("leaves other creators, undecided videos and missing counts alone", () => {
    const members = [member({ member_id: "other" }), member({ pending: null })];
    const out = withDecisions(members, [sub({ decision: "approve" }), sub({ submission_id: "s2" })]);
    expect(out[0]).toEqual(members[0]);
    expect(out[1].pending).toBeNull();
  });
  it("never counts below zero when the two reads disagree", () => {
    const [m] = withDecisions([member({ pending: 1 })], [sub({ decision: "approve" }), sub({ submission_id: "s2", decision: "approve" })]);
    expect(m.pending).toBe(0);
  });
});

describe("versionLabel", () => {
  it("names re-sends only", () => {
    expect(versionLabel(sub({}))).toBeNull();
    expect(versionLabel(sub({ version: 2 }))).toBe("Version 2");
    expect(versionLabel(sub({ revises_id: "s0" }))).toBe("New version");
  });
});

describe("resolveTabLink", () => {
  it("sends old Creators links to the database inside the Pipeline", () => {
    expect(resolveTabLink("creator-leads", null)).toEqual({ tab: "creator-pipeline", view: "database" });
  });
  it("sends the Pipeline's old Team view to the sidebar Creators tab", () => {
    expect(resolveTabLink("creator-pipeline", "team")).toEqual({ tab: "creators", view: "team" });
  });
  it("keeps known views and drops unknown ones", () => {
    expect(resolveTabLink("creators", "review")).toEqual({ tab: "creators", view: "review" });
    expect(resolveTabLink("creators", "edit")).toEqual({ tab: "creators", view: "edit" });
    expect(resolveTabLink("creators", "bogus")).toEqual({ tab: "creators", view: null });
    expect(resolveTabLink("creator-pipeline", "inbox")).toEqual({ tab: "creator-pipeline", view: "inbox" });
    expect(resolveTabLink("overview", "team")).toEqual({ tab: "overview", view: null });
    expect(resolveTabLink(null, "team")).toEqual({ tab: null, view: null });
  });
});

describe("noCopyText", () => {
  it("tells Dan when a waiting video will show up", () => {
    const t = noCopyText({ source: "kora", status: "pending" }, "Kora");
    expect(t).toContain("within the hour");
    expect(t).toContain("watch it on Kora");
    expect(t).not.toMatch(/No copy saved yet/);
  });
  it("sends decided videos to the platform", () => {
    expect(noCopyText({ source: "sideshift", status: "approved" }, "Sideshift")).toMatch(/^Watch this one on Sideshift\./);
  });
});

describe("needs edit", () => {
  const at = "2026-01-10T11:00:00Z";
  it("stands until it is taken off, whatever the decision", () => {
    expect(needsEdit(sub({}))).toBe(false);
    expect(needsEdit(sub({ needs_edit_at: at }))).toBe(true);
    expect(needsEdit(sub({ needs_edit_at: at, decision: "approve", sent_at: at }))).toBe(true);
  });
  it("drops off when the creator uploads a new version", () => {
    expect(needsEdit(sub({ needs_edit_at: at, needs_edit_version: 1, version: 1 }))).toBe(true);
    expect(needsEdit(sub({ needs_edit_at: at, needs_edit_version: 1, version: 2 }))).toBe(false);
  });
  it("moves the video from To review to Needs edit, and back when the mark comes off", () => {
    const s = sub({ needs_edit_at: at });
    expect(isToReview(s, NOW)).toBe(false);
    expect(reviewQueue([s], NOW).to_review).toHaveLength(0);
    expect(reviewQueue([s], NOW).tabled).toHaveLength(0);
    expect(editQueue([s])).toEqual([s]);
    const off = sub({});
    expect(reviewQueue([off], NOW).to_review).toHaveLength(1);
    expect(editQueue([off])).toHaveLength(0);
  });
  it("puts a new version of a marked video back in To review", () => {
    const s = sub({ needs_edit_at: at, needs_edit_version: 1, version: 2 });
    expect(reviewQueue([s], NOW).to_review).toHaveLength(1);
    expect(editQueue([s])).toHaveLength(0);
  });
  it("keeps decided videos on the edit list, last marked first, and still sends their decision", () => {
    const old = sub({ submission_id: "old", needs_edit_at: "2026-01-09T11:00:00Z", decision: "approve", decided_at: at });
    const recent = sub({ submission_id: "recent", needs_edit_at: at });
    expect(editQueue([old, recent]).map((x) => x.submission_id)).toEqual(["recent", "old"]);
    expect(reviewQueue([old], NOW).to_send).toHaveLength(1);
  });
  it("loads a marked video however old it is, and counts the sidebar with the mark", () => {
    const db = readFileSync("src/lib/creator-review-db.ts", "utf8");
    expect(db).toContain("needs_edit_at.not.is.null");
    expect(db).toMatch(/select=status[^"]*version,needs_edit_at,needs_edit_version/);
  });
  it("never reaches the decision code, and only Dan's account can change it", () => {
    const route = readFileSync("src/app/api/creator-submissions/route.ts", "utf8");
    expect(route.indexOf('"needs_edit" in b')).toBeLessThan(route.indexOf("await decide("));
    expect(route).toContain('raterFor(requestAccount(req)?.role) !== "dan"');
  });
});

describe("edit note for one video", () => {
  it("trims, clears on empty, and refuses the wrong type or length", () => {
    expect(parseEditNote("  shorter  ")).toEqual({ note: "shorter" });
    expect(parseEditNote("   ")).toEqual({ note: null });
    expect(parseEditNote(null)).toEqual({ note: null });
    expect(parseEditNote(5)).toHaveProperty("error");
    expect(parseEditNote("x".repeat(2001))).toHaveProperty("error");
  });
  it("is handled before the decision, so a note can never read as Undo", () => {
    const route = readFileSync("src/app/api/creator-submissions/route.ts", "utf8");
    expect(route.indexOf('"edit_note" in b')).toBeGreaterThan(0);
    expect(route.indexOf('"edit_note" in b')).toBeLessThan(route.indexOf("await decide("));
  });
});

describe("tabling", () => {
  const later = new Date(NOW + 5 * 3_600_000).toISOString();
  it("moves a tabled video out of To review and back once the time passes", () => {
    const s = sub({ tabled_until: later });
    expect(reviewQueue([s], NOW).to_review).toHaveLength(0);
    expect(reviewQueue([s], NOW).tabled).toHaveLength(1);
    const back = reviewQueue([s], Date.parse(later) + 1);
    expect(back.tabled).toHaveLength(0);
    expect(back.to_review).toHaveLength(1);
  });
  it("counts for the sidebar only what waits on a review now", () => {
    expect(isToReview(sub({}), NOW)).toBe(true);
    expect(isToReview(sub({ tabled_until: later }), NOW)).toBe(false);
    expect(isToReview(sub({ decision: "approve" }), NOW)).toBe(false);
    expect(isToReview(sub({ decision: "approve", send_error: "x" }), NOW)).toBe(false);
    expect(isToReview(sub({ status: "approved" }), NOW)).toBe(false);
  });
  it("reads a row from before the migration as not tabled", () => {
    const s = sub({});
    delete (s as Partial<Submission>).tabled_until;
    expect(isTabled(s, NOW)).toBe(false);
    expect(reviewQueue([s], NOW).to_review).toHaveLength(1);
  });
  it("lets a decision or a platform review win over a table", () => {
    const q = reviewQueue([
      sub({ submission_id: "a", tabled_until: later, decision: "approve", decided_at: "2026-01-10T11:00:00Z" }),
      sub({ submission_id: "b", tabled_until: later, status: "approved" }),
    ], NOW);
    expect(q.tabled).toHaveLength(0);
    expect(q.to_send.map((x) => x.submission_id)).toEqual(["a"]);
    expect(q.done.map((x) => x.submission_id)).toEqual(["b"]);
  });
  it("puts the soonest back first", () => {
    const q = reviewQueue([
      sub({ submission_id: "late", tabled_until: new Date(NOW + 20 * 3_600_000).toISOString() }),
      sub({ submission_id: "soon", tabled_until: later }),
    ], NOW);
    expect(q.tabled.map((x) => x.submission_id)).toEqual(["soon", "late"]);
  });
  it("only tables videos still waiting on Dan", () => {
    expect(checkTable(sub({}))).toBeNull();
    expect(checkTable(sub({ decision: "approve" }))).toMatch(/Undo first/);
    expect(checkTable(sub({ status: "rejected" }))).toMatch(/already reviewed/);
  });
});

describe("teamOf", () => {
  it("reads the campaign name first, so empty and stale team fields still sort right", () => {
    expect(teamOf(sub({ team: null, campaign: "DreamMe UGC - GLP1 App" }))).toBe("ugc");
    expect(teamOf(sub({ team: "paid", campaign: "DreamMe UGC - GLP1 App" }))).toBe("ugc");
    expect(teamOf(sub({ team: null, campaign: "DreamMe Ad Creators" }))).toBe("paid");
    expect(teamOf(sub({ team: null, campaign: "DreamMe Paid Ads (Invited Creators)" }))).toBe("paid");
    expect(teamOf(sub({ team: null, campaign: "DreamMe Ad Campaign" }))).toBe("paid");
  });
  it("falls back to the team field, and says nothing when neither knows", () => {
    expect(teamOf(sub({ team: "ugc", campaign: null }))).toBe("ugc");
    expect(teamOf(sub({ team: null, campaign: null }))).toBeNull();
    expect(teamOf(sub({ team: null, campaign: "Holiday push" }))).toBeNull();
  });
});

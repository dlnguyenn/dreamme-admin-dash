import { describe, expect, it } from "vitest";
import type { InboxCheck } from "@/lib/creator-inbox";
import { afterClear, creatorNeeds, needsFreshness, type NeedInput, type NeedRow, type NeedThread } from "@/lib/creator-needs";
import type { Submission } from "@/lib/creator-review";
import type { TeamMember } from "@/lib/creator-team";
import { age, creatorsNeedsMeAnswer, type NeedsFilter } from "@/lib/dad-mcp/creator-needs-answer";

// Invented people and messages only: the repo is public.
const NOW = Date.parse("2026-01-20T12:00:00Z");
const d = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

const chat = (p: Partial<NeedThread> = {}): NeedThread => ({
  source: "sideshift", thread_id: "t1", member_id: "m1", name: "Ana Testa", last_at: d(1), last_from: "us", last_text: "Great, thanks!", url: "https://example.com/t1",
  done_at: null, creator_at: d(5), us_at: d(1), offer_at: null, accepted_at: null, brief_at: null, contract_step: null, snoozed_until: null, snoozed_at: null, ...p,
});
const theirs = (at: string, p: Partial<NeedThread> = {}) => chat({ last_from: "creator", last_at: at, creator_at: at, last_text: "Hello?", ...p });
const member = (p: Partial<TeamMember> = {}): TeamMember => ({
  source: "sideshift", member_id: "m1", team: "paid", name: "Ana Testa", campaign: null, pipeline_id: null, call_at: d(9), signed_at: d(8), on_team: true, pipeline_stage: "signed",
  pending: 0, approved: 0, revisions: 0, rejected: 0, oldest_pending_at: null, last_upload_at: null, videos_30d: null, posts_30d: null, last_post_at: null,
  review_url: null, note: null, waiting_on: null, loaded_at: d(0), ...p,
});
const sub = (p: Partial<Submission> = {}): Submission => ({
  source: "sideshift", submission_id: "s1", member_id: "m1", team: "paid", creator_name: "Ana Testa", campaign: null, title: "Take 1", creator_note: null, status: "pending", version: 1,
  revises_id: null, submitted_at: d(1), video_url: null, poster_url: null, trimmed: false, transcript: null, review_url: null, decision: null, decision_note: null, decided_at: null,
  sent_at: null, send_error: null, tabled_until: null, loaded_at: d(0), ...p,
});
const list = (p: Partial<NeedInput>) => creatorNeeds({ threads: [], subs: [], members: [], marks: [], pipeline: [], ...p }, NOW);
const one = (p: Partial<NeedInput>): NeedRow => {
  const rows = list(p);
  expect(rows).toHaveLength(1);
  return rows[0];
};
const kinds = (r: NeedRow) => r.reasons.map((x) => x.status);

describe("creatorNeeds", () => {
  it("gives the highest status and keeps every reason", () => {
    const r = one({ threads: [theirs(d(1))], subs: [sub()], members: [member({ pending: 1 })] });
    expect(r.status).toBe("review");
    expect(kinds(r)).toEqual(["review", "reply"]);
    expect(r.pending_videos).toHaveLength(1);
  });

  it("joins by platform and id, never by name", () => {
    expect(list({ threads: [chat(), chat({ thread_id: "t2", member_id: "m2" }), chat({ source: "trybe", thread_id: "t3" })] })).toHaveLength(3);
    expect(one({ threads: [chat({ name: "Ana T." })], members: [member()] }).contract).toBe("active");
  });

  it("works before a chat has a member id", () => {
    expect(one({ threads: [theirs(d(1), { member_id: null })] })).toMatchObject({ status: "reply", member_id: null });
  });

  it("respects Tabled and Done", () => {
    expect(one({ subs: [sub({ tabled_until: new Date(NOW + 3_600_000).toISOString() })] }).status).toBe("their_turn");
    // In Needs edit: nothing to review, but the creator still has no answer from us.
    const marked = one({ subs: [sub({ needs_edit_at: d(0.1) })] });
    expect(marked.status).toBe("do");
    expect(marked.reasons[0].text).toMatch(/in Needs edit, no answer sent yet/);
    const at = d(1);
    expect(one({ threads: [theirs(at, { done_at: at })] }).status).toBe("their_turn");
    expect(one({ threads: [theirs(d(0.5), { done_at: at })] }).status).toBe("reply");
  });

  it("treats two chats with one person as one conversation", () => {
    const answered = [theirs(d(3)), chat({ thread_id: "t2", last_at: d(1) })];
    expect(one({ threads: answered }).status).toBe("their_turn");
  });

  it("flags a video the queue hasn't picked up, but not one decided since the team list was read", () => {
    expect(one({ members: [member({ pending: 1 })] }).status).toBe("review");
    const read = member({ pending: 1, loaded_at: d(0.2) });
    expect(one({ members: [read], subs: [sub({ status: "approved", decision: "approve", decided_at: d(0.1), sent_at: d(0.1), loaded_at: d(0.1) })] }).status).toBe("their_turn");
  });

  describe("do something", () => {
    it("a contract waiting on us, but only once we moved them forward", () => {
      expect(one({ threads: [chat({ contract_step: "us", brief_at: d(1) })] })).toMatchObject({ status: "do", contract: "waiting_on_us" });
      expect(one({ threads: [chat({ contract_step: "us" })] }).status).toBe("their_turn"); // every applicant has one
      const yes = member({ signed_at: null, on_team: false, pipeline_stage: "yes" });
      expect(one({ threads: [chat({ contract_step: "us" })], members: [yes] }).reasons[0].text).toContain("Call was set for 9 days ago. If it happened");
      expect(one({ threads: [chat({ contract_step: "us" })], members: [{ ...yes, waiting_on: "them" }] }).status).toBe("their_turn");
    });
    it("a call they never wrote after is not a job for us, only a nudge later", () => {
      const yes = (n: number) => member({ call_at: d(n), signed_at: null, on_team: false, pipeline_stage: "yes" });
      const quiet = (n: number) => chat({ contract_step: "us", creator_at: d(9), us_at: d(n), last_at: d(n), last_text: "I'm on the call now!" });
      expect(one({ threads: [quiet(1)], members: [yes(1)] }).status).toBe("their_turn");
      const later = one({ threads: [quiet(3)], members: [yes(3)] });
      expect(later.status).toBe("nudge");
      expect(later.reasons[0].text).toContain("haven't written since");
    });
    it("a hand-set mark, a review that didn't go out", () => {
      const marked = one({ members: [member({ waiting_on: "you" })], marks: [{ source: "sideshift", member_id: "m1", rating: null, note: "owes a script", updated_at: d(0) }] });
      expect(marked.reasons[0].text).toContain("owes a script");
      expect(one({ subs: [sub({ decision: "approve", decided_at: d(1) })] }).status).toBe("do");
      expect(one({ subs: [sub({ decision: "approve", decided_at: d(0.05) })] }).status).toBe("their_turn");
      expect(one({ subs: [sub({ decision: "approve", decided_at: d(1), send_error: "Handled in chat. Don't send." })] }).status).toBe("their_turn");
    });
    it("a brief missing after the call, unless marked as waiting on them", () => {
      expect(one({ threads: [chat()], members: [member()] }).reasons[0].text).toContain("they need a brief");
      expect(one({ threads: [chat()], members: [member({ waiting_on: "them" })] }).status).toBe("their_turn");
    });
    it("a new message still means reply when marked as waiting on them", () => {
      expect(one({ threads: [theirs(d(1))], members: [member({ waiting_on: "them" })] }).status).toBe("reply");
    });
  });

  describe("nudge", () => {
    const offer = (n: number, p: Partial<NeedThread> = {}) => chat({ last_at: d(n), us_at: d(n), offer_at: d(n), contract_step: "signature", ...p });
    it("an unsigned contract after 2 days, counted from our last message", () => {
      expect(one({ threads: [offer(2.1)] })).toMatchObject({ status: "nudge", contract: "they_sign" });
      expect(one({ threads: [offer(1.9)] }).status).toBe("their_turn");
      expect(one({ threads: [offer(6, { us_at: d(1), last_at: d(1) })] }).status).toBe("their_turn");
    });
    it("stops once the contract is live, whatever the chat says", () => {
      expect(one({ threads: [offer(6, { contract_step: "active" })] })).toMatchObject({ status: "their_turn", contract: "active" });
    });
    it("a contract signed but not connected", () => {
      expect(one({ threads: [offer(5, { accepted_at: d(5), contract_step: "ad_authorization" })] })).toMatchObject({ status: "nudge", contract: "they_connect" });
    });
    it("no video 3 days after the brief, even when their last message was cleared", () => {
      const briefed = { brief_at: d(4), us_at: d(4), last_at: d(4) };
      expect(one({ threads: [chat(briefed)], members: [member()] }).status).toBe("nudge");
      const at = d(3.5);
      expect(one({ threads: [theirs(at, { brief_at: d(4), us_at: d(4), done_at: at })], members: [member()] }).status).toBe("nudge");
      expect(one({ threads: [chat({ ...briefed, brief_at: d(2), us_at: d(2) })], members: [member()] }).status).toBe("their_turn");
      expect(one({ threads: [chat(briefed)], members: [member({ approved: 1, last_upload_at: d(1) })] }).status).toBe("their_turn");
    });
    it("changes asked for and no new version", () => {
      const asked = sub({ status: "revisions", decision: "revise", submitted_at: d(6), decided_at: d(5), sent_at: d(5) });
      const quiet = chat({ us_at: d(5), last_at: d(5) });
      expect(one({ threads: [quiet], subs: [asked], members: [member()] }).status).toBe("nudge");
      expect(one({ threads: [quiet], subs: [asked, sub({ submission_id: "s2", status: "approved", submitted_at: d(1) })], members: [member()] }).status).toBe("their_turn");
    });
    it("a question with no answer, but not a plain thank-you", () => {
      const q = { last_at: d(3), us_at: d(3) };
      expect(one({ threads: [chat({ ...q, last_text: "Does Tuesday work?" })] }).status).toBe("nudge");
      expect(one({ threads: [chat(q)] }).status).toBe("their_turn");
    });
    it("leaves alone cold invites, people who left or passed, old chats, and our own message marked Done", () => {
      const q = { last_at: d(3), us_at: d(3), last_text: "Want to join?" };
      expect(one({ threads: [chat({ ...q, creator_at: null })] }).status).toBe("their_turn");
      expect(one({ threads: [chat(q)], pipeline: [{ id: "sideshift:m1", track: "ugc", stage: "passed" }] }).status).toBe("their_turn");
      expect(one({ threads: [chat(q)], members: [member({ on_team: false })] }).status).toBe("their_turn");
      expect(one({ threads: [chat({ ...q, last_at: d(40), us_at: d(40) })] }).status).toBe("their_turn");
      expect(one({ threads: [chat({ ...q, done_at: q.last_at })] }).status).toBe("their_turn");
    });
  });

  it("snoozes until the date or their next message, but never hides a video", () => {
    const zzz = { snoozed_until: new Date(NOW + 86_400_000).toISOString(), snoozed_at: d(0.5) };
    expect(one({ threads: [theirs(d(1), zzz)] })).toMatchObject({ status: "their_turn", snoozed_until: zzz.snoozed_until });
    expect(one({ threads: [theirs(d(0.1), zzz)] }).status).toBe("reply");
    expect(one({ threads: [theirs(d(1), zzz)], subs: [sub()] }).status).toBe("review");
    expect(one({ threads: [theirs(d(1), { ...zzz, snoozed_until: d(0.1) })] }).status).toBe("reply");
  });
});

describe("no reply needed", () => {
  const said = (text: string | null, p: Partial<NeedInput> = {}) => one({ threads: [theirs(d(1), { last_text: text })], ...p });

  it("still asks for a reply when there is something to answer", () => {
    const stay = [
      "555 0100 2233", "Should I reshoot?", "I don't think I can keep going with this campaign, please take me off it",
      "How does the process work from here", "My other campaign is still showing as pending", "I rescheduled my call to Thursday",
      "Already had my call!", "no", "yes", "can't do it", "🙏", "thanks, when do I get paid", null,
    ];
    for (const t of stay) expect(said(t), String(t)).toMatchObject({ status: "reply", no_reply_needed: false });
  });

  it("drops a thanks or a sign-off out of Reply, and marks it", () => {
    const drop = [
      "Thank you", "Perfect!", "Sounds good. Thanks!", "Gotcha lol", "Ok", "Thanks! Have a great night!", "Fabulous! Thank you!!!",
      "Thanks so much! Really looking forward to it 🥰",
    ];
    for (const t of drop) expect(said(t), t).toMatchObject({ status: "their_turn", reasons: [], no_reply_needed: true, last_message: { from: "creator", text: t } });
  });

  it("keeps every other reason", () => {
    const r = said("Thank you!", { subs: [sub()], members: [member({ pending: 1 })] });
    expect(r).toMatchObject({ status: "review", no_reply_needed: true });
    expect(kinds(r)).toEqual(["review"]);
    const briefed = one({ threads: [theirs(d(3.5), { brief_at: d(4), us_at: d(4), last_text: "Got it, thanks!" })], members: [member()] });
    expect(briefed).toMatchObject({ status: "nudge", no_reply_needed: true });
  });

  it("is not marked once Done, or while snoozed", () => {
    const at = d(1);
    expect(one({ threads: [theirs(at, { last_text: "Thanks!", done_at: at })] })).toMatchObject({ status: "their_turn", no_reply_needed: false });
    const zzz = { snoozed_until: new Date(NOW + 86_400_000).toISOString(), snoozed_at: d(0.5) };
    expect(one({ threads: [theirs(d(1), { ...zzz, last_text: "Thanks!" })] })).toMatchObject({ status: "their_turn", no_reply_needed: false });
  });

  it("never counts as a reply in the tool's answer", () => {
    const rows = list({ threads: [theirs(d(1), { last_text: "Thanks!" }), theirs(d(1), { thread_id: "t2", member_id: "m2", name: "Bo Sample", last_text: "Should I reshoot?" })] });
    const a = creatorsNeedsMeAnswer({ as_of: new Date(NOW).toISOString(), rows, freshness: [], not_covered: [] }, { program: "all", status: "needs_me", platform: "all", limit: 60 });
    expect(a.counts).toMatchObject({ reply: 1, their_turn: 1 });
    expect(a.no_reply_needed).toBe(1);
    expect(a.notes).toHaveLength(1);
    expect(a.creators.map((c) => c.creator)).toEqual(["Bo Sample"]);
    const reply = creatorsNeedsMeAnswer({ as_of: new Date(NOW).toISOString(), rows, freshness: [], not_covered: [] }, { program: "all", status: "reply", platform: "all", limit: 60 });
    expect(reply.found).toBe(1);
    const theirTurn = creatorsNeedsMeAnswer({ as_of: new Date(NOW).toISOString(), rows, freshness: [], not_covered: [] }, { program: "all", status: "their_turn", platform: "all", limit: 60 });
    expect(theirTurn.creators[0]).toMatchObject({ creator: "Ana Testa", no_reply_needed: true });
  });
});

describe("the Needs you view", () => {
  it("shows at once what Done and Snooze will leave", () => {
    const at = d(3.5);
    const briefed = { brief_at: d(4), us_at: d(4) };
    const r = one({ threads: [theirs(at, briefed)], members: [member()] });
    expect(kinds(r)).toEqual(["reply", "nudge"]);
    const saved = one({ threads: [theirs(at, { ...briefed, done_at: at })], members: [member()] });
    expect(afterClear(r, { done: true })).toEqual(saved);
    expect(saved).toMatchObject({ status: "nudge", done: true });
    expect(afterClear(r, { snooze: d(-1) })).toMatchObject({ status: "their_turn", reasons: [], snoozed_until: d(-1) });
    expect(afterClear(r, { done: false })).toBeNull();
  });
});

describe("freshness and the tool's answer", () => {
  const ok = (source: InboxCheck["source"], p: Partial<InboxCheck> = {}): InboxCheck => ({ source, last_try_at: d(0), last_ok_at: d(0), error: null, ...p });
  const good = [ok("sideshift"), ok("trybe"), ok("kora")];
  const fresh = (inbox: InboxCheck[], team = good) => needsFreshness(inbox, team, [], NOW, (s) => s);
  const ask = (rows: NeedRow[], f: Partial<NeedsFilter> = {}, inbox = good) =>
    creatorsNeedsMeAnswer({ as_of: new Date(NOW).toISOString(), rows, freshness: fresh(inbox), not_covered: ["email"] }, { program: "all", status: "needs_me", platform: "all", limit: 60, ...f });

  it("is loud about old, failed and missing reads", () => {
    expect(fresh(good).flatMap((s) => s.problems)).toEqual([]);
    const bad = fresh([ok("sideshift", { last_ok_at: d(1) }), ok("trybe", { error: "the connector was off" })]);
    expect(bad.map((s) => s.problems.length)).toEqual([1, 1, 1]);
    expect(Object.keys(ask([], {}, []))[0]).toBe("problems");
    expect(ask([], {}, []).problems).toHaveLength(3);
  });

  it("filters, counts and gives the id each platform's reply tool takes", () => {
    const rows = list({
      threads: [theirs(d(1)), theirs(d(1), { source: "trybe", thread_id: "t2", last_text: null }), chat({ source: "kora", thread_id: "t3", member_id: "m3", name: "Bo Sample" })],
      subs: [sub()],
      members: [member()],
    });
    const a = ask(rows);
    expect(a.counts).toMatchObject({ review: 1, reply: 1, their_turn: 1 });
    expect(a.found).toBe(2);
    expect(a.creators[1].reply_ids.thread_id).toBe("conversation_t2");
    expect(a.creators[1].last_message?.text).toBe("(a photo or file)");
    expect(ask(rows, { status: "reply" }).found).toBe(2); // also the one whose first reason is a video
    expect(ask(rows, { program: "ugc" }).creators.map((c) => c.platform)).toEqual(["trybe"]); // unknown program shows under both
    expect(ask(rows, { name: "bo" }).creators[0]).toMatchObject({ creator: "Bo Sample", status: "their_turn" });
    expect(ask(rows, { limit: 1 })).toMatchObject({ found: 2, shown: 1 });
  });

  it("writes ages plainly", () => {
    expect([age(d(0.01), NOW), age(d(1 / 24), NOW), age(d(1.5), NOW), age(d(5), NOW), age(null, NOW)]).toEqual(["14 min", "1 hour", "36 hours", "5 days", null]);
  });
});

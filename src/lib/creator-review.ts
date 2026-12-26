/**
 * "To review" view of the sidebar Creators tab: every video a creator sent us on Sideshift, Trybe or Kora,
 * in one queue, with Approve / Request changes / Reject.
 *
 * The DAD server can't reach the platforms' review inboxes (Kora and Trybe reviews are only in their AI
 * connectors, Sideshift's REST has no submissions route), so this works like the Inbox and Team views:
 *   1. team_load.py stores each upload in creator_submissions (migration 0150) with a re-hosted copy of the video.
 *   2. Dan's click stores his decision and note on the row. Nothing is sent from the page.
 *   3. A Claude session runs review-send (DreamMe\Claude tools\creative-pipeline\review_send.py), shows Dan
 *      the decisions and notes, and on his yes calls each platform's review tool, then stamps sent_at.
 * Pure helpers shared by the component, the API route and tests. Database calls are in creator-review-db.ts.
 */
import type { TeamMember, TeamSource } from "./creator-team";

export type Decision = "approve" | "revise" | "reject";
export type PlatformStatus = "pending" | "approved" | "revisions" | "rejected";

export interface Submission {
  source: TeamSource;
  submission_id: string;
  /** The platform's creator id, the same as creator_team.member_id. */
  member_id: string;
  team: "paid" | "ugc" | null;
  creator_name: string;
  campaign: string | null;
  title: string | null;
  /** What the creator wrote with the upload. */
  creator_note: string | null;
  status: PlatformStatus;
  version: number | null;
  revises_id: string | null;
  submitted_at: string | null;
  video_url: string | null;
  poster_url: string | null;
  /** True when the re-hosted copy was cut short (our storage takes files up to 50 MB). */
  trimmed: boolean;
  transcript: string | null;
  review_url: string | null;
  decision: Decision | null;
  /** Shown to the creator by every platform, word for word. */
  decision_note: string | null;
  decided_at: string | null;
  sent_at: string | null;
  send_error: string | null;
  /** Tabled by Dan until then: out of the queue, in the Tabled section. Missing before migration 0153. */
  tabled_until?: string | null;
  /** When Dan marked it "Needs edit", and which version he meant. Private. Missing before migration 0180. */
  needs_edit_at?: string | null;
  needs_edit_version?: number | null;
  /** What Dan wants changed in this video. Private; his note on the creator is in creator_ratings. Missing before migration 0181. */
  edit_note?: string | null;
  loaded_at: string;
}

export const DECISION_LABEL: Record<Decision, string> = { approve: "Approve", revise: "Request changes", reject: "Reject" };
/** What the row says once a decision is stored. */
export const DECIDED_LABEL: Record<Decision, string> = { approve: "Approved", revise: "Changes requested", reject: "Rejected" };
export const SOURCE_DECISIONS: Record<TeamSource, Decision[]> = {
  sideshift: ["approve", "revise", "reject"],
  trybe: ["approve", "revise", "reject"],
  // Kora calls a reject "deny" (review_send.py maps it). Needs migration 0165.
  kora: ["approve", "revise", "reject"],
};
export const NOTE_MAX = 2000;

/** Where a row stands for Dan. */
export type ReviewState = "to_review" | "to_send" | "send_failed" | "sent" | "closed";

export function reviewState(s: Submission): ReviewState {
  if (s.status !== "pending" && !s.decision) return "closed"; // decided on the platform itself
  if (!s.decision) return "to_review";
  if (s.sent_at) return "sent";
  if (s.send_error) return "send_failed";
  return "to_send";
}

/** Null when the decision can be stored, else why not (shown to Dan as is). */
export function checkDecision(s: Pick<Submission, "source" | "status" | "sent_at">, decision: Decision | null, note: string | null): string | null {
  if (s.sent_at) return "Already sent to the platform, so it can't be changed here.";
  if (s.status !== "pending") return "This video was already reviewed on the platform.";
  if (decision == null) return null; // undo
  if (!SOURCE_DECISIONS[s.source].includes(decision)) return "This platform has no reject. Request changes instead.";
  if (decision === "revise" && !note?.trim()) return "Write what to change: the creator sees this note.";
  if ((note ?? "").length > NOTE_MAX) return `Keep the note under ${NOTE_MAX} characters.`;
  return null;
}

/** True while Dan's "Needs edit" mark stands. A mark on an older version says nothing about the new one. */
export function needsEdit(s: Pick<Submission, "needs_edit_at" | "needs_edit_version" | "version">): boolean {
  if (!s.needs_edit_at) return false;
  return s.needs_edit_version == null || s.version == null || s.needs_edit_version === s.version;
}

/** Dan's edit note as stored (null clears it), or why it can't be. */
export function parseEditNote(v: unknown): { note: string | null } | { error: string } {
  if (v !== null && typeof v !== "string") return { error: "edit_note must be text or null" };
  const note = (v ?? "").trim();
  if (note.length > NOTE_MAX) return { error: `Keep the note under ${NOTE_MAX} characters.` };
  return { note: note || null };
}

export const TABLE_HOURS = 24;

/** True while Dan has tabled a video that still waits on him. A decision or a platform review ends it. */
export function isTabled(s: Pick<Submission, "tabled_until">, now: number): boolean {
  return !!s.tabled_until && Date.parse(s.tabled_until) > now;
}

/** Null when the video can be tabled (or brought back), else why not. */
export function checkTable(s: Pick<Submission, "status" | "sent_at" | "decision">): string | null {
  if (s.status !== "pending") return "This video was already reviewed on the platform.";
  if (s.decision || s.sent_at) return "You already decided this one. Undo first to table it.";
  return null;
}

/**
 * Which team a video came in for. The campaign name decides ("DreamMe UGC - GLP1 App", "DreamMe Paid Ads",
 * "DreamMe Ad Creators"), since the loader leaves `team` empty on every Trybe upload; `team` is the fallback.
 * Null when neither says, and such a video shows only under All.
 */
export function teamOf(s: Pick<Submission, "team" | "campaign">): "paid" | "ugc" | null {
  const c = (s.campaign ?? "").toLowerCase();
  if (/\bugc\b/.test(c)) return "ugc";
  if (/\bpaid\b|\bads?\b/.test(c)) return "paid";
  return s.team ?? null;
}

/** Waits on a review now: no decision yet, not tabled, not in Needs edit. The sidebar count and the To review list both use this. */
export function isToReview(s: Submission, now: number): boolean {
  return reviewState(s) === "to_review" && !isTabled(s, now) && !needsEdit(s);
}

export interface ReviewQueue {
  to_review: Submission[];
  /** Waiting on Dan but tabled: back in to_review once tabled_until passes. Soonest back first. */
  tabled: Submission[];
  to_send: Submission[];
  send_failed: Submission[];
  /** Sent from here, or closed on the platform, in the last `recentDays`. Newest first. */
  done: Submission[];
}

const at = (s: string | null, fallback: number) => (s ? Date.parse(s) : fallback);

export function reviewQueue(subs: Submission[], now: number, recentDays = 14): ReviewQueue {
  const out: ReviewQueue = { to_review: [], tabled: [], to_send: [], send_failed: [], done: [] };
  const since = now - recentDays * 86_400_000;
  for (const s of subs) {
    const st = reviewState(s);
    if (st === "to_review") {
      if (needsEdit(s)) continue; // in the Needs edit view, see editQueue
      (isToReview(s, now) ? out.to_review : out.tabled).push(s);
    }
    else if (st === "to_send") out.to_send.push(s);
    else if (st === "send_failed") out.send_failed.push(s);
    else if (at(s.sent_at ?? s.decided_at ?? s.submitted_at, 0) >= since) out.done.push(s);
  }
  // Longest wait first in the queue; newest first in the history.
  out.to_review.sort((a, b) => at(a.submitted_at, Infinity) - at(b.submitted_at, Infinity) || a.creator_name.localeCompare(b.creator_name));
  out.tabled.sort((a, b) => at(a.tabled_until ?? null, 0) - at(b.tabled_until ?? null, 0));
  out.to_send.sort((a, b) => at(a.decided_at, 0) - at(b.decided_at, 0));
  out.send_failed.sort((a, b) => at(a.decided_at, 0) - at(b.decided_at, 0));
  out.done.sort((a, b) => at(b.sent_at ?? b.decided_at ?? b.submitted_at, 0) - at(a.sent_at ?? a.decided_at ?? a.submitted_at, 0));
  return out;
}

/** The Needs edit view: every video Dan marked, decided or not, until he takes the mark off. Last marked first. */
export function editQueue(subs: Submission[]): Submission[] {
  return subs.filter(needsEdit).sort((a, b) => at(b.needs_edit_at ?? null, 0) - at(a.needs_edit_at ?? null, 0));
}

/**
 * Team counts come from the 8am/8pm refresh, so a video Dan just decided here would still read "to review"
 * there. Move each decided upload out of `pending` into the count it will land in, so the two views agree.
 * Only uploads the platform still calls pending are moved; once the platform changes, the refresh has it.
 */
export function withDecisions(members: TeamMember[], subs: Submission[]): TeamMember[] {
  const moved = new Map<string, { n: number; approved: number; revisions: number; rejected: number }>();
  for (const s of subs) {
    if (s.status !== "pending" || !s.decision) continue;
    const k = `${s.source}:${s.member_id}`;
    const m = moved.get(k) ?? { n: 0, approved: 0, revisions: 0, rejected: 0 };
    m.n += 1;
    if (s.decision === "approve") m.approved += 1;
    else if (s.decision === "revise") m.revisions += 1;
    else m.rejected += 1;
    moved.set(k, m);
  }
  if (!moved.size) return members;
  return members.map((mem) => {
    const d = moved.get(`${mem.source}:${mem.member_id}`);
    if (!d || mem.pending == null || mem.team !== "paid") return mem;
    const take = Math.min(d.n, mem.pending);
    if (!take) return mem;
    const share = (k: number) => Math.round((k * take) / d.n);
    return {
      ...mem,
      pending: mem.pending - take,
      approved: (mem.approved ?? 0) + share(d.approved),
      revisions: (mem.revisions ?? 0) + share(d.revisions),
      rejected: (mem.rejected ?? 0) + share(d.rejected),
      oldest_pending_at: mem.pending - take > 0 ? mem.oldest_pending_at : null,
    };
  });
}

/** What the player box says when we have no copy of the video. Copies are made only for videos
 *  waiting on Dan, by the hourly refresh; decided ones are watched on the platform. */
export function noCopyText(s: Pick<Submission, "source" | "status">, platform: string): string {
  if (s.status === "pending") return `This video shows up here within the hour. Until then, watch it on ${platform}.`;
  return `Watch this one on ${platform}. Copies are kept only for videos waiting on you.`;
}

/** "Version 2" when the platform numbers them and this isn't the first. */
export function versionLabel(s: Submission): string | null {
  if (s.version && s.version > 1) return `Version ${s.version}`;
  if (s.revises_id) return "New version";
  return null;
}

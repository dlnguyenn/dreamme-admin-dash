/**
 * "Who needs me": one status per creator across Sideshift, Trybe and Kora, worked out at read time from the chats,
 * the video queue and the team list. Nothing here is stored. Shared by /api/creators-needs-me, the
 * creators_needs_me tool of the DAD MCP and the Creators tab. Database calls are in creator-needs-db.ts.
 * Creators are joined by platform and member id, never by name.
 */
import { INBOX_SOURCES, isWaiting, type InboxCheck, type InboxSource, type InboxThread } from "./creator-inbox";
import type { CreatorMark } from "./creator-ratings";
import { isToReview, needsEdit, reviewState, type Submission } from "./creator-review";
import { daysSince, UGC_QUIET_DAYS, type Team, type TeamCheck, type TeamMember } from "./creator-team";
import { isNoReplyNeeded } from "./no-reply-needed";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** How long to wait on a creator before nudging them, in days. */
export const NUDGE = {
  /** Contract sent and not signed, or signed and their accounts not connected. */
  contract: 2,
  /** Our message has no answer. */
  message: 2,
  /** Brief sent, or changes asked for, and no video since. */
  video: 3,
} as const;
/** People who never signed drop off the nudge list once the chat has been quiet this long. */
export const COLD_DAYS = 21;
/** A saved review goes out within the hour. Past this, something is stuck. */
const SEND_LATE_HOURS = 3;
export const CHATS_STALE_HOURS = 3;
export const TEAM_STALE_HOURS = 12;

export type NeedStatus = "review" | "reply" | "do" | "nudge" | "their_turn";
/** Highest first: a creator gets the first one that applies. */
export const NEED_ORDER: NeedStatus[] = ["review", "reply", "do", "nudge", "their_turn"];
export const NEED_LABEL: Record<NeedStatus, string> = {
  review: "Review",
  reply: "Reply",
  do: "Do something",
  nudge: "Nudge",
  their_turn: "Their turn",
};

/** waiting_on_us: we have to approve it. they_connect: signed, but their Instagram or ads access isn't connected. */
export type ContractState = "active" | "waiting_on_us" | "they_sign" | "they_connect";

export interface NeedThread extends InboxThread {
  member_id: string | null;
  creator_at: string | null;
  us_at: string | null;
  offer_at: string | null;
  accepted_at: string | null;
  brief_at: string | null;
  /** Read from the Sideshift contract itself: "us", "active", or what blocks the creator. */
  contract_step: string | null;
  snoozed_until: string | null;
  snoozed_at: string | null;
}

export interface PipelineRow {
  id: string;
  track: "paid_ads" | "ugc" | "both" | null;
  stage: string | null;
}

export interface NeedInput {
  threads: NeedThread[];
  subs: Submission[];
  members: TeamMember[];
  marks: CreatorMark[];
  pipeline: PipelineRow[];
}

export interface NeedReason {
  status: NeedStatus;
  text: string;
  /** Since when, for sorting and for the age shown. */
  since: string | null;
}

export interface NeedRow {
  key: string;
  source: InboxSource;
  member_id: string | null;
  name: string;
  /** Empty when no list says which program they belong to. */
  programs: Team[];
  status: NeedStatus;
  since: string | null;
  reasons: NeedReason[];
  /** Word for word. A null text is a photo or a file. */
  last_message: { from: "creator" | "us"; at: string; text: string | null } | null;
  pending_videos: { submission_id: string; title: string | null; submitted_at: string | null }[];
  contract: ContractState | null;
  note: string | null;
  thread_id: string | null;
  chat_url: string | null;
  /** Someone pressed Done on the last message. */
  done: boolean;
  snoozed_until: string | null;
  /** They wrote last, but only a thanks or a sign-off (no-reply-needed.ts), so it is not counted as Reply. */
  no_reply_needed: boolean;
}

const ms = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);
const latest = (...xs: (string | null | undefined)[]): string | null =>
  xs.reduce<string | null>((a, b) => (b && (!a || ms(b) > ms(a)) ? b : a), null);
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
const ago = (iso: string | null, now: number) => {
  const d = daysSince(iso, now);
  if (!iso || d == null) return "";
  if (d > 0) return ` ${days(d)} ago`;
  const h = Math.max(0, Math.floor((now - ms(iso)) / HOUR));
  return h ? ` ${h} hour${h === 1 ? "" : "s"} ago` : " just now";
};
/** A review someone marked by hand as dealt with another way (review_send.py skips these too). */
const handled = (s: Submission) => /don.?t send/i.test(s.send_error ?? "");
const OUT = new Set(["passed", "not_fit", "no_show"]);

interface Person {
  key: string;
  source: InboxSource;
  member_id: string | null;
  threads: NeedThread[];
  subs: Submission[];
  team: TeamMember[];
  pipe: PipelineRow | null;
  note: string | null;
}

function people({ threads, subs, members, marks, pipeline }: NeedInput): Person[] {
  const out = new Map<string, Person>();
  const pipe = new Map(pipeline.map((p) => [p.id, p]));
  const note = new Map(marks.map((m) => [`${m.source}:${m.member_id}`, m.note]));
  const get = (source: InboxSource, member: string | null, fallback: string) => {
    const key = `${source}:${member ?? fallback}`;
    let p = out.get(key);
    if (!p) out.set(key, (p = { key, source, member_id: member, threads: [], subs: [], team: [], pipe: pipe.get(key) ?? null, note: note.get(key) ?? null }));
    return p;
  };
  for (const t of threads) get(t.source, t.member_id, `chat-${t.thread_id}`).threads.push(t);
  for (const s of subs) get(s.source, s.member_id, "").subs.push(s);
  for (const m of members) get(m.source, m.member_id, "").team.push(m);
  for (const p of out.values()) p.threads.sort((a, b) => ms(b.last_at) - ms(a.last_at));
  return [...out.values()];
}

function judge(p: Person, now: number): NeedRow {
  const reasons: NeedReason[] = [];
  const add = (status: NeedStatus, text: string, since: string | null) => reasons.push({ status, text, since });
  const chat = p.threads[0] ?? null; // a reply in either of two chats answers both
  const from = (k: "creator_at" | "us_at" | "offer_at" | "accepted_at" | "brief_at") => latest(...p.threads.map((t) => t[k]));
  const creatorAt = from("creator_at");
  const usAt = from("us_at");
  const offerAt = from("offer_at");
  const acceptedAt = from("accepted_at");
  const briefAt = from("brief_at");
  const step = p.threads.find((t) => t.contract_step)?.contract_step ?? null;
  const live = p.team.filter((m) => m.on_team && m.signed_at);
  const left = !live.length && p.team.some((m) => m.signed_at && !m.on_team);
  const signed = live.length > 0;
  const stage = p.team.find((m) => m.pipeline_stage)?.pipeline_stage ?? p.pipe?.stage ?? null;
  const callAt = latest(...p.team.map((m) => m.call_at));
  const called = !!callAt && ms(callAt) <= now;
  const hand = p.team.find((m) => m.waiting_on)?.waiting_on ?? null;
  const quietFor = (iso: string | null, n: number) => !!iso && now - ms(iso) >= n * DAY;

  // Review
  const pending = p.subs.filter((s) => isToReview(s, now)).sort((a, b) => ms(a.submitted_at) - ms(b.submitted_at));
  if (pending.length) {
    const first = pending[0].submitted_at;
    add("review", `${pending.length === 1 ? "A video" : `${pending.length} videos`} to review, ${pending.length === 1 ? "sent" : "oldest sent"}${ago(first, now)}`, first);
  }
  // The team list counts uploads on the platform itself, so it catches a video the queue hasn't picked up.
  for (const m of live) {
    const known = p.subs.filter((s) => s.status === "pending" || Math.max(ms(s.sent_at) || 0, ms(s.loaded_at) || 0) >= ms(m.loaded_at)).length;
    const missing = (m.pending ?? 0) - known;
    if (missing > 0) add("review", `${missing === 1 ? "A video is" : `${missing} videos are`} on the platform but not in To review yet`, m.oldest_pending_at);
  }

  // Reply, unless all they wrote is a thanks or a sign-off. Every other reason still counts.
  const waiting = chat && isWaiting(chat) ? chat : null;
  const noReplyNeeded = !!waiting && isNoReplyNeeded(waiting.last_text ?? "");
  if (waiting && !noReplyNeeded) add("reply", `They wrote${ago(waiting.last_at, now)}`, waiting.last_at);

  // Do something
  const stuck = p.subs.filter((s) => s.status === "pending" && !handled(s) && (reviewState(s) === "send_failed" || (reviewState(s) === "to_send" && now - ms(s.decided_at) > SEND_LATE_HOURS * HOUR)));
  if (stuck.length) add("do", `Your review of ${stuck.length === 1 ? "a video" : `${stuck.length} videos`} didn't reach the platform`, stuck[0].decided_at);
  // Out of To review, but the creator still has no answer.
  const editing = p.subs.filter((s) => reviewState(s) === "to_review" && needsEdit(s)).sort((a, b) => ms(a.submitted_at) - ms(b.submitted_at));
  if (editing.length) add("do", `${editing.length === 1 ? "A video" : `${editing.length} videos`} in Needs edit, no answer sent yet`, editing[0].submitted_at);
  if (hand === "you") add("do", p.note ? `Marked as waiting on you: ${p.note}` : "Marked as waiting on you", null);
  const uploads = p.subs.length > 0 || live.some((m) => (m.pending ?? 0) + (m.approved ?? 0) + (m.revisions ?? 0) + (m.rejected ?? 0) > 0);
  const gone = left || OUT.has(stage ?? "");
  const contract: ContractState | null =
    signed || step === "active" ? "active" : step === "us" ? "waiting_on_us" : step === "signature" ? "they_sign" : step ? "they_connect" : null;
  if (!hand && !gone) {
    // Everyone who applied has a contract waiting on us, so it only counts once we've moved them forward.
    // A past call time doesn't prove the call happened (no-shows, moved calls), so the text says so and, unless they
    // have written since, it is only a nudge.
    const moved = offerAt ?? briefAt;
    const owed =
      contract === "waiting_on_us" && stage === "yes" ? "their contract waits for your approval"
      : signed && !uploads && live.some((m) => m.team === "paid") ? "they need a brief, there is no link in the chat"
      : null;
    if (contract === "waiting_on_us" && moved) add("do", "Their contract waits for your approval", moved);
    else if (owed && called && chat && !briefAt) {
      const text = `Call was set for${ago(callAt, now)}. If it happened, ${owed}`;
      const since = latest(callAt, usAt);
      if (ms(creatorAt) > ms(callAt)) add("do", text, callAt);
      else if (quietFor(since, NUDGE.message)) add("nudge", `${text}. They haven't written since`, since);
    }
  }

  // Nudge: they owe us something and it has been too long since either of us moved it.
  const chatDone = !!chat?.done_at && ms(chat.done_at) >= ms(chat.last_at);
  const asked = chat?.last_from === "us" && /\?/.test(chat.last_text ?? "");
  const warm = !!creatorAt || called || !!offerAt || !!briefAt || signed;
  const cold = !signed && !!chat && quietFor(chat.last_at, COLD_DAYS);
  const newest = p.subs.filter((s) => !handled(s)).sort((a, b) => ms(b.submitted_at) - ms(a.submitted_at))[0] ?? null;
  const redo = !!newest && (newest.status === "revisions" || (newest.status === "pending" && newest.decision === "revise"));
  const lastUpload = latest(newest?.submitted_at, ...live.map((m) => m.last_upload_at));
  const owesVideo = signed && live.some((m) => m.team === "paid") && !!briefAt && !redo && !pending.length && (!lastUpload || ms(lastUpload) < ms(briefAt));
  const quietUgc = live.find((m) => m.team === "ugc" && m.last_post_at && quietFor(m.last_post_at, UGC_QUIET_DAYS));
  // Done on our own last message means "leave it", until something new is said.
  if (warm && !cold && !gone && !(chatDone && chat?.last_from === "us")) {
    if (contract === "they_sign" || contract === "they_connect") {
      const since = latest(offerAt, acceptedAt, usAt);
      const what = contract === "they_sign" ? "Contract not signed yet" : "Signed, but their Instagram or ads access isn't connected";
      if (quietFor(since, NUDGE.contract)) add("nudge", `${what}. We last wrote${ago(usAt, now)}`, since);
    } else if (redo) {
      const since = latest(newest.sent_at, newest.decided_at, newest.submitted_at, usAt);
      if (quietFor(since, NUDGE.video)) add("nudge", `You asked for changes, no new version${since ? ` in ${days(daysSince(since, now)!)}` : ""}`, since);
    } else if (owesVideo) {
      const since = latest(briefAt, usAt);
      if (quietFor(since, NUDGE.video)) add("nudge", `Brief sent${ago(briefAt, now)}, no video yet`, since);
    } else if (quietUgc) {
      const since = latest(quietUgc.last_post_at, usAt);
      if (quietFor(since, UGC_QUIET_DAYS)) add("nudge", `Last post was${ago(quietUgc.last_post_at, now)}`, since);
    }
    if (!reasons.some((r) => r.status === "nudge") && asked && quietFor(usAt, NUDGE.message)) add("nudge", `No answer to your question from${ago(usAt, now)}`, usAt);
  }

  // A snooze hides everything but a video to review, until it runs out or they write again.
  const snoozed = p.threads.find((t) => ms(t.snoozed_until) > now && !(ms(creatorAt) > ms(t.snoozed_at))) ?? null;
  const kept = snoozed ? reasons.filter((r) => r.status === "review") : reasons;
  kept.sort((a, b) => NEED_ORDER.indexOf(a.status) - NEED_ORDER.indexOf(b.status));
  const status = kept[0]?.status ?? "their_turn";

  const programs = new Set<Team>((live.length ? live : p.team).map((m) => m.team));
  for (const s of p.subs) if (s.team) programs.add(s.team);
  if (!programs.size && p.pipe?.track) for (const t of p.pipe.track === "both" ? (["paid", "ugc"] as const) : ([p.pipe.track === "ugc" ? "ugc" : "paid"] as const)) programs.add(t);

  return {
    key: p.key,
    source: p.source,
    member_id: p.member_id,
    name: chat?.name ?? p.team[0]?.name ?? p.subs[0]?.creator_name ?? "Unknown",
    programs: [...programs],
    status,
    since: kept[0]?.since ?? chat?.last_at ?? null,
    reasons: kept,
    last_message: chat && { from: chat.last_from, at: chat.last_at, text: chat.last_text },
    pending_videos: pending.map((s) => ({ submission_id: s.submission_id, title: s.title, submitted_at: s.submitted_at })),
    contract: left ? null : contract,
    note: p.note,
    thread_id: chat?.thread_id ?? null,
    chat_url: chat?.url ?? null,
    done: !!chat?.done_at && ms(chat.done_at) >= ms(chat.last_at),
    snoozed_until: snoozed?.snoozed_until ?? null,
    no_reply_needed: noReplyNeeded && !snoozed,
  };
}

/** Everyone, most urgent status first. Inside Reply the newest message leads; elsewhere the longest wait does. */
export function creatorNeeds(input: NeedInput, now: number): NeedRow[] {
  const at = (r: NeedRow) => ms(r.since) || 0;
  return people(input)
    .map((p) => judge(p, now))
    .sort(
      (a, b) =>
        NEED_ORDER.indexOf(a.status) - NEED_ORDER.indexOf(b.status) ||
        (a.status === "reply" || a.status === "their_turn" ? at(b) - at(a) : at(a) - at(b)) ||
        a.name.localeCompare(b.name),
    );
}

/** A creator on no list yet counts for both programs, so nobody disappears behind a filter. */
export const inProgram = (r: Pick<NeedRow, "programs">, program: "all" | Team) => program === "all" || !r.programs.length || r.programs.includes(program);

/**
 * The row as it will read once Done or Snooze is saved, so the page changes at once. The next load has the final say.
 * null when only a fresh read can tell (putting someone back on the list).
 */
export function afterClear(r: NeedRow, how: { done: boolean } | { snooze: string | null }): NeedRow | null {
  if ("done" in how ? !how.done : !how.snooze) return null;
  const reasons =
    "snooze" in how
      ? r.reasons.filter((x) => x.status === "review")
      : r.reasons.filter((x) => x.status !== (r.last_message?.from === "creator" ? "reply" : "nudge"));
  return {
    ...r,
    reasons,
    status: reasons[0]?.status ?? "their_turn",
    since: reasons[0]?.since ?? r.last_message?.at ?? null,
    no_reply_needed: false,
    ...("snooze" in how ? { snoozed_until: how.snooze } : { done: true }),
  };
}

export interface SourceFreshness {
  source: InboxSource;
  chats_read_at: string | null;
  team_read_at: string | null;
  /** Newest video stored. The hourly video job keeps no read time, so an old one can also mean no new videos. */
  newest_video_stored_at: string | null;
  /** Plain sentences, empty when everything is current. */
  problems: string[];
}

export function needsFreshness(inbox: InboxCheck[], team: TeamCheck[], subs: Submission[], now: number, label: (s: string) => string): SourceFreshness[] {
  return INBOX_SOURCES.map((source) => {
    const problems: string[] = [];
    const one = (c: InboxCheck | TeamCheck | undefined, what: string, staleHours: number) => {
      const hours = c?.last_ok_at ? Math.floor((now - Date.parse(c.last_ok_at)) / HOUR) : null;
      if (hours == null) problems.push(`${label(source)}'s ${what} has never been read.`);
      else if (hours >= staleHours) problems.push(`${label(source)}'s ${what} was last read ${hours} hours ago, so newer changes are missing.`);
      if (c?.error) problems.push(`${label(source)}'s last ${what} read failed: ${c.error}`);
    };
    const chats = inbox.find((c) => c.source === source);
    const roster = team.find((c) => c.source === source);
    one(chats, "chat list", CHATS_STALE_HOURS);
    one(roster, "team list", TEAM_STALE_HOURS);
    return {
      source,
      chats_read_at: chats?.last_ok_at ?? null,
      team_read_at: roster?.last_ok_at ?? null,
      newest_video_stored_at: latest(...subs.filter((s) => s.source === source).map((s) => s.loaded_at)),
      problems,
    };
  });
}

/** Said with every answer, so an empty list is never read as "nobody anywhere". */
export const NOT_COVERED = ["Instagram DMs", "WhatsApp", "JoinBrands", "email", "Kora contract offers", "Trybe join requests"];

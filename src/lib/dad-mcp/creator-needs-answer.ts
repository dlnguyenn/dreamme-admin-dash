/** What the creators_needs_me tool returns: the "Who needs me" list, filtered and trimmed to what an answer needs. */
import { inProgram, NEED_ORDER, type NeedRow, type NeedStatus } from "@/lib/creator-needs";
import type { NeedsPayload } from "@/lib/creator-needs-db";
import { daysSince } from "@/lib/creator-team";

export interface NeedsFilter {
  program: "all" | "paid" | "ugc";
  status: "needs_me" | "all" | NeedStatus;
  platform: "all" | NeedRow["source"];
  name?: string;
  limit: number;
}

/** "5 min", "3 hours", "2 days": how old something is. */
export function age(iso: string | null, now: number): string | null {
  if (!iso) return null;
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} hour${min < 120 ? "" : "s"}`;
  return `${daysSince(iso, now)} days`;
}

export function creatorsNeedsMeAnswer(p: NeedsPayload, f: NeedsFilter) {
  const now = Date.parse(p.as_of);
  const q = f.name?.trim().toLowerCase();
  const scope = p.rows.filter(
    (r) =>
      (f.platform === "all" || r.source === f.platform) &&
      inProgram(r, f.program) &&
      (!q || r.name.toLowerCase().includes(q)),
  );
  const found = scope.filter((r) => {
    if (q || f.status === "all") return true;
    if (f.status === "needs_me") return r.status !== "their_turn";
    return r.status === f.status || r.reasons.some((x) => x.status === f.status);
  });
  const platforms = p.freshness.filter((s) => f.platform === "all" || s.source === f.platform);
  const noReply = scope.filter((r) => r.no_reply_needed).length;
  return {
    problems: platforms.flatMap((s) => s.problems), // first on purpose
    last_read: platforms.map((s) => ({
      platform: s.source,
      chats: s.chats_read_at && `${age(s.chats_read_at, now)} ago`,
      team_and_contracts: s.team_read_at && `${age(s.team_read_at, now)} ago`,
      newest_video_stored: s.newest_video_stored_at && `${age(s.newest_video_stored_at, now)} ago`,
    })),
    not_covered: p.not_covered,
    counts: Object.fromEntries(NEED_ORDER.map((s) => [s, scope.filter((r) => r.status === s).length])),
    /** Not a status: these are already counted under their_turn, or under another status that still applies. */
    no_reply_needed: noReply,
    notes: noReply
      ? [`${noReply} creator${noReply === 1 ? " wrote" : "s wrote"} last with only a thanks or a sign-off (like "Thanks, have a great night!"), so ${noReply === 1 ? "it is" : "they are"} not counted under reply: nothing in it needs an answer.`]
      : [],
    found: found.length,
    shown: Math.min(found.length, f.limit),
    creators: found.slice(0, f.limit).map((r) => ({
      creator: r.name,
      platform: r.source,
      program: r.programs.length ? r.programs.join(" and ") : "unknown",
      status: r.status,
      reasons: r.reasons.map((x) => x.text),
      last_message: r.last_message && {
        from: r.last_message.from,
        age: age(r.last_message.at, now),
        at: r.last_message.at,
        text: r.last_message.text ?? (r.last_message.from === "creator" ? "(a photo or file)" : "(text not kept)"),
      },
      ...(r.pending_videos.length ? { videos_to_review: r.pending_videos } : {}),
      ...(r.contract ? { contract: r.contract } : {}),
      ...(r.note ? { our_note: r.note } : {}),
      ...(r.snoozed_until ? { snoozed_until: r.snoozed_until } : {}),
      ...(r.no_reply_needed ? { no_reply_needed: true } : {}),
      chat: r.chat_url,
      reply_ids: { thread_id: r.source === "trybe" && r.thread_id ? `conversation_${r.thread_id}` : r.thread_id, member_id: r.member_id },
    })),
  };
}

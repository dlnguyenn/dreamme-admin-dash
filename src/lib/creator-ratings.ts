/**
 * Dan's own rating (out of 10) and private note on each creator he works with, shown in both views of the
 * sidebar Creators tab (To review and Team) so the best creators stand out at a glance.
 * One row per creator per platform (creator_ratings, migration 0154), whatever team they are on, so creators
 * with a video to review but no Team row can be rated too. Only the page writes it; the loaders never do.
 * Separate from the pre-call score on the Creator Pipeline card, and never sent to a creator.
 * The campaign manager has their own rating and note in creator_manager_ratings (migration 0171), the same shape.
 * Both people see both; each can only change their own.
 */
import type { TeamSource } from "./creator-team";

export interface CreatorMark {
  source: TeamSource;
  member_id: string;
  rating: number | null;
  note: string | null;
  updated_at: string;
}

/** Whose rating and note. The server takes it from the signed-in account, never from what the page sends. */
export type Rater = "dan" | "manager";
export const raterFor = (role: string | null | undefined): Rater => (role === "manager" ? "manager" : "dan");

export const RATINGS = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1] as const;
export const MARK_NOTE_MAX = 2000;

export const markKey = (source: string, memberId: string) => `${source}:${memberId}`;

export type MarkPatch = { rating?: number | null; note?: string | null };

/** What a PATCH may change, or why not. Only keys that are present are written, so a rating never blanks a note. */
export function parseMarkPatch(b: Record<string, unknown>): { patch: MarkPatch } | { error: string } {
  const patch: MarkPatch = {};
  if ("rating" in b) {
    const r = b.rating;
    if (r !== null && !(typeof r === "number" && Number.isInteger(r) && r >= 1 && r <= 10)) return { error: "rating must be 1 to 10 or null" };
    patch.rating = r as number | null;
  }
  if ("note" in b) {
    if (b.note !== null && typeof b.note !== "string") return { error: "note must be text or null" };
    const n = typeof b.note === "string" ? b.note.trim() : "";
    if (n.length > MARK_NOTE_MAX) return { error: `Keep the note under ${MARK_NOTE_MAX} characters.` };
    patch.note = n || null;
  }
  if (!("rating" in patch) && !("note" in patch)) return { error: "rating or note required" };
  return { patch };
}

/**
 * Best rated first, unrated after, ties and unrated in their original order. For lists where the order is
 * otherwise only by name; lists ordered by who is waiting longest keep their own order.
 */
export function bestFirst<T>(rows: T[], ratingOf: (r: T) => number | null | undefined): T[] {
  return rows
    .map((r, i) => ({ r, i, v: ratingOf(r) ?? 0 }))
    .sort((a, b) => b.v - a.v || a.i - b.i)
    .map((x) => x.r);
}

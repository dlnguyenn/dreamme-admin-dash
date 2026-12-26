/** creator_submissions (migration 0150). Server only. The page writes Dan's decision, table and needs-edit columns and nothing else. */
import { checkDecision, checkTable, isToReview, TABLE_HOURS, type Decision, type Submission } from "./creator-review";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE_ROLE =
  (process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY) ?? "";
const headers = { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}` };

async function sb(path: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init?.headers ?? {}) }, cache: "no-store" });
  if (!res.ok) throw new Error(`Supabase ${res.status} (${path.split("?")[0]}): ${(await res.text()).slice(0, 200)}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

/** Everything still open or marked Needs edit, plus the last 30 days of history. */
export async function listSubmissions(now = Date.now()): Promise<Submission[]> {
  const since = new Date(now - 30 * 86_400_000).toISOString();
  const open = `or=(status.eq.pending,needs_edit_at.not.is.null,decided_at.gte.${since},submitted_at.gte.${since})`;
  return (await sb(`creator_submissions?select=*&${open}&order=submitted_at.asc&limit=500`)) as Submission[];
}

/** How many videos wait on a review. Only the columns that decide it: the sidebar asks every minute. */
export async function countToReview(now = Date.now()): Promise<number> {
  const rows = (await sb("creator_submissions?select=status,decision,sent_at,send_error,tabled_until,version,needs_edit_at,needs_edit_version&status=eq.pending&limit=500")) as Submission[];
  return rows.filter((s) => isToReview(s, now)).length;
}

const key = (source: string, id: string) => `source=eq.${encodeURIComponent(source)}&submission_id=eq.${encodeURIComponent(id)}`;

/**
 * Store (or with decision null, clear) Dan's decision. Checked against the stored row, and the write itself
 * only matches a row that is still pending and unsent, so a send that lands in between can't be overwritten.
 */
export async function decide(source: string, submissionId: string, decision: Decision | null, note: string | null): Promise<Submission> {
  const rows = (await sb(`creator_submissions?select=source,status,sent_at&${key(source, submissionId)}`)) as Pick<Submission, "source" | "status" | "sent_at">[];
  if (!rows.length) throw new Error("No such video");
  const why = checkDecision(rows[0], decision, note);
  if (why) throw new DecisionRefused(why);
  // A decision ends a table, so Undo later puts the video back in the queue, not in Tabled.
  const body = decision
    ? { decision, decision_note: note?.trim() || null, decided_at: new Date().toISOString(), send_error: null, tabled_until: null }
    : { decision: null, decision_note: null, decided_at: null, send_error: null };
  const out = (await sb(`creator_submissions?${key(source, submissionId)}&status=eq.pending&sent_at=is.null`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify(body),
  })) as Submission[];
  if (!out?.length) throw new DecisionRefused("It was sent or reviewed on the platform a moment ago. Reload to see it.");
  return out[0];
}

/**
 * Table a video for TABLE_HOURS (on) or bring it back now (off). The time is set here, not by the browser.
 * Only a video still pending, undecided and unsent can be tabled.
 */
export async function table(source: string, submissionId: string, on: boolean): Promise<Submission> {
  const rows = (await sb(`creator_submissions?select=status,sent_at,decision&${key(source, submissionId)}`)) as Pick<Submission, "status" | "sent_at" | "decision">[];
  if (!rows.length) throw new Error("No such video");
  const why = checkTable(rows[0]);
  if (why) throw new DecisionRefused(why);
  const tabled_until = on ? new Date(Date.now() + TABLE_HOURS * 3_600_000).toISOString() : null;
  const out = (await sb(`creator_submissions?${key(source, submissionId)}&status=eq.pending&sent_at=is.null&decision=is.null`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ tabled_until }),
  })) as Submission[];
  if (!out?.length) throw new DecisionRefused("It was decided or reviewed on the platform a moment ago. Reload to see it.");
  return out[0];
}

/** Mark a video "Needs edit" or take the mark off. Any video, decided or not: it touches no decision and sends nothing. */
export async function setNeedsEdit(source: string, submissionId: string, on: boolean): Promise<Submission> {
  const rows = (await sb(`creator_submissions?select=version&${key(source, submissionId)}`)) as Pick<Submission, "version">[];
  if (!rows.length) throw new Error("No such video");
  const out = (await sb(`creator_submissions?${key(source, submissionId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ needs_edit_at: on ? new Date().toISOString() : null, needs_edit_version: on ? rows[0].version : null }),
  })) as Submission[];
  if (!out?.length) throw new Error("No such video");
  return out[0];
}

/** Dan's private edit note on one video. Like the mark, it touches no decision and sends nothing. */
export async function setEditNote(source: string, submissionId: string, note: string | null): Promise<Submission> {
  const out = (await sb(`creator_submissions?${key(source, submissionId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ edit_note: note }),
  })) as Submission[];
  if (!out?.length) throw new Error("No such video");
  return out[0];
}

export class DecisionRefused extends Error {}

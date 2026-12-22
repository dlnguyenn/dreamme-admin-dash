/** creator_ratings (0154, Dan's), creator_manager_ratings and creator_ai_grades (0171). Server only. */
import type { AiGrade } from "./creator-ai-grades";
import type { CreatorMark, MarkPatch, Rater } from "./creator-ratings";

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

const TABLE: Record<Rater, string> = { dan: "creator_ratings", manager: "creator_manager_ratings" };

export async function listMarks(rater: Rater = "dan"): Promise<CreatorMark[]> {
  return (await sb(TABLE[rater] + "?select=source,member_id,rating,note,updated_at&limit=2000")) as CreatorMark[];
}

/** Written by grade_videos.py on the PC; the page only reads. */
export async function listAiGrades(): Promise<AiGrade[]> {
  return (await sb("creator_ai_grades?select=source,submission_id,version,member_id,score,why,fixes,parts,blockers,rubric,graded_at&order=graded_at.desc&limit=1000")) as AiGrade[];
}

/**
 * Upsert one creator's rating and/or note. The body holds only the keys in `patch`, and PostgREST's merge
 * updates only the columns sent, so setting a rating keeps the note and the other way round.
 */
export async function saveMark(rater: Rater, source: string, memberId: string, patch: MarkPatch): Promise<CreatorMark> {
  const out = (await sb(TABLE[rater] + "?on_conflict=source,member_id", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({ source, member_id: memberId, ...patch, updated_at: new Date().toISOString() }),
  })) as CreatorMark[];
  if (!out?.length) throw new Error("Not saved");
  return out[0];
}

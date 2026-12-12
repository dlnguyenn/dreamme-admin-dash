/** creator_ratings (migration 0154). Server only. Written by the page alone. */
import type { CreatorMark, MarkPatch } from "./creator-ratings";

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

export async function listMarks(): Promise<CreatorMark[]> {
  return (await sb("creator_ratings?select=source,member_id,rating,note,updated_at&limit=2000")) as CreatorMark[];
}

/**
 * Upsert one creator's rating and/or note. The body holds only the keys in `patch`, and PostgREST's merge
 * updates only the columns sent, so setting a rating keeps the note and the other way round.
 */
export async function saveMark(source: string, memberId: string, patch: MarkPatch): Promise<CreatorMark> {
  const out = (await sb("creator_ratings?on_conflict=source,member_id", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({ source, member_id: memberId, ...patch, updated_at: new Date().toISOString() }),
  })) as CreatorMark[];
  if (!out?.length) throw new Error("Not saved");
  return out[0];
}

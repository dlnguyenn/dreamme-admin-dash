/** creator_checks + creator_check_helper (migration 0157). Server only. */
import { PC_OFF, REQUEST_MAX_MIN, RUN_MAX_MIN, helperOnline, isOpen, type CreatorCheck } from "./creator-check";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE_ROLE =
  (process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY) ?? "";

async function sb(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
}
async function rows<T>(res: Response): Promise<T[]> {
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const text = await res.text();
  return text ? (JSON.parse(text) as T[]) : [];
}

export interface CheckState { check: CreatorCheck | null; seen_at: string | null }

export async function checkState(): Promise<CheckState> {
  const [checks, helper] = await Promise.all([
    sb("creator_checks?select=*&order=requested_at.desc&limit=1").then((r) => rows<CreatorCheck>(r)),
    sb("creator_check_helper?select=seen_at&id=eq.pc").then((r) => rows<{ seen_at: string }>(r)),
  ]);
  return { check: checks[0] ?? null, seen_at: helper[0]?.seen_at ?? null };
}

export class CheckRefused extends Error {}

/** Ask the PC for a check. Pressing again while one is open returns the open one. */
export async function requestCheck(now = Date.now()): Promise<CheckState> {
  const st = await checkState();
  if (isOpen(st.check, now)) return st;
  if (!helperOnline(st.seen_at, now)) throw new CheckRefused(PC_OFF);
  // Close anything left open past its limit, or the one-open index would block the new request.
  const ago = (min: number) => encodeURIComponent(new Date(now - min * 60_000).toISOString());
  const close = JSON.stringify({ status: "failed", finished_at: new Date(now).toISOString(), result: "It didn't finish." });
  await rows(await sb(`creator_checks?status=eq.requested&requested_at=lt.${ago(REQUEST_MAX_MIN)}`, { method: "PATCH", body: close }));
  await rows(await sb(`creator_checks?status=eq.running&started_at=lt.${ago(RUN_MAX_MIN)}`, { method: "PATCH", body: close }));
  const res = await sb("creator_checks", { method: "POST", headers: { Prefer: "return=representation" }, body: "{}" });
  if (res.status === 409) return checkState(); // a second press got there first
  return { ...st, check: (await rows<CreatorCheck>(res))[0] };
}

/** ad_comments and ad_comment_checks (migration 0168). Server only. */
import type { AdCommentRow, State, UnreadableAd } from "./ad-comments";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE_ROLE =
  (process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY) ?? "";
const headers = { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}`, "Content-Type": "application/json" };

export const adCommentsDbConfigured = () => !!SUPABASE_URL && !!SERVICE_ROLE;

async function sb<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init?.headers ?? {}) }, cache: "no-store" });
  if (!res.ok) throw new Error(`Supabase ${res.status} (${path.split("?")[0]}): ${(await res.text()).slice(0, 200)}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** PostgREST stops at 1000 rows whatever the limit says, so page. */
async function sbAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const rows = await sb<T[]>(`${path}&limit=1000&offset=${out.length}`);
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export interface CheckRow {
  ran_at: string;
  ok: boolean;
  error: string | null;
  stats: Record<string, number>;
  unreadable: UnreadableAd[];
  access_ends: string | null;
  alerted: string[];
}

export const allRows = () => sbAll<AdCommentRow>("ad_comments?select=*&order=comment_id.asc");

export const upsertRows = async (rows: readonly AdCommentRow[]): Promise<void> => {
  for (let i = 0; i < rows.length; i += 200) {
    await sb("ad_comments?on_conflict=comment_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows.slice(i, i + 200)),
    });
  }
};

/** Ids Dan marked done, plus any he hid or answered since `since`. Read right before writing. */
export const doneIds = async (since: string): Promise<Set<string>> =>
  new Set((await sbAll<{ comment_id: string }>(
    `ad_comments?select=comment_id&or=(state.eq.done,done_at.gte."${since}")&order=comment_id.asc`,
  )).map((r) => r.comment_id));

const inList = (ids: readonly string[]) => `in.(${ids.map((i) => `"${i.replace(/["\\]/g, "")}"`).join(",")})`;

export async function markAlerted(ids: readonly string[], at: string): Promise<void> {
  for (let i = 0; i < ids.length; i += 100) {
    await sb(`ad_comments?comment_id=${encodeURIComponent(inList(ids.slice(i, i + 100)))}`, {
      method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ alerted_at: at }),
    });
  }
}

export const countNeeding = async (): Promise<number> =>
  (await sb<unknown[]>("ad_comments?select=comment_id&needs_you=is.true&state=eq.open&limit=500")).length;

export const needing = () => sbAll<AdCommentRow>("ad_comments?select=*&needs_you=is.true&state=eq.open&order=comment_id.asc");

/** Done, hidden or answered from the dashboard in the last 14 days, newest first. */
export const recentlyHandled = (now = Date.now()) =>
  sb<AdCommentRow[]>(
    `ad_comments?select=*&state=in.(done,hidden,answered)&done_at=gte.${new Date(now - 14 * 86_400_000).toISOString()}&order=done_at.desc&limit=30`,
  );

/** Live comments that need nothing, newest first. */
export const quiet = () =>
  sb<AdCommentRow[]>("ad_comments?select=*&needs_you=is.false&state=in.(open,answered)&order=commented_at.desc&limit=100");

export const lastCheck = async (okOnly = false): Promise<CheckRow | null> =>
  (await sb<CheckRow[]>(`ad_comment_checks?select=*${okOnly ? "&ok=is.true" : ""}&order=ran_at.desc&limit=1`))[0] ?? null;

export const saveCheck = (row: CheckRow) =>
  sb("ad_comment_checks", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(row) });

export const getRow = async (commentId: string): Promise<AdCommentRow | null> =>
  (await sb<AdCommentRow[]>(`ad_comments?select=*&comment_id=eq.${encodeURIComponent(commentId)}`))[0] ?? null;

/**
 * Moves one comment between open and a closed state because Dan pressed something. Null when
 * it wasn't in `from`. A closed state with a done_at means he did it here.
 */
export async function moveState(commentId: string, from: State, to: State, now = new Date().toISOString()): Promise<AdCommentRow | null> {
  const rows = await sb<AdCommentRow[]>(`ad_comments?comment_id=eq.${encodeURIComponent(commentId)}&state=eq.${from}`, {
    method: "PATCH", headers: { Prefer: "return=representation" },
    body: JSON.stringify(to === "open" ? { state: to, done_at: null, needs_you: true } : { state: to, done_at: now }),
  });
  return rows?.[0] ?? null;
}

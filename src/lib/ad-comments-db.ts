/** ad_comments and ad_comment_checks (migration 0168). Server only. */
import type { AdCommentRow, UnreadableAd } from "./ad-comments";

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

/** Ids Dan has closed, read right before writing. */
export const doneIds = async (): Promise<Set<string>> =>
  new Set((await sbAll<{ comment_id: string }>("ad_comments?select=comment_id&state=eq.done&order=comment_id.asc")).map((r) => r.comment_id));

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

/** Handled in the last 14 days, newest first. */
export const recentlyHandled = (now = Date.now()) =>
  sb<AdCommentRow[]>(
    `ad_comments?select=*&state=eq.done&done_at=gte.${new Date(now - 14 * 86_400_000).toISOString()}&order=done_at.desc&limit=30`,
  );

/** Live comments that need nothing, newest first. */
export const quiet = () =>
  sb<AdCommentRow[]>("ad_comments?select=*&needs_you=is.false&state=in.(open,answered)&order=commented_at.desc&limit=100");

export const lastCheck = async (okOnly = false): Promise<CheckRow | null> =>
  (await sb<CheckRow[]>(`ad_comment_checks?select=*${okOnly ? "&ok=is.true" : ""}&order=ran_at.desc&limit=1`))[0] ?? null;

export const saveCheck = (row: CheckRow) =>
  sb("ad_comment_checks", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(row) });

/** Dan's "Done" on one comment, or taking it back. Only open and done rows move. */
export async function setDone(commentId: string, done: boolean, now = new Date().toISOString()): Promise<AdCommentRow | null> {
  const rows = await sb<AdCommentRow[]>(
    `ad_comments?comment_id=eq.${encodeURIComponent(commentId)}&state=eq.${done ? "open" : "done"}`,
    {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify(done ? { state: "done", done_at: now } : { state: "open", done_at: null, needs_you: true }),
    },
  );
  return rows?.[0] ?? null;
}

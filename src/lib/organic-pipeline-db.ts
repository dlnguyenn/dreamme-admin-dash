/** organic_posts and organic_post_stats (migration 0156). Server only. */
import type { OrganicPost, OrganicStat } from "./organic-pipeline";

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

export async function listOrganicPosts(): Promise<OrganicPost[]> {
  return (await sb("organic_posts?select=*&order=created_at.asc&limit=2000")) as OrganicPost[];
}

/** Readings from the last `days` days, plus one day before so the first day has something to compare with. */
export async function listOrganicStats(days: number): Promise<OrganicStat[]> {
  const since = new Date(Date.now() - (days + 1) * 86_400_000).toISOString().slice(0, 10);
  return (await sb(`organic_post_stats?select=post_id,day,views,likes,comments,shares&day=gte.${since}&limit=20000`)) as OrganicStat[];
}

/**
 * Upsert one post. Only the keys in `row` are written, so a later call that
 * sends just the status keeps the account and text set earlier.
 */
export async function savePost(row: Record<string, unknown>): Promise<void> {
  await sb("organic_posts?on_conflict=post_id", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ ...row, updated_at: new Date().toISOString() }),
  });
}

export async function saveStats(rows: OrganicStat[]): Promise<void> {
  if (!rows.length) return;
  await sb("organic_post_stats?on_conflict=post_id,day", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rows.map((r) => ({ ...r, collected_at: new Date().toISOString() }))),
  });
}

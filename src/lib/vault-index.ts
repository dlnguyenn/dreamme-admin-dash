/**
 * Reads the vault index (vault_files / vault_chunks, migration 0170; filled by scripts/vault-index.mjs)
 * for the DAD MCP. `reader` decides which files, and which version of each, can be read:
 *   owner    everything
 *   team     no private files, and pages without their mentions of them
 *   manager  only the pages on the vault's manager list, with confidential passages cut
 * Every read here filters on it.
 */
import { SUPABASE_URL } from "@/lib/supabase";

export type VaultReader = "owner" | "team" | "manager";
const AUDIENCE: Record<VaultReader, string> = { owner: "in.(all,owner)", team: "in.(all,shared)", manager: "eq.manager" };
const FILES: Record<VaultReader, string> = { owner: "", team: "&private=is.false", manager: "&private=is.false&manager=is.true" };

async function call<T>(path: string, body?: unknown): Promise<T> {
  const key = process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!SUPABASE_URL || !key) throw new Error("Supabase env missing");
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Vault index ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

export interface VaultHit {
  path: string;
  title: string;
  area: string;
  private: boolean;
  start_at: number;
  snippet: string;
}
export const searchVault = (query: string, reader: VaultReader, area: string | null, limit: number) =>
  call<VaultHit[]>("rpc/vault_search", { p_query: query, p_reader: reader, p_area: area, p_limit: limit });

export interface VaultArea {
  area: string;
  files: number;
  readable: number;
  private_files: number;
  bytes: number;
}
export const vaultAreas = (reader: VaultReader) => call<VaultArea[]>("rpc/vault_areas", { p_reader: reader });

export interface VaultFile {
  path: string;
  title: string;
  bytes: number;
  readable: boolean;
  private: boolean;
}
/** Files under a folder, 200 at a time. */
export async function listVaultFiles(folder: string, reader: VaultReader, offset: number): Promise<{ files: VaultFile[]; next: number | null }> {
  const prefix = `${folder.replace(/^\/+|\/+$/g, "")}/`;
  // A range, not LIKE, so nothing in the name acts as a wildcard. "0" is the character after "/".
  const q = `path=gte.${encodeURIComponent(prefix)}&path=lt.${encodeURIComponent(`${prefix.slice(0, -1)}0`)}`;
  const rows = await call<VaultFile[]>(
    `vault_files?select=path,title,bytes,readable,private&${q}${FILES[reader]}&order=path&limit=201&offset=${offset}`,
  );
  return { files: rows.slice(0, 200), next: rows.length > 200 ? offset + 200 : null };
}

export type VaultText = { ok: true; title: string; text: string; offset: number; next: number | null } | { ok: false; error: string };

/** Up to `max` characters of a file from `offset`. A private file looks missing to anyone but the owner. */
export async function readVaultText(path: string, reader: VaultReader, offset: number, max: number): Promise<VaultText> {
  const p = encodeURIComponent(path);
  const [file] = await call<VaultFile[]>(`vault_files?select=path,title,bytes,readable,private&path=eq.${p}${FILES[reader]}`);
  if (!file) return { ok: false, error: `No file at ${path}. Use knowledge_search or knowledge_list to find the path.` };
  if (!file.readable) return { ok: false, error: `${path} is a picture, video or other file that can't be read as text.` };
  // Chunks are at most CHUNK_MAX characters, so this window always covers [offset, offset + max).
  const rows = await call<{ start_at: number; body: string }[]>(
    `vault_chunks?select=start_at,body&path=eq.${p}&audience=${AUDIENCE[reader]}&start_at=gt.${offset - CHUNK_MAX}&start_at=lt.${offset + max + 1}&order=start_at`,
  );
  const base = rows[0]?.start_at ?? 0;
  const all = rows.map((r) => r.body).join("");
  const text = all.slice(Math.max(0, offset - base), offset - base + max);
  return { ok: true, title: file.title, text, offset, next: base + all.length > offset + max ? offset + max : null };
}
/** Same number as in scripts/vault-index.mjs. */
export const CHUNK_MAX = 6000;

export interface VaultState {
  commit: string;
  finished_at: string;
  redacted: string[];
}
export const vaultState = async () => (await call<VaultState[]>("vault_index_state?select=commit,finished_at,redacted&limit=1"))[0] ?? null;

/**
 * Who a DAD MCP connection belongs to and what it may read (table dad_mcp_connections, migration 0170).
 * People connect an app by approving it while signed in with Google (/api/oauth/dad-consent). The
 * allowlist is checked again on every call, so removing an email cuts its connections off too.
 *
 * Admins and campaign managers can connect. The role is looked up on every call too, and decides the
 * lookups: a manager gets src/lib/dad-mcp/manager-tools.ts and nothing else.
 *
 * Private vault pages are for the owner only: DAD_OWNER_EMAILS (Vercel env, comma-separated). With it
 * unset, nobody reads them. Emails never go in this repo: it is public.
 */
import { createHash, randomBytes } from "node:crypto";
import { mayConnectClaude, type DadRole } from "@/lib/dad-roles";
import { isOwnerEmail, roleForEmail } from "@/lib/dad-session";
import { SUPABASE_URL } from "@/lib/supabase";

export const DAD_MCP_PATH = "/api/dad-mcp/mcp";
export const DAD_MCP_SCOPE = "dad.read";
const ACCESS_SECONDS = 60 * 60; // short: Claude renews it by itself
const REFRESH_SECONDS = 60 * 60 * 24 * 90;

type Env = Record<string, string | undefined>;

/** Moved to dad-session.ts so the "Waiting on you" tab can use it too. */
export { isOwnerEmail };

/** Is this authorization request for the DAD MCP? `resource` decides when sent; the scope only when it isn't. */
export function wantsDadMcp(p: { resource?: string | null; scope?: string | null }, origin: string): boolean {
  if (p.resource) return p.resource.replace(/\/+$/, "") === `${origin}${DAD_MCP_PATH}`;
  return (p.scope ?? "").split(/\s+/).includes(DAD_MCP_SCOPE);
}

/**
 * Anyone can register a client, so the approval only ever returns to Claude itself or to an app on the
 * person's own computer (Claude Code). Otherwise a stranger's link plus one click would hand them the vault.
 */
export function isTrustedReturn(uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.username || u.password) return false;
  if (u.protocol === "https:") return u.port === "" && (u.hostname === "claude.ai" || u.hostname === "claude.com");
  return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

/** The image MCP spends our Gemini budget, so only the owner connects it. */
export const mayConnectImages = (email: string, env: Env = process.env): boolean => isOwnerEmail(email, env);

export interface ConnectionRow {
  id: string;
  account_email: string;
  client_name: string | null;
  created_at: string;
  last_used_at: string | null;
  refresh_expires_at: string;
}
const COLS = "id,account_email,client_name,created_at,last_used_at,refresh_expires_at";

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const iso = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

async function rest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!SUPABASE_URL || !key) throw new Error("Supabase env missing");
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    cache: "no-store",
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation" },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

export interface DadTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string;
}

function mint() {
  const accessToken = `dadmcp_${randomBytes(32).toString("base64url")}`;
  const refreshToken = `dadmcpr_${randomBytes(32).toString("base64url")}`;
  return {
    tokens: { accessToken, refreshToken, expiresIn: ACCESS_SECONDS, scope: DAD_MCP_SCOPE } satisfies DadTokens,
    cols: { access_hash: sha(accessToken), access_expires_at: iso(ACCESS_SECONDS), refresh_hash: sha(refreshToken), refresh_expires_at: iso(REFRESH_SECONDS) },
  };
}

export async function createConnection(p: { email: string; clientId: string; clientName: string | null }): Promise<DadTokens> {
  const { tokens, cols } = mint();
  await rest("dad_mcp_connections", {
    method: "POST",
    body: JSON.stringify({ account_email: p.email.toLowerCase(), client_id: p.clientId, client_name: p.clientName?.slice(0, 80) ?? null, ...cols }),
  });
  return tokens;
}

export const isDadRefreshToken = (t: string) => t.startsWith("dadmcpr_");

/** Swaps the tokens in one conditional update, so a refresh token works once. */
export async function refreshConnection(refreshToken: string, clientId: string): Promise<DadTokens | null> {
  const { tokens, cols } = mint();
  const rows = await rest<{ account_email: string }[]>(
    `dad_mcp_connections?refresh_hash=eq.${sha(refreshToken)}&client_id=eq.${encodeURIComponent(clientId)}&revoked_at=is.null&refresh_expires_at=gt.${encodeURIComponent(iso(0))}&select=account_email`,
    { method: "PATCH", body: JSON.stringify(cols) },
  );
  return rows[0] && mayConnectClaude(roleForEmail(rows[0].account_email)) ? tokens : null;
}

/** How much a person's connection reads. */
export type ConnectionLevel = "owner" | "admin" | "manager";
export function levelFor(email: string, env: Env = process.env): ConnectionLevel | null {
  const role: DadRole | null = roleForEmail(email, env);
  if (!mayConnectClaude(role)) return null;
  return role === "admin" && isOwnerEmail(email, env) ? "owner" : role;
}

/** What this access token may do, or null if it isn't a live connection of someone still allowed to connect. */
export async function accessForToken(token: string): Promise<{ id: string; level: ConnectionLevel } | null> {
  if (!token.startsWith("dadmcp_")) return null;
  const rows = await rest<{ id: string; account_email: string; last_used_at: string | null }[]>(
    `dad_mcp_connections?access_hash=eq.${sha(token)}&revoked_at=is.null&access_expires_at=gt.${encodeURIComponent(iso(0))}&select=id,account_email,last_used_at`,
  );
  const row = rows[0];
  const level = row ? levelFor(row.account_email) : null;
  if (!row || !level) return null;
  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 60_000) {
    await rest(`dad_mcp_connections?id=eq.${row.id}&select=id`, { method: "PATCH", body: JSON.stringify({ last_used_at: iso(0) }) }).catch(() => {});
  }
  return { id: row.id, level };
}

/** Narrows a read or a disconnect to one person's own connections. */
const only = (email?: string) => (email === undefined ? "" : `&account_email=eq.${encodeURIComponent(email.toLowerCase())}`);

export async function listConnections(email?: string): Promise<ConnectionRow[]> {
  return rest<ConnectionRow[]>(
    `dad_mcp_connections?select=${COLS}&revoked_at=is.null&refresh_expires_at=gt.${encodeURIComponent(iso(0))}${only(email)}&order=created_at.desc`,
  );
}

export async function revokeConnection(id: string, email?: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const rows = await rest<{ id: string }[]>(`dad_mcp_connections?id=eq.${id}&revoked_at=is.null${only(email)}&select=id`, {
    method: "PATCH",
    body: JSON.stringify({ revoked_at: iso(0) }),
  });
  return rows.length > 0;
}

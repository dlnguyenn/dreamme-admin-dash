import { managerMayReach } from "./dad-roles";
import { devBypassActive, getRequestAccount, isOwnerEmail, type DadAccount } from "./dad-session";

function headerToken(req: Request): string {
  return (
    req.headers.get("x-dreamme-secret") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    ""
  );
}

/** Scripts, n8n and crons: the ingest token or the cron secret. */
export function checkServerToken(req: Request): boolean {
  const secret = process.env.INGEST_TOKEN ?? "";
  const cron = process.env.CRON_SECRET ?? "";
  const header = headerToken(req);
  if (secret !== "" && header === secret) return true;
  if (cron !== "" && header === cron) return true;
  return false;
}

/** A signed-in account this route answers. A manager only gets the routes listed in dad-roles.ts. */
function accountFor(req: Request): DadAccount | null {
  const a = getRequestAccount(req);
  if (a?.role === "manager" && !managerMayReach(new URL(req.url).pathname)) return null;
  return a;
}

/**
 * Every DAD API route's gate: a server token, or a signed-in person or Claude
 * session (any role; managers only on their own routes). The old "same origin" fallback is gone: an Origin header
 * can be faked by anyone, so it never proved the caller was the dashboard.
 */
export function checkIngestAuth(req: Request): boolean {
  if (checkServerToken(req)) return true;
  if (accountFor(req)) return true;
  return devBypassActive(req);
}

/** Like checkIngestAuth, but only an admin gets in: viewers and managers are refused. */
export function checkAdminAuth(req: Request): boolean {
  if (checkServerToken(req)) return true;
  if (getRequestAccount(req)?.role === "admin") return true;
  return devBypassActive(req);
}

/** The creator tabs' routes: admins and campaign managers, not viewers. */
export function checkCreatorAuth(req: Request): boolean {
  if (checkAdminAuth(req)) return true;
  return accountFor(req)?.role === "manager";
}

/** The MCP connectors tab: admins and campaign managers. The route shows a manager only what is theirs. */
export function checkConnectAuth(req: Request): boolean {
  if (checkAdminAuth(req)) return true;
  return accountFor(req)?.role === "manager";
}

/** The signed-in account for this request (null for tokens and strangers). */
export function requestAccount(req: Request): DadAccount | null {
  const a = getRequestAccount(req);
  if (a) return a;
  if (devBypassActive(req)) return { kind: "dev", name: "localhost", role: "admin" };
  return null;
}

/**
 * Is this account the owner? A Google sign-in listed in DAD_OWNER_EMAILS, or the localhost dev bypass. A Claude
 * key is never the owner: it says which computer is asking, not who (as with private vault pages).
 */
export function isOwnerAccount(a: DadAccount | null, env: Record<string, string | undefined> = process.env): boolean {
  if (!a) return false;
  if (a.kind === "dev") return true;
  return a.kind === "google" && isOwnerEmail(a.name, env);
}

/**
 * The owner-only routes ("Waiting on you"): 200 for the owner, 403 for anyone else signed in, 401 for nobody.
 * No server-token path: the vault job has its own route.
 */
export function ownerAuthStatus(req: Request): 200 | 401 | 403 {
  const a = requestAccount(req);
  if (!a) return 401;
  return isOwnerAccount(a) ? 200 : 403;
}

export function checkCronAuth(req: Request): boolean {
  const cron = process.env.CRON_SECRET ?? "";
  if (!cron) return false;
  const header =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    req.headers.get("x-cron-secret") ??
    "";
  return header === cron;
}

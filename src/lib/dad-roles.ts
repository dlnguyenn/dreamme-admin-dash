/**
 * What each kind of account may open. Shared by the menu (client) and the API
 * gates (server), so it holds no secrets and imports nothing.
 *
 *   admin    everything
 *   manager  runs the UGC campaigns: the creator tabs plus the content tabs
 *   user     viewer: the content tabs
 *
 * A manager is refused by default on the server: only the routes below answer.
 */
export type DadRole = "admin" | "manager" | "user";

export function parseRole(v: unknown): DadRole {
  return v === "admin" || v === "manager" ? v : "user";
}

/** Admin-only tabs a manager also sees. */
export const MANAGER_TABS: readonly string[] = ["creators", "creator-pipeline", "creator-performance"];

export function canSeeTab(role: DadRole, tab: { id: string; adminOnly?: boolean }): boolean {
  if (role === "admin" || !tab.adminOnly) return true;
  return role === "manager" && MANAGER_TABS.includes(tab.id);
}

/** Routes behind the three creator tabs. They use checkCreatorAuth. */
export const CREATOR_ROUTES: readonly string[] = [
  "/api/creative-pipeline",
  "/api/creator-check",
  "/api/creator-inbox",
  "/api/creator-leads",
  "/api/creator-performance",
  "/api/creator-ratings",
  "/api/creator-raws",
  "/api/creator-submissions",
  "/api/creator-team",
  "/api/creators-needs-me",
];

/** Routes behind Content Pipeline, Caption Library, Hook Analytics and Resources. */
export const CONTENT_ROUTES: readonly string[] = [
  "/api/deliveries/before",
  "/api/generate/before-photo",
  "/api/generate/caption",
  "/api/generate/hooks",
  "/api/modify/image",
  "/api/personas/references",
  "/api/resources",
  "/api/scrape/tiktok",
];

/** True for a listed route or anything under it ("/api/resources/abc"). */
export function managerMayReach(pathname: string): boolean {
  return [...CREATOR_ROUTES, ...CONTENT_ROUTES].some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

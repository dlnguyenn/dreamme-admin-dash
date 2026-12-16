import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkAdminAuth, checkCreatorAuth, checkIngestAuth } from "@/lib/auth-ingest";
import { CONNECT_ROUTES, CONTENT_ROUTES, CREATOR_ROUTES, MANAGER_TABS, canSeeTab, managerMayReach, parseRole } from "@/lib/dad-roles";
import { SESSION_COOKIE, newGoogleSession, roleForEmail, signToken } from "@/lib/dad-session";

const ENV = {
  DAD_SESSION_SECRET: "test-secret",
  DAD_ADMIN_EMAILS: "admin@example.test",
  DAD_MANAGER_EMAILS: "Manager@example.test, admin@example.test, both@example.test",
  DAD_VIEWER_EMAILS: "viewer@example.test, both@example.test",
};

function as(who: string, path: string) {
  const cookie = `${SESSION_COOKIE}=${encodeURIComponent(signToken(newGoogleSession(`${who}@example.test`), "test-secret"))}`;
  return new Request(`https://dash.example.test${path}`, { headers: { cookie } });
}

function apiRoutes(dir = "src/app/api"): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? apiRoutes(p) : f === "route.ts" ? [p] : [];
  });
}

const toUrl = (file: string) => file.replace(/\\/g, "/").replace("src/app", "").replace("/route.ts", "");

afterEach(() => vi.unstubAllEnvs());

describe("campaign manager role", () => {
  it("comes from its own list, below admin and above viewer", () => {
    expect(roleForEmail("manager@example.test", ENV)).toBe("manager");
    expect(roleForEmail("admin@example.test", ENV)).toBe("admin");
    expect(roleForEmail("both@example.test", ENV)).toBe("manager");
    expect(roleForEmail("manager@example.test", { ...ENV, DAD_MANAGER_EMAILS: "" })).toBeNull();
    expect(parseRole("owner")).toBe("user");
  });

  it("sees the creator tabs and what a viewer sees, nothing else", () => {
    for (const id of MANAGER_TABS) {
      expect(canSeeTab("manager", { id, adminOnly: true })).toBe(true);
      expect(canSeeTab("user", { id, adminOnly: true })).toBe(false);
    }
    for (const id of ["overview", "spend", "support", "comments", "organic-pipeline", "clippers", "knowledge"]) {
      expect(canSeeTab("manager", { id, adminOnly: true })).toBe(false);
      expect(canSeeTab("admin", { id, adminOnly: true })).toBe(true);
    }
    expect(canSeeTab("manager", { id: "content" })).toBe(true);
  });

  it("gets its own routes and is refused everything else, whichever gate a route uses", () => {
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
    for (const r of CREATOR_ROUTES) {
      expect(checkCreatorAuth(as("manager", r))).toBe(true);
      expect(checkCreatorAuth(as("admin", r))).toBe(true);
      expect(checkCreatorAuth(as("viewer", r))).toBe(false);
      expect(checkCreatorAuth(as("stranger", r))).toBe(false);
    }
    for (const r of CONTENT_ROUTES) expect(checkIngestAuth(as("manager", r))).toBe(true);
    const others = apiRoutes().map(toUrl).filter((u) => !managerMayReach(u));
    expect(others.length).toBeGreaterThan(80);
    for (const u of others) {
      expect(checkIngestAuth(as("manager", u))).toBe(false);
      expect(checkCreatorAuth(as("manager", u))).toBe(false);
      expect(checkAdminAuth(as("manager", u))).toBe(false);
    }
    expect(checkAdminAuth(as("manager", "/api/creator-team"))).toBe(false);
    expect(managerMayReach("/api/resources/abc")).toBe(true);
    expect(managerMayReach("/api/resources-private")).toBe(false);
    expect(managerMayReach("/api/overview/creators")).toBe(false);
  });

  it("every route using checkCreatorAuth is on the creator list, and the other way round", () => {
    const using = apiRoutes().filter((f) => readFileSync(f, "utf8").includes("checkCreatorAuth(")).map(toUrl);
    expect(using.sort()).toEqual([...CREATOR_ROUTES].sort());
    const connect = apiRoutes().filter((f) => readFileSync(f, "utf8").includes("checkConnectAuth(")).map(toUrl);
    expect(connect).toEqual([...CONNECT_ROUTES]);
  });
});

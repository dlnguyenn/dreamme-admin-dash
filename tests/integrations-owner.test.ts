import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DELETE, GET } from "@/app/api/integrations/meta/route";
import { GET as start } from "@/app/api/oauth/meta/start/route";
import { GET as callback } from "@/app/api/oauth/meta/callback/route";
import { newClaudeSession, newGoogleSession, sessionSecret, signToken } from "@/lib/dad-session";

const meta = vi.hoisted(() => ({ disconnectAll: vi.fn(), saveConnection: vi.fn() }));
vi.mock("@/lib/meta-oauth", async (load) => ({
  ...(await load<typeof import("@/lib/meta-oauth")>()),
  metaOAuthConfigured: () => true,
  getConnectionPublic: async () => ({ connected: true }),
  exchangeCodeForToken: async () => "short",
  exchangeForLongLived: async () => ({ token: "long", expiresInSec: 1 }),
  fetchIdentityAndAdAccounts: async () => ({}),
  fetchGrantedScopes: async () => ["ads_read"],
  ...meta,
}));

const O = "https://dad.example.test";
const google = (email: string) => `dad_session=${signToken(newGoogleSession(email), sessionSecret())}`;
const req = (path: string, cookie = "", init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(O + path, { ...init, headers: { ...init.headers, cookie } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("DAD_SESSION_SECRET", "test-secret");
  vi.stubEnv("META_OAUTH_STATE_SECRET", "state-secret");
  vi.stubEnv("META_OAUTH_APP_ID", "1");
  vi.stubEnv("INGEST_TOKEN", "script-token");
  vi.stubEnv("DAD_ADMIN_EMAILS", "owner@example.test,mate@example.test");
  vi.stubEnv("DAD_OWNER_EMAILS", "owner@example.test");
});
afterEach(() => vi.unstubAllEnvs());

async function finish(cookie: string) {
  const begun = await start(req("/api/oauth/meta/start", google("owner@example.test")));
  const state = begun.cookies.get("meta_oauth_state")!.value;
  return callback(req(`/api/oauth/meta/callback?code=c&state=${encodeURIComponent(state)}`, `meta_oauth_state=${state}; ${cookie}`));
}

describe("the Facebook connection belongs to the owner", () => {
  it("lets the owner see it, connect and disconnect without a password", async () => {
    const me = google("owner@example.test");
    expect((await GET(req("/api/integrations/meta", me))).status).toBe(200);
    expect((await start(req("/api/oauth/meta/start", me))).headers.get("location")).toContain("facebook.com");
    expect((await finish(me)).headers.get("location")).toContain("meta=connected");
    expect(meta.saveConnection).toHaveBeenCalledOnce();
    expect((await DELETE(req("/api/integrations/meta", me, { method: "DELETE" }))).status).toBe(200);
    expect(meta.disconnectAll).toHaveBeenCalledOnce();
  });

  it("refuses everyone else, the old password included", async () => {
    const claude = `dad_session=${signToken(newClaudeSession("k", "PC"), sessionSecret())}`;
    for (const [cookie, status] of [["", 401], [google("mate@example.test"), 403], [claude, 403]] as const) {
      const old = { headers: { "x-admin-password": "dreammeAdmin", "x-dreamme-secret": "script-token" } };
      expect((await GET(req("/api/integrations/meta?admin=dreammeAdmin", cookie, old))).status).toBe(status);
      expect((await DELETE(req("/api/integrations/meta?admin=dreammeAdmin", cookie, { method: "DELETE", ...old }))).status).toBe(status);
      const begun = await start(req("/api/oauth/meta/start?admin=dreammeAdmin", cookie, old));
      expect(begun.headers.get("location")).toContain(`${O}/?tab=integrations&meta=error`);
      expect(begun.cookies.get("meta_oauth_state")).toBeUndefined();
      expect((await finish(cookie)).headers.get("location")).toContain("meta=error");
    }
    expect(meta.disconnectAll).not.toHaveBeenCalled();
    expect(meta.saveConnection).not.toHaveBeenCalled();
  });
});

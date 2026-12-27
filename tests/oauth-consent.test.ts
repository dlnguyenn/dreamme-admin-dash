import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as authorize } from "@/app/api/oauth/authorize/route";
import { GET as consent, POST as answer } from "@/app/api/oauth/dad-consent/route";
import { newClaudeSession, newGoogleSession, sessionSecret, signToken } from "@/lib/dad-session";

const O = "https://dad.example.test";
const mcp = vi.hoisted(() => ({ codes: [] as Record<string, unknown>[], redirect: "https://claude.ai/api/mcp/auth_callback" }));
vi.mock("@/lib/mcp-oauth", async (load) => ({
  ...(await load<typeof import("@/lib/mcp-oauth")>()),
  oauthConfigured: () => true,
  getClient: async () => ({ client_id: "c", client_name: "Claude", redirect_uris: [mcp.redirect] }),
  createAuthorizationCode: async (p: Record<string, unknown>) => (mcp.codes.push(p), "the-code"),
}));

beforeEach(() => {
  mcp.codes.length = 0;
  mcp.redirect = "https://claude.ai/api/mcp/auth_callback";
  vi.stubEnv("DAD_SESSION_SECRET", "test-secret");
  vi.stubEnv("DAD_ADMIN_EMAILS", "owner@example.test,mate@example.test");
  vi.stubEnv("DAD_MANAGER_EMAILS", "manager@example.test");
  vi.stubEnv("DAD_OWNER_EMAILS", "owner@example.test");
});
afterEach(() => vi.unstubAllEnvs());

const as = (email: string) => `dad_session=${signToken(newGoogleSession(email), sessionSecret())}`;
const claude = () => `dad_session=${signToken(newClaudeSession("k", "PC"), sessionSecret())}`;

async function start(path: string, scope: string) {
  const q = new URLSearchParams({ client_id: "c", redirect_uri: mcp.redirect, response_type: "code", code_challenge: "x", code_challenge_method: "S256", state: "s", scope, resource: O + path });
  const res = await authorize(new Request(`${O}/api/oauth/authorize?${q}`));
  return { res, request: (res.headers.get("set-cookie") ?? "").split(";")[0] };
}
const image = () => start("/api/mcp/image", "mcp");
const look = (cookie: string) => consent(new Request(`${O}/api/oauth/dad-consent`, { headers: { cookie } }));
const press = (cookie: string, fields: Record<string, string>, origin = O) =>
  answer(new Request(`${O}/api/oauth/dad-consent`, { method: "POST", headers: { cookie, origin }, body: new URLSearchParams(fields) }));
const idOn = (html: string) => /name="id" value="([^"]+)"/.exec(html)![1];

describe("connecting the image MCP", () => {
  it("never shows a password, and sends a signed-out person to Google", async () => {
    const { res, request } = await image();
    expect(res.headers.get("location")).toBe(`${O}/api/oauth/dad-consent`);
    expect((await look(request)).headers.get("location")).toContain("/api/auth/google/start");
  });

  it("lets the owner approve, for an image token only", async () => {
    const { request } = await image();
    const cookie = `${request}; ${as("owner@example.test")}`;
    const html = await (await look(cookie)).text();
    expect(html).toContain("DAD Image Studio");
    expect(html).not.toContain("<dt>Vault</dt>");
    const res = await press(cookie, { id: idOn(html), email: "owner@example.test", answer: "connect" });
    expect(res.headers.get("location")).toBe("https://claude.ai/api/mcp/auth_callback?code=the-code&state=s");
    expect(mcp.codes[0]).toMatchObject({ scope: "mcp", accountEmail: "owner@example.test" });
    expect(mcp.codes[0].resource).toBeUndefined();
  });

  it("refuses everyone else, on the page and on the button", async () => {
    const { request } = await image();
    const id = idOn(await (await look(`${request}; ${as("owner@example.test")}`)).text());
    for (const [who, email] of [[as("mate@example.test"), "mate@example.test"], [as("manager@example.test"), "manager@example.test"], [claude(), "PC"]]) {
      expect((await look(`${request}; ${who}`)).status).toBe(403);
      await press(`${request}; ${who}`, { id, email, answer: "connect" });
    }
    await press(request, { id, email: "owner@example.test", answer: "connect" });
    expect(mcp.codes).toEqual([]);
  });

  it("refuses another site's form, a wrong id and a stranger's app", async () => {
    const { request } = await image();
    const cookie = `${request}; ${as("owner@example.test")}`;
    const id = idOn(await (await look(cookie)).text());
    expect((await press(cookie, { id, email: "owner@example.test", answer: "connect" }, "https://evil.test")).status).toBe(403);
    expect((await press(cookie, { id: "nope", email: "owner@example.test", answer: "connect" })).status).toBe(400);
    mcp.redirect = "https://evil.test/callback";
    expect((await image()).res.status).toBe(403);
    expect(mcp.codes).toEqual([]);
  });
});

describe("connecting the DAD", () => {
  it("still lets any admin approve, for the DAD only", async () => {
    const { request } = await start("/api/dad-mcp/mcp", "dad.read");
    const cookie = `${request}; ${as("mate@example.test")}`;
    const html = await (await look(cookie)).text();
    expect(html).toContain("<dt>Vault</dt>");
    await press(cookie, { id: idOn(html), email: "mate@example.test", answer: "connect" });
    expect(mcp.codes[0]).toMatchObject({ scope: "dad.read", resource: `${O}/api/dad-mcp/mcp` });
  });
});

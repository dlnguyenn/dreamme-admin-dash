import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Feature Requests list: GET /api/feature-requests with Supabase stubbed
 * at fetch, and the client call that reads it.
 */

const SUPABASE = "https://internal.supabase.test";
const SERVICE_KEY = "service-key-for-tests";
const TOKEN = "ingest-token-for-tests";
const URL_ = "https://dash.test/api/feature-requests";

const fetchMock = vi.fn();

async function loadRoute() {
  vi.resetModules();
  return import("@/app/api/feature-requests/route");
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
  vi.stubEnv("DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY);
  vi.stubEnv("INGEST_TOKEN", TOKEN);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/feature-requests", () => {
  it("refuses a caller with no sign-in and never reads the table", async () => {
    const { GET } = await loadRoute();
    const res = await GET(new Request(URL_, { headers: { origin: "https://dash.test" } }));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns the rows newest first, read with the server key", async () => {
    const rows = [{ id: "b" }, { id: "a" }];
    fetchMock.mockResolvedValue(Response.json(rows));
    const { GET } = await loadRoute();
    const res = await GET(new Request(URL_, { headers: { "x-dreamme-secret": TOKEN } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, requests: rows });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${SUPABASE}/rest/v1/feature_requests?select=*&order=created_at.desc`);
    expect(init.headers.apikey).toBe(SERVICE_KEY);
  });

  it("answers 500 when the read fails", async () => {
    fetchMock.mockResolvedValue(new Response("nope", { status: 503 }));
    const { GET } = await loadRoute();
    const res = await GET(new Request(URL_, { headers: { "x-dreamme-secret": TOKEN } }));
    expect(res.status).toBe(500);
    expect((await res.json()).ok).toBe(false);
  });
});

describe("API.fetchFeatureRequests", () => {
  it("reads the route and shows its error", async () => {
    const { API } = await import("@/lib/supabase");
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true, requests: [] }));
    expect(await API.fetchFeatureRequests()).toEqual([]);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/feature-requests");

    fetchMock.mockResolvedValueOnce(
      Response.json({ ok: false, error: "unauthorized" }, { status: 401 }),
    );
    await expect(API.fetchFeatureRequests()).rejects.toThrow("unauthorized");
  });
});

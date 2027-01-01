import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ ok: true }));
vi.mock("@/lib/auth-ingest", () => ({ checkAdminAuth: () => auth.ok }));

const row = { no: 7, started_at: "2027-01-03T10:00:00Z", seen_at: "2027-01-03T10:01:00Z", ad_id: "120251505959600622", device: "iPhone", app: "Facebook", plan: null, path: [["start", 900]] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

async function get(url = "http://x/api/web-quiz?days=7") {
  vi.resetModules();
  const { GET } = await import("@/app/api/web-quiz/route");
  const res = await GET(new Request(url));
  return { status: res.status, body: await res.json() };
}

describe("GET /api/web-quiz", () => {
  let calls: string[];
  let visits: () => Response;
  let ads: () => Response;
  beforeEach(() => {
    auth.ok = true;
    calls = [];
    visits = () => json([row]);
    ads = () => json([{ ad_id: row.ad_id, ad_name: "New name" }, { ad_id: row.ad_id, ad_name: "Old name" }]);
    vi.stubEnv("CONSUMER_SUPABASE_URL", "http://consumer");
    vi.stubEnv("CONSUMER_SERVICE_ROLE_KEY", "k");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://internal");
    vi.stubEnv("DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY", "k");
    vi.stubGlobal("fetch", async (u: string) => {
      calls.push(String(u));
      return String(u).includes("web_quiz_visits") ? visits() : ads();
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("refuses anyone who is not an admin, without reading anything", async () => {
    auth.ok = false;
    expect((await get()).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
  it("returns visits with the newest ad name, and asks only for the listed columns", async () => {
    const { body } = await get();
    expect(body.visits).toEqual([{ ...row, ad_name: "New name" }]);
    expect(calls[0]).toContain("select=no,started_at,seen_at,ad_id,device,app,plan,path&");
  });
  it("still shows visits when ad names cannot be read", async () => {
    ads = () => json({ message: "boom" }, 500);
    expect((await get()).body.visits[0].ad_name).toBeNull();
  });
  it("stops at the newest 10,000 and says there are more", async () => {
    visits = () => json(Array.from({ length: 1000 }, () => row));
    const { body } = await get();
    expect([body.visits.length, body.more]).toEqual([10_000, true]);
  });
  it("says recording has not started when the table is missing", async () => {
    visits = () => json({ code: "PGRST205" }, 404);
    expect((await get()).body).toMatchObject({ ok: true, notStarted: true, visits: [] });
  });
  it("falls back to 30 days on a bad range", async () => {
    expect((await get("http://x/api/web-quiz?days=9999")).body.days).toBe(30);
  });
});

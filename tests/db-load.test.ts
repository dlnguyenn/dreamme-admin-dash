import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coveringCache } from "@/lib/revenue-plan/covering-cache";

/** The dashboard's own reads were most of the load on its database (2026-12-12). These pin the request counts. */

describe("coveringCache", () => {
  const ROWS = ["2026-08-01", "2026-09-01", "2026-10-01"].map((d) => ({ at: `${d}T00:00:00+00:00` }));
  const since = (iso: string) => ROWS.filter((r) => Date.parse(r.at) >= Date.parse(iso));
  afterEach(() => vi.useRealTimers());

  it("serves a later start from an earlier read, and reads an earlier start itself", async () => {
    const read = vi.fn(async (s: string) => since(s));
    const get = coveringCache(read);
    expect(await get("2026-08-15T00:00:00Z")).toEqual(ROWS.slice(1));
    expect(await get("2026-09-01T00:00:00.000Z")).toEqual(ROWS.slice(1)); // the boundary row is included
    expect(await get("2026-09-02T00:00:00Z")).toEqual(ROWS.slice(2));
    expect(read).toHaveBeenCalledTimes(1);
    expect(await get("2026-08-01T00:00:00Z")).toEqual(ROWS);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("shares a read that is still running, and hands each caller its own array", async () => {
    const read = vi.fn(async (s: string) => since(s));
    const get = coveringCache(read);
    const [a, b] = await Promise.all([get("2026-08-01T00:00:00Z"), get("2026-08-01T00:00:00Z")]);
    expect(read).toHaveBeenCalledTimes(1);
    a.length = 0;
    expect(b).toHaveLength(3);
    expect(await get("2026-08-01T00:00:00Z")).toHaveLength(3);
  });

  it("reads again after the time limit", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async (s: string) => since(s));
    const get = coveringCache(read, 1000);
    await get("2026-08-01T00:00:00Z");
    vi.advanceTimersByTime(1001);
    await get("2026-08-01T00:00:00Z");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("a failed wide read is not kept and does not fail a narrower caller", async () => {
    const read = vi.fn(async (s: string) => since(s));
    read.mockRejectedValueOnce(new Error("timeout"));
    const get = coveringCache(read);
    const wide = get("2026-08-01T00:00:00Z");
    const narrow = get("2026-09-15T00:00:00Z");
    await expect(wide).rejects.toThrow("timeout");
    expect(await narrow).toEqual(ROWS.slice(2));
    expect(await get("2026-08-01T00:00:00Z")).toEqual(ROWS);
  });
});

describe("reads against the database", () => {
  const ENV = { NEXT_PUBLIC_SUPABASE_URL: "https://internal.test", DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY: "svc" };
  let urls: string[];
  const uuid = (i: number) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`;
  /** Answer each request with `rows(url)`; HEAD counts answer 7. */
  const serve = (rows: (url: string) => unknown[]) =>
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      urls.push(url);
      if (init?.method === "HEAD") return new Response(null, { status: 200, headers: { "content-range": "0-0/7" } });
      return new Response(JSON.stringify(rows(url)), { status: 200 });
    }));

  beforeEach(() => {
    vi.resetModules();
    urls = [];
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sbAll asks for one page when one page is enough, and keeps order across waves", async () => {
    const { sbAll } = await import("@/lib/revenue-plan/db");
    const table = (n: number) => (url: string) => {
      const offset = Number(url.match(/offset=(\d+)/)![1]);
      return Array.from({ length: Math.max(0, Math.min(1000, n - offset)) }, (_, i) => offset + i);
    };
    serve(table(3));
    expect(await sbAll("internal", "t?order=id")).toEqual([0, 1, 2]);
    expect(urls).toHaveLength(1);
    serve(table(5500));
    expect(await sbAll("internal", "t?order=id")).toEqual(Array.from({ length: 5500 }, (_, i) => i));
    await expect(sbAll("internal", "t?order=id", 5)).rejects.toThrow("more than 5000 rows");
  });

  it("looking up one draft experiment reads nothing", async () => {
    serve(() => []);
    const { loadExperiment } = await import("@/lib/revenue-plan/experiments-data");
    const r = await loadExperiment("price-plan", new Date("2026-12-12T00:00:00Z"));
    expect(r?.status).toBe("draft");
    expect(urls).toHaveLength(0);
  });

  const charge = (type: string, at: string) => ({ type, app_user_id: uuid(1), original_transaction_id: "t1", event_at: at, price_usd: "9.99", product_id: "p", expiration_at: null });

  it("charges are shared unless the caller needs them fresh, and say which were first purchases", async () => {
    serve(() => [charge("INITIAL_PURCHASE", "2026-11-01T00:00:00Z"), charge("RENEWAL", "2026-12-01T00:00:00Z")]);
    const { fetchCharges } = await import("@/lib/revenue-plan/value-per-trial-data");
    expect((await fetchCharges("2026-08-01T00:00:00Z")).map((c) => c.first)).toEqual([true, false]);
    expect(await fetchCharges("2026-11-15T00:00:00Z")).toHaveLength(1);
    expect(urls).toHaveLength(1);
    await fetchCharges("2026-11-15T00:00:00Z", { fresh: true });
    expect(urls).toHaveLength(2);
  });

  it("sources and onboarding counts are asked once per sync, and again after the next one", async () => {
    let synced = "2026-01-01T06:30:00Z";
    serve((url) =>
      url.includes("select=synced_at")
        ? [{ synced_at: synced }]
        : url.match(/in\.\(([^)]*)\)/)![1].split(",").filter((id) => id !== uuid(2)).map((id) => ({ user_id: id, referral_source: id === uuid(3) ? null : "tiktok" })),
    );
    const { clearSourceStatusCache, countOnboardings, loadSources, sourceStatus } = await import("@/lib/revenue-plan/user-sources");
    const ask = async () => {
      urls = [];
      const map = await loadSources([uuid(1), uuid(2), uuid(3)], "user_sources");
      await countOnboardings("2026-01-05T05:00:00Z", "2026-01-12T05:00:00Z", "user_sources");
      expect([...map]).toEqual([[uuid(1), "tiktok"], [uuid(3), null]]); // 2 has no row: absent, not null
      return urls.length;
    };
    await sourceStatus();
    expect(await ask()).toBe(3);
    expect(await ask()).toBe(0);
    urls = [];
    await loadSources([uuid(1), uuid(4)], "user_sources");
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain(`in.(${uuid(4)})`);

    clearSourceStatusCache();
    synced = new Date().toISOString(); // a sync is under way: answers may be half old, so none are kept
    await sourceStatus();
    expect(await ask()).toBe(3);
    expect(await ask()).toBe(3);
  });
});

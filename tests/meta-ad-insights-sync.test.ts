import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAdInsightsWithCreative, splitDateRange } from "@/lib/vendors/meta-ads";

const TOO_MUCH = {
  status: 500,
  body: { error: { code: 1, message: "Please reduce the amount of data you're asking for, then retry your request" } },
};
const UNAVAILABLE = {
  status: 400,
  body: { error: { code: 2, type: "OAuthException", message: "Service temporarily unavailable" } },
};

type Reply = { status: number; body: unknown };
let calls: URL[];

/** Answer Graph requests with `handler`; records every URL asked for. */
function graph(handler: (url: URL) => Reply) {
  calls = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input);
    calls.push(url);
    const r = handler(url);
    return new Response(JSON.stringify(r.body), { status: r.status });
  });
}

const isAds = (u: URL) => u.pathname.endsWith("/ads");
const range = (u: URL) => JSON.parse(u.searchParams.get("time_range")!) as { since: string; until: string };
const ok = (data: unknown[], next?: string): Reply => ({ status: 200, body: { data, paging: { next } } });
const row = (date: string, ad = "1") => ({ ad_id: ad, ad_name: "Ad", date_start: date, spend: "2.5", impressions: "10" });

async function run(over: Partial<Parameters<typeof fetchAdInsightsWithCreative>[0]> = {}) {
  const p = fetchAdInsightsWithCreative({
    accountId: "act_1",
    since: "2026-12-01",
    until: "2026-12-07",
    timeIncrement: 1,
    accessToken: "test-token",
    ...over,
  });
  p.catch(() => {}); // the assertion below reads it; avoid an unhandled rejection meanwhile
  await vi.runAllTimersAsync();
  return p;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("splitDateRange", () => {
  it("covers every day once, with a short last window", () => {
    expect(splitDateRange("2026-11-28", "2026-12-07", 7)).toEqual([
      { since: "2026-11-28", until: "2026-12-04" },
      { since: "2026-12-05", until: "2026-12-07" },
    ]);
    expect(splitDateRange("2026-12-07", "2026-12-07", 7)).toEqual([{ since: "2026-12-07", until: "2026-12-07" }]);
  });
});

describe("fetchAdInsightsWithCreative", () => {
  it("reads daily rows a week at a time and joins the ad's details", async () => {
    graph((u) => (isAds(u) ? ok([{ id: "1", status: "ACTIVE" }]) : ok([row(range(u).since)])));
    const rows = await run({ since: "2026-11-11", until: "2026-12-15" }); // the cron's 35 days
    expect(calls.filter((u) => !isAds(u)).map(range)).toHaveLength(5);
    expect(rows.map((r) => r.date)).toEqual(["2026-11-11", "2026-11-18", "2026-11-25", "2026-12-02", "2026-12-09"]);
    expect(rows[0]).toMatchObject({ ad_id: "1", status: "ACTIVE", spend: 2.5, impressions: 10 });
  });

  it("keeps a total over the whole range in one request", async () => {
    graph((u) => (isAds(u) ? ok([]) : ok([row("2026-11-11")])));
    await run({ since: "2026-11-11", until: "2026-12-15", timeIncrement: "all_days" });
    expect(calls.filter((u) => !isAds(u)).map(range)).toEqual([{ since: "2026-11-11", until: "2026-12-15" }]);
  });

  it("asks for smaller pages when Meta says the request is too big", async () => {
    graph((u) => {
      if (!isAds(u)) return ok([]);
      return Number(u.searchParams.get("limit")) > 25 ? TOO_MUCH : ok([{ id: "1" }]);
    });
    await run();
    expect(calls.filter(isAds).map((u) => u.searchParams.get("limit"))).toEqual(["100", "50", "25"]);
  });

  it("shrinks mid-list without losing or repeating rows", async () => {
    graph((u) => {
      if (isAds(u)) return ok([]);
      const after = u.searchParams.get("after");
      if (!after) return ok([row("2026-12-01")], `${u.toString()}&after=p2`);
      if (after === "p2" && u.searchParams.get("limit") === "100") return TOO_MUCH;
      if (after === "p2") return ok([row("2026-12-02")], u.toString().replace("after=p2", "after=p3"));
      return ok([row("2026-12-03")]);
    });
    const rows = await run();
    expect(rows.map((r) => r.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(calls.at(-1)!.searchParams.get("limit")).toBe("50");
  });

  it("gives up with Meta's message when the smallest page is still too big", async () => {
    graph(() => TOO_MUCH);
    await expect(run({ maxRetries: 1 })).rejects.toThrow(/reduce the amount of data/);
    expect(calls.map((u) => u.searchParams.get("limit"))).toEqual(["100", "50", "25", "12", "10", "10"]);
  });

  it("retries 'Service temporarily unavailable', which Meta sends as a 400", async () => {
    let fails = 2;
    graph((u) => (isAds(u) && fails-- > 0 ? UNAVAILABLE : ok([])));
    await run();
    expect(calls.filter(isAds)).toHaveLength(3);
  });

  it("does not retry a real 400, such as an expired login", async () => {
    graph(() => ({ status: 400, body: { error: { code: 190, message: "expired" } } }));
    await expect(run()).rejects.toThrow(/code 190/);
    expect(calls).toHaveLength(1);
  });
});

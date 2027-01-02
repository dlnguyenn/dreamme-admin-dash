import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_ATTEMPTS,
  RETRY_BACKOFF_MS,
  STALE_CLAIM_MS,
  TOO_OLD_MS,
  claimDecision,
  isFirstPayment,
  isWebFirstPayment,
  matchKeys,
  nextStep,
  parseDeviceVersion,
  purchaseEvent,
  redactEvent,
  selectPurchases,
  webPurchaseEvent,
  type PurchaseLogRow,
  type PurchaseRow,
} from "@/lib/capi-purchase";

const { resolveMeta } = vi.hoisted(() => ({ resolveMeta: vi.fn() }));
vi.mock("@/lib/meta-resolve", () => ({ resolveMeta }));

const NOW = Date.parse("2026-12-22T12:00:00Z");
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

const EMAIL = "someone@example.com";
const EMAIL_SHA = "72497f475e4f76d0b28f57c73a084ece576d170874eba3ee2609d9afe4b71aab";
const ANON = "XZaaaaaaaa-1111-4111-8111-111111111111";
const IDFA = "BBBBBBBB-2222-4222-8222-222222222222";
const IDFV = "CCCCCCCC-3333-4333-8333-333333333333";
const IP = "203.0.113.7";
const ZEROS = "00000000-0000-0000-0000-000000000000";

const ATTRS: Record<string, string> = {
  $email: EMAIL,
  $fbAnonId: ANON,
  $idfa: IDFA,
  $idfv: IDFV,
  $ip: IP,
  $attConsentStatus: "authorized",
  $deviceVersion: "iPhone18,2-iOS-Version 27.2.1 (Build 24B156)",
};
/** RevenueCat's attribute shape; undefined removes a key. */
const attrs = (over: Record<string, string | undefined> = {}) =>
  Object.fromEntries(
    Object.entries({ ...ATTRS, ...over })
      .filter(([, v]) => v !== undefined)
      .map(([k, value]) => [k, { value, updated_at_ms: 1 }]),
  );

const row = (over: Partial<PurchaseRow> = {}): PurchaseRow => ({
  id: "evt-1",
  type: "INITIAL_PURCHASE",
  period_type: "NORMAL",
  store: "APP_STORE",
  environment: "PRODUCTION",
  product_id: "yearly",
  original_transaction_id: "9000001",
  price_usd: 69.306,
  event_at: iso(NOW - HOUR),
  received_at: iso(NOW - HOUR),
  is_trial_conversion: null,
  is_family_share: false,
  attrs: attrs(),
  ...over,
});
const conversion = (over: Partial<PurchaseRow> = {}) => row({ type: "RENEWAL", is_trial_conversion: true, ...over });
const select = (rows: PurchaseRow[], cutoff = NOW - 24 * HOUR) => selectPurchases(rows, { now: NOW, cutoff });

describe("isFirstPayment", () => {
  it.each([
    ["a direct buy", row()],
    ["a trial conversion", conversion()],
    ["a trial conversion flagged as text", conversion({ is_trial_conversion: "true" })],
    ["a missing family-share flag", row({ is_family_share: null })],
  ])("keeps %s", (_n, r) => expect(isFirstPayment(r)).toBe(true));

  it.each([
    ["a plain renewal", conversion({ is_trial_conversion: false })],
    ["a renewal with no flag", conversion({ is_trial_conversion: undefined })],
    ["a renewal in a trial period", conversion({ period_type: "TRIAL" })],
    ["a trial start", row({ period_type: "TRIAL" })],
    ["a pearl pack", row({ type: "NON_RENEWING_PURCHASE" })],
    ["a product change", row({ type: "PRODUCT_CHANGE" })],
    ["a promotional store", row({ store: "PROMOTIONAL" })],
    ["a promotional period", row({ period_type: "PROMOTIONAL" })],
    ["sandbox", row({ environment: "SANDBOX" })],
    ["Play Store", row({ store: "PLAY_STORE" })],
    ["price 0", row({ price_usd: 0 })],
    ["no price", row({ price_usd: null })],
    ["family share", row({ is_family_share: true })],
    ["no transaction id", row({ original_transaction_id: null })],
  ])("drops %s", (_n, r) => expect(isFirstPayment(r)).toBe(false));
});

describe("selectPurchases", () => {
  it("keeps one payment per transaction, the earliest", () => {
    const items = select([row({ id: "late" }), conversion({ id: "early", event_at: iso(NOW - 2 * HOUR) })]);
    expect(items.map((i) => i.row.id)).toEqual(["early"]);
  });

  it("a later duplicate can't bring back a payment made before go-live", () => {
    expect(select([row({ event_at: iso(NOW - 3 * HOUR) }), row({ id: "evt-2" })], NOW - 2 * HOUR)).toEqual([]);
  });

  it("applies the go-live cutoff to the payment time", () => {
    const at = (ms: number) => select([row({ event_at: iso(ms), received_at: iso(ms) })], NOW - 2 * HOUR);
    expect(at(NOW - 2 * HOUR)).toHaveLength(1);
    expect(at(NOW - 2 * HOUR - 1)).toHaveLength(0);
  });

  it("drops a conversion whose webhook came before go-live though event_at is after", () => {
    const r = conversion({ received_at: iso(NOW - 3 * HOUR), event_at: iso(NOW + 5 * HOUR) });
    expect(select([r], NOW - 2 * HOUR)).toEqual([]);
  });

  it("dates a conversion billed ahead at the time we heard, never in the future", () => {
    const received = NOW - HOUR;
    const [item] = select([conversion({ received_at: iso(received), event_at: iso(NOW + 7 * HOUR) })]);
    expect(item.verdict).toBe("send");
    expect(item.event.event_time).toBe(received / 1000);
  });

  it("falls back to event_at without received_at, and clamps it to now", () => {
    expect(purchaseEvent(row({ received_at: null }), NOW).event_time).toBe((NOW - HOUR) / 1000);
    expect(purchaseEvent(row({ received_at: null, event_at: iso(NOW + HOUR) }), NOW).event_time).toBe(NOW / 1000);
  });

  it("closes payments older than 7 days minus an hour, except in a dry run", () => {
    const old = (ms: number) => [row({ event_at: iso(NOW - ms) })];
    expect(TOO_OLD_MS).toBe((7 * 24 - 1) * HOUR);
    expect(select(old(TOO_OLD_MS), 0)[0].verdict).toBe("send");
    expect(select(old(TOO_OLD_MS + 1), 0)[0].verdict).toBe("too_old");
    expect(selectPurchases(old(13 * 24 * HOUR), { now: NOW, cutoff: 0, skipTooOld: true })[0].verdict).toBe("send");
  });

  it("closes a payment with no email, anon id or IDFA", () => {
    const only = (a: PurchaseRow["attrs"]) => select([row({ attrs: a })])[0].verdict;
    expect(only(null)).toBe("no_match_key");
    // IP and IDFV alone are not enough; neither is an IDFA without consent.
    expect(only(attrs({ $email: undefined, $fbAnonId: undefined, $attConsentStatus: "denied" }))).toBe("no_match_key");
    expect(only(attrs({ $email: undefined, $fbAnonId: undefined }))).toBe("send");
    expect(only(attrs({ $email: undefined, $idfa: ZEROS }))).toBe("send");
    expect(only(attrs({ $fbAnonId: undefined, $idfa: ZEROS }))).toBe("send");
  });
});

describe("purchaseEvent", () => {
  it("is exactly the allow-listed payload", () => {
    expect(purchaseEvent(row(), NOW)).toEqual({
      event_name: "Purchase",
      event_time: (NOW - HOUR) / 1000,
      event_id: "purchase:9000001",
      action_source: "app",
      user_data: { em: [EMAIL_SHA], anon_id: ANON, madid: IDFA, client_ip_address: IP },
      custom_data: { value: 69.306, currency: "USD", content_type: "product", content_ids: ["yearly"] },
      app_data: {
        advertiser_tracking_enabled: 1,
        application_tracking_enabled: 1,
        vendor_id: IDFV,
        extinfo: ["i2", "com.dreamme.app", "1", "1.0", "27.2.1", "iPhone18,2", "", "", "", "0", "0", "0", "0", "0", "0", ""],
      },
    });
  });

  it("sends the USD price even when the row was paid in another currency", () => {
    const cad = { ...row(), price_in_purchased_currency: 99.99, currency: "CAD" };
    expect(purchaseEvent(cad, NOW).custom_data).toMatchObject({ value: 69.306, currency: "USD" });
  });

  it.each([
    ["authorized", 1],
    ["denied", 0],
    ["notDetermined", 0],
    ["restricted", 0],
    [undefined, 0],
    ["Authorized?", 0],
  ])("ATT %s → both tracking flags %i", (status, flag) => {
    const { app_data } = purchaseEvent(row({ attrs: attrs({ $attConsentStatus: status }) }), NOW);
    expect(app_data.advertiser_tracking_enabled).toBe(flag);
    expect(app_data.application_tracking_enabled).toBe(flag);
  });

  it("sends the IDFA only with consent, and only a real one", () => {
    const madid = (over: Record<string, string | undefined>) => purchaseEvent(row({ attrs: attrs(over) }), NOW).user_data.madid;
    expect(madid({})).toBe(IDFA);
    for (const over of [{ $idfa: ZEROS }, { $idfa: undefined }, { $idfa: "nope" }, { $attConsentStatus: "denied" }, { $attConsentStatus: undefined }]) {
      expect(madid(over)).toBeUndefined();
    }
  });

  it("hashes the email trimmed and lowercased", () => {
    const e = purchaseEvent(row({ attrs: attrs({ $email: "  Someone@Example.com " }) }), NOW);
    expect(e.user_data.em).toEqual([EMAIL_SHA]);
  });

  it("leaves out missing or invalid match keys instead of sending blanks", () => {
    const bad = attrs({ $email: "not-an-email", $fbAnonId: " ", $idfa: "", $idfv: "x", $ip: "203.0.113.7, 203.0.113.8" });
    const e = purchaseEvent(row({ attrs: bad }), NOW);
    expect(e.user_data).toEqual({});
    expect(e.app_data).not.toHaveProperty("vendor_id");
    expect(matchKeys(e)).toEqual([]);
    expect(purchaseEvent(row({ attrs: attrs({ $ip: "2001:db8::7" }) }), NOW).user_data.client_ip_address).toBe("2001:db8::7");
  });

  it("always has 16 extinfo entries with an OS version", () => {
    for (const a of [attrs(), null]) {
      const { extinfo } = purchaseEvent(row({ attrs: a }), NOW).app_data;
      expect(extinfo).toHaveLength(16);
      expect(extinfo[4]).not.toBe("");
    }
  });
});

describe("web quiz sales", () => {
  const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) FBAN/FBIOS";
  const FBC = "fb.1.1798582000000.AbC_dEf-123";
  const QUIZ = "11111111-2222-4333-8444-555555555555";
  const web = (over: Partial<PurchaseRow> = {}, a: Record<string, string | undefined> = {}): PurchaseRow =>
    row({
      store: "RC_BILLING",
      product_id: "dreamme_life_yearly_notrial_web",
      original_transaction_id: "txRcWeb1",
      price_usd: 59.99,
      attrs: Object.fromEntries(
        Object.entries({ $email: EMAIL, $ip: IP, $userAgent: UA, $fbc: FBC, $pageUrl: `https://www.dreamme.life/start/paywall.html?quiz_id=${QUIZ}`, $campaign: "c", quiz_id: QUIZ, medication_name: "Zepbound", ...a })
          .filter(([, v]) => v !== undefined)
          .map(([k, value]) => [k, { value }]),
      ) as PurchaseRow["attrs"],
      ...over,
    });
  const pick = (r: PurchaseRow, webCutoff?: number) => selectPurchases([r], { now: NOW, cutoff: 0, webCutoff });

  it("is exactly the allow-listed website payload, with no quiz id or answers", () => {
    const e = webPurchaseEvent(web(), NOW);
    expect(e).toEqual({
      event_name: "Purchase",
      event_time: (NOW - HOUR) / 1000,
      event_id: "purchase:txRcWeb1",
      action_source: "website",
      event_source_url: "https://www.dreamme.life/start/paywall.html",
      user_data: { em: [EMAIL_SHA], client_ip_address: IP, client_user_agent: UA, fbc: FBC },
      custom_data: { value: 59.99, currency: "USD", content_type: "product", content_ids: ["dreamme_life_yearly_notrial_web"] },
    });
    expect(JSON.stringify(e)).not.toMatch(new RegExp(`${QUIZ}|Zepbound|${EMAIL}`));
  });

  it.each([
    ["sandbox", { environment: "SANDBOX" }],
    ["a renewal", { type: "RENEWAL" }],
    ["the older Stripe checkout", { store: "STRIPE" }],
    ["price 0", { price_usd: 0 }],
    ["no transaction id", { original_transaction_id: null }],
  ])("drops %s", (_n, over) => expect(isWebFirstPayment(web(over))).toBe(false));

  it("stays out without its own start time, even with app sales on", () => {
    expect(pick(web())).toEqual([]);
    expect(pick(web(), NOW)).toEqual([]);
    expect(pick(web(), NOW - HOUR).map((i) => i.verdict)).toEqual(["send"]);
  });

  it("the web start time doesn't let app sales in", () => {
    expect(selectPurchases([row()], { now: NOW, cutoff: Infinity, webCutoff: 0 })).toEqual([]);
  });

  it("needs a browser user agent and something to match on", () => {
    const verdict = (a: Record<string, string | undefined>) => pick(web({}, a), 0)[0].verdict;
    expect(verdict({ $userAgent: undefined })).toBe("no_match_key");
    expect(verdict({ $email: undefined, $fbc: undefined })).toBe("no_match_key");
    expect(verdict({ $email: undefined })).toBe("send");
    expect(verdict({ $fbc: "garbage" })).toBe("send");
  });

  it("redacts every identifier", () => {
    const text = JSON.stringify(redactEvent(webPurchaseEvent(web(), NOW)));
    for (const v of [EMAIL_SHA, IP, UA, FBC, "txRcWeb1"]) expect(text).not.toContain(v);
  });
});

describe("parseDeviceVersion", () => {
  it.each([
    ["iPhone18,2-iOS-Version 27.2.1 (Build 24B156)", "iPhone18,2", "27.2.1"],
    ["iPhone17,3-iOS-Version 26.5 (Build 23F77)", "iPhone17,3", "26.5"],
    ["iPhone17,1-iOS-Version 26.4.1 (a) (Build 23E254a)", "iPhone17,1", "26.4.1"],
    [null, "", "17.0"],
    ["garbage", "", "17.0"],
  ])("%s", (s, model, os) => expect(parseDeviceVersion(s)).toEqual({ model, os }));
});

describe("redactEvent", () => {
  it("leaves no identifier and keeps the key names", () => {
    const redacted = redactEvent(purchaseEvent(row(), NOW));
    const text = JSON.stringify(redacted);
    for (const v of [EMAIL, EMAIL_SHA, ANON, IDFA, IDFV, IP, "9000001"]) expect(text).not.toContain(v);
    expect(Object.keys(redacted.user_data)).toEqual(["em", "anon_id", "madid", "client_ip_address"]);
    expect(redacted.app_data?.vendor_id).toBe("<redacted>");
    expect(redacted.custom_data.value).toBe(69.306);
  });
});

describe("claimDecision", () => {
  const log = (status: PurchaseLogRow["status"], attempts = 1, ageMs = 0): PurchaseLogRow => ({
    original_transaction_id: "9000001",
    status,
    attempts,
    claimed_at: iso(NOW - ageMs),
  });
  const STALE = STALE_CLAIM_MS + 1;

  it.each([
    [undefined, "claim_new"],
    [log("sent"), "skip"],
    [log("gave_up", MAX_ATTEMPTS), "skip"],
    [log("too_old", 0), "skip"],
    [log("no_match_key", 0), "skip"],
    [log("send_failed", 1, 15 * 60_000 - 1), "skip"],
    [log("send_failed", 1, 15 * 60_000), "retry"],
    [log("send_failed", 2, HOUR - 1), "skip"],
    [log("send_failed", 2, HOUR), "retry"],
    [log("send_failed", 3, 4 * HOUR - 1), "skip"],
    [log("send_failed", 3, 4 * HOUR), "retry"],
    [log("send_failed", 4, 12 * HOUR - 1), "skip"],
    [log("send_failed", 4, 12 * HOUR), "retry"],
    [log("send_failed", MAX_ATTEMPTS, 0), "give_up"],
    [{ ...log("send_failed"), claimed_at: null }, "retry"],
    [{ ...log("send_failed"), claimed_at: "nonsense" }, "retry"],
    [log("claimed", 1, STALE_CLAIM_MS), "skip"],
    [log("claimed", MAX_ATTEMPTS, 0), "skip"],
    [log("claimed", 1, STALE), "retry"],
    [log("claimed", MAX_ATTEMPTS, STALE), "give_up"],
  ])("%o → %s", (l, want) => expect(claimDecision(l, NOW)).toBe(want));

  it("has a wait for every attempt that can be retried", () => {
    expect(RETRY_BACKOFF_MS).toHaveLength(MAX_ATTEMPTS);
  });

  it("never sends a payment that can't be sent", () => {
    expect(nextStep("too_old", undefined, NOW)).toBe("close");
    expect(nextStep("no_match_key", undefined, NOW)).toBe("close");
    // Aged out: given up on at once, even inside the backoff.
    expect(nextStep("too_old", log("send_failed"), NOW)).toBe("give_up");
    expect(nextStep("too_old", log("claimed", 1, STALE), NOW)).toBe("give_up");
    expect(nextStep("too_old", log("claimed"), NOW)).toBe("skip");
    expect(nextStep("too_old", log("sent"), NOW)).toBe("skip");
    expect(nextStep("send", undefined, NOW)).toBe("claim_new");
  });
});

describe("the route", () => {
  const TOKEN = "fake-meta-token";
  type Call = { url: string; method: string; body: unknown };
  let calls: Call[];
  let config: Record<string, unknown>;
  let logRows: PurchaseLogRow[];
  let claimWon: boolean;
  let payments: PurchaseRow[];
  let meta: () => Response;
  let status: number;

  const run = async (query = "") => {
    vi.resetModules();
    const { GET } = await import("@/app/api/cron/capi-purchase/route");
    const res = await GET(new Request(`http://localhost/api/cron/capi-purchase${query}`, { headers: { authorization: "Bearer cron" } }));
    status = res.status;
    return (await res.json()) as Record<string, unknown>;
  };
  const failedRow = (attempts: number, ageMs: number): PurchaseLogRow => ({
    original_transaction_id: "9000001",
    status: "send_failed",
    attempts,
    claimed_at: iso(Date.now() - ageMs),
  });
  const writes = () => calls.filter((c) => c.method !== "GET");
  const metaCalls = () => calls.filter((c) => c.url.includes("graph.facebook.com"));

  beforeEach(() => {
    calls = [];
    config = { enabled: true, started_at: iso(Date.now() - 24 * HOUR) };
    logRows = [];
    claimWon = true;
    meta = () => Response.json({ events_received: 1 });
    resolveMeta.mockResolvedValue({ token: TOKEN, account: "act_1" });
    vi.stubEnv("CRON_SECRET", "cron");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db.test");
    vi.stubEnv("DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY", "key");
    const recent = iso(Date.now() - HOUR);
    payments = [row({ event_at: recent, received_at: recent })];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes("graph.facebook.com")) return meta();
      if (url.includes("capi_purchase_config")) return Response.json([config]);
      if (url.includes("type=eq.INITIAL_PURCHASE")) return Response.json(payments);
      if (method === "GET") return Response.json(url.includes("capi_purchase_log") ? logRows : []);
      return Response.json(claimWon ? [{}] : []);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("touches nothing while the switch is off", async () => {
    config = { enabled: false, started_at: null };
    expect(await run()).toEqual({ ok: true, enabled: false, sent: 0 });
    expect(calls).toHaveLength(1);
  });

  it("claims, sends, then logs, with no identifier in the log", async () => {
    expect(await run()).toMatchObject({ ok: true, claimed: 1, sent: 1, failed: 0, retried: 0 });
    const w = writes();
    expect(w.map((c) => c.method)).toEqual(["POST", "POST", "PATCH"]);
    expect(w[0].body).toMatchObject([{ status: "claimed", attempts: 1, value: 69.306, currency: "USD" }]);
    expect(w[1].url).toContain("graph.facebook.com");
    expect(w[2].url).toContain("status=eq.claimed&attempts=eq.1");
    expect(w[2].body).toMatchObject({ status: "sent", meta_response: { events_received: 1 } });
    const logged = JSON.stringify([w[0].body, w[2].body]);
    for (const v of [EMAIL, EMAIL_SHA, ANON, IDFA, IDFV, IP]) expect(logged).not.toContain(v);
  });

  it("web only: runs with app sales off, and sends no app sale", async () => {
    config = { enabled: false, started_at: null, web_enabled: true, web_started_at: iso(Date.now() - 24 * HOUR) };
    expect(await run()).toMatchObject({ ok: true, rows_seen: 1, eligible: 0, sent: 0 });
    expect(metaCalls()).toHaveLength(0);
  });

  it("sends a web sale once as a website event, with nothing personal in the log", async () => {
    const recent = iso(Date.now() - HOUR);
    const personal = { $userAgent: "Mozilla/5.0 (iPhone) FBIOS", $fbc: "fb.1.1798582000000.AbC_dEf-123", $ip: IP, $email: EMAIL };
    const quizId = "11111111-2222-4333-8444-555555555555";
    config = { enabled: false, started_at: null, web_enabled: true, web_started_at: iso(Date.now() - 24 * HOUR) };
    payments = [
      row({ event_at: recent, received_at: recent }),
      row({
        id: "web-1",
        store: "RC_BILLING",
        product_id: "dreamme_life_yearly_notrial_web",
        original_transaction_id: "txRcWeb1",
        price_usd: 59.99,
        event_at: recent,
        received_at: recent,
        attrs: Object.fromEntries(Object.entries({ ...personal, quiz_id: quizId }).map(([k, value]) => [k, { value }])) as PurchaseRow["attrs"],
      }),
    ];
    expect(await run()).toMatchObject({ ok: true, claimed: 1, sent: 1, failed: 0 });
    expect(calls.find((c) => c.url.includes("type=eq.INITIAL_PURCHASE"))?.url).toContain("RC_BILLING");
    expect(metaCalls()).toHaveLength(1);
    const sent = JSON.stringify(metaCalls()[0].body);
    expect(sent).toContain('"action_source":"website"');
    expect(sent).toContain('"event_id":"purchase:txRcWeb1"');
    expect(sent).not.toContain(quizId);
    const logged = JSON.stringify(writes().filter((c) => !c.url.includes("graph.facebook.com")).map((c) => c.body));
    expect(logged).toContain("txRcWeb1");
    for (const v of [...Object.values(personal), EMAIL_SHA, quizId]) expect(logged).not.toContain(v);
  });

  it("everything off: reads no payments", async () => {
    config = { enabled: false, started_at: null, web_enabled: false, web_started_at: null };
    expect(await run()).toMatchObject({ enabled: false, sent: 0 });
    expect(calls.some((c) => c.url.includes("rc_events"))).toBe(false);
  });

  it("does not send when another run won the claim", async () => {
    claimWon = false;
    expect(await run()).toMatchObject({ claimed: 0, sent: 0 });
    expect(metaCalls()).toHaveLength(0);
  });

  it("retries a failed send only against the row as it last saw it", async () => {
    logRows = [failedRow(2, HOUR)];
    expect(await run()).toMatchObject({ claimed: 1, retried: 1, sent: 1 });
    expect(writes()[0].url).toContain("status=eq.send_failed&attempts=eq.2");
    expect(writes()[0].body).toMatchObject({ status: "claimed", attempts: 3 });
  });

  it("leaves a retry that is not due yet alone", async () => {
    logRows = [failedRow(2, HOUR / 2)];
    expect(await run()).toMatchObject({ ok: true, claimed: 0, skipped_logged: 1 });
    expect(status).toBe(200);
    expect(writes()).toHaveLength(0);
  });

  it("answers 502 when it gives up on a payment", async () => {
    logRows = [failedRow(MAX_ATTEMPTS, 0)];
    expect(await run()).toMatchObject({ ok: false, gave_up: 1, claimed: 0 });
    expect(status).toBe(502);
    expect(writes()).toHaveLength(1);
    expect(writes()[0].body).toMatchObject({ status: "gave_up" });
  });

  it("a failed send answers 200, not ok, with no token in the log or the response", async () => {
    for (const fail of [
      () => Response.json({ error: { message: `Malformed access token ${TOKEN}` } }, { status: 400 }),
      () => {
        throw new TypeError(`fetch failed ?access_token=${TOKEN}`);
      },
    ]) {
      calls = [];
      meta = fail;
      const out = await run();
      expect(out).toMatchObject({ ok: false, sent: 0, failed: 1 });
      expect(status).toBe(200);
      const patch = writes().at(-1)!;
      expect(patch.body).toMatchObject({ status: "send_failed" });
      expect(JSON.stringify([out, patch])).not.toContain(TOKEN);
    }
  });

  it("claims nothing and answers 502 without a Meta token", async () => {
    resolveMeta.mockResolvedValue(null);
    expect(await run()).toMatchObject({ ok: false, claimed: 0, send_error: "no Meta token (OAuth connection or META_ACCESS_TOKEN)" });
    expect(status).toBe(502);
    expect(writes()).toHaveLength(0);
  });

  it("dry run reads only rc_events, writes nothing and redacts its samples", async () => {
    config = { enabled: false, started_at: null };
    const out = await run("?dry_run=1&hours=9999");
    expect(out).toMatchObject({ dry_run: true, lookback_hours: 336, would_send: 1, by_value: [{ value: 69.306, currency: "USD", kind: "direct", n: 1 }] });
    expect(calls.every((c) => c.method === "GET" && c.url.includes("/rc_events?"))).toBe(true);
    for (const v of [EMAIL_SHA, ANON, IDFA, IDFV, IP, "9000001"]) expect(JSON.stringify(out)).not.toContain(v);
  });
});

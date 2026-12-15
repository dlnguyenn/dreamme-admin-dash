import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ageOn, changedSince, kindOf, planWords, renderCancelEmail, switchedOn, trialTooNew, userSkipReason, type CancelConfig, type CancelEvent, type CancelUser } from "@/lib/cancel-emails/core";
import type { RcEventLite } from "@/lib/trial-emails/core";

/** These reach real people on their own, so pin who gets one and what it says. */
const AT = "2030-01-10T12:00:00+00:00";
const NOW = new Date("2030-01-10T12:07:00Z");
const ID = "00000000-0000-4000-8000-000000000001";
const ev = (o: Partial<CancelEvent> = {}): CancelEvent => ({
  id: "evt1", app_user_id: ID, original_transaction_id: "t1", product_id: "XMonthly", period_type: "NORMAL", store: "APP_STORE", event_at: AT, received_at: AT, ...o,
});
const rc = (type: string, event_at: string, cancel_reason: string | null = null): RcEventLite => ({ type, event_at, cancel_reason, period_type: "NORMAL", price_usd: null });
const user = (o: Partial<CancelUser> = {}): CancelUser => ({ email: "a@example.com", display_name: "jamie smith", language: null, birthday: "1990-05-01", is_admin: false, is_ugc_creator: false, ...o });
const off: CancelConfig = { paid_enabled: false, paid_started_at: null, trial_enabled: false, trial_started_at: null };

describe("switches", () => {
  const paid = { ...off, paid_enabled: true, paid_started_at: "2030-01-10T11:00:00.000Z" };
  it("paid on leaves trial cancels alone", () => {
    expect(switchedOn(ev(), paid)).toBe(true);
    expect(switchedOn(ev({ period_type: "TRIAL" }), paid)).toBe(false);
  });
  it("never reaches back before the switch, and needs a start time", () => {
    expect(switchedOn(ev({ event_at: "2030-01-10T10:59:00Z" }), paid)).toBe(false);
    expect(switchedOn(ev(), { ...off, paid_enabled: true })).toBe(false);
    expect(switchedOn(ev(), off)).toBe(false);
  });
  it("other period types are never emailed", () => expect(kindOf("PROMOTIONAL")).toBeNull());
});

describe("changed their mind", () => {
  it("spots a comeback, only after the cancel", () => {
    for (const t of ["UNCANCELLATION", "RENEWAL", "INITIAL_PURCHASE", "PRODUCT_CHANGE"]) {
      expect(changedSince([rc(t, "2030-01-10T12:03:00Z")], AT)).toBe("came_back");
      expect(changedSince([rc(t, "2030-01-10T11:00:00Z")], AT)).toBeNull();
    }
  });
  it("skips refunds, before or after", () => {
    expect(changedSince([rc("CANCELLATION", "2030-01-05T00:00:00Z", "CUSTOMER_SUPPORT")], AT)).toBe("refunded");
    expect(changedSince([rc("CANCELLATION", "2030-01-10T12:02:00Z", "CUSTOMER_SUPPORT")], AT)).toBe("refunded");
  });
});

describe("trials cancelled right away", () => {
  const start = (at: string): RcEventLite => ({ ...rc("INITIAL_PURCHASE", at), period_type: "TRIAL" });
  it("skips under 3 hours, emails from 3 hours on", () => {
    expect(trialTooNew([start("2030-01-10T09:00:01Z")], AT)).toBe("cancelled_within_3h");
    expect(trialTooNew([start("2030-01-10T09:00:00Z")], AT)).toBeNull();
  });
  it("no known start means no email", () => expect(trialTooNew([], AT)).toBe("no_trial_start"));
});

describe("who is left out", () => {
  it.each([
    [user({ email: null }), "no_email"],
    [user({ is_admin: true }), "team_or_creator"],
    [user({ is_ugc_creator: true }), "team_or_creator"],
    [user({ email: "x@dreamme.life" }), "team_or_creator"],
    [user({ language: "de" }), "not_english"],
    [user({ birthday: "2012-01-11" }), "under_18"],
    [user(), null],
    [user({ language: "en-GB", birthday: null }), null],
  ])("%#", (u, want) => expect(userSkipReason(u, NOW)).toBe(want));
  it("no account", () => expect(userSkipReason(undefined, NOW)).toBe("no_email"));
  it("turns 18 on the day", () => {
    expect(ageOn("2012-01-10", NOW)).toBe(18);
    expect(ageOn("2012-01-11", NOW)).toBe(17);
  });
});

describe("copy", () => {
  it("names the right plan", () => {
    expect(planWords("paid", "SubscriptionMonthlyNoTrial")).toBe("your monthly plan");
    expect(planWords("paid", "subscriptionyearlyspecial:yearly-special-plan")).toBe("your yearly plan");
    expect(planWords("paid", "SubscriptionQuarterly")).toBe("your quarterly plan");
    expect(planWords("paid", "prod_abc")).toBe("your plan");
    expect(planWords("trial", "SubscriptionYearly")).toBe("your free trial");
  });
  it("greets by first name, or plainly", () => {
    expect(renderCancelEmail("paid", "Monthly", "jamie smith").text).toMatch(/^Hi Jamie,\n\nI'm Dan, /);
    expect(renderCancelEmail("paid", "Monthly", "x@y.com").text).toMatch(/^Hi,\n\nI'm Dan, /);
  });
  it("has no em dash, no template leftovers, and a way out", () => {
    for (const k of ["paid", "trial"] as const) {
      const { subject, text } = renderCancelEmail(k, "Yearly", "Jo");
      expect(subject + text).not.toMatch(/[—{}]|undefined|null/);
      expect(text).toContain("tell me and I won't send another");
    }
  });
});

// ------------------------------------------------------------- the route --
const db = vi.hoisted(() => ({
  getConfig: vi.fn(), recentCancels: vi.fn(), handled: vi.fn(), claim: vi.fn(), patchSend: vi.fn(), personEvents: vi.fn(),
  cancelUser: vi.fn(), inSupport: vi.fn(), stillRenewing: vi.fn(), getSend: vi.fn(),
}));
const sendCancelEmail = vi.hoisted(() => vi.fn());
const trialDb = vi.hoisted(() => ({ isSuppressed: vi.fn(), suppress: vi.fn(), consumerConfigured: () => true }));
vi.mock("@/lib/cancel-emails/db", () => db);
vi.mock("@/lib/cancel-emails/send", () => ({ sendCancelEmail }));
vi.mock("@/lib/trial-emails/db", () => trialDb);
vi.mock("@/lib/trial-emails/send", () => ({ mailerReady: () => true }));
vi.mock("@/lib/support/db", () => ({ supportDbConfigured: () => true }));
vi.mock("@/lib/errors/server-report", () => ({ withErrorReport: (_: string, h: unknown) => h }));

describe("sender", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    Object.values(db).forEach((f) => f.mockReset());
    sendCancelEmail.mockReset().mockResolvedValue("<m1>");
    trialDb.isSuppressed.mockReset().mockResolvedValue(false);
    trialDb.suppress.mockReset();
    db.getConfig.mockResolvedValue({ ...off, paid_enabled: true, paid_started_at: "2030-01-01T00:00:00Z" });
    db.recentCancels.mockResolvedValue([ev()]);
    db.handled.mockResolvedValue({ events: new Set(), people: new Set() });
    db.claim.mockResolvedValue("row1");
    db.patchSend.mockResolvedValue(undefined);
    db.personEvents.mockResolvedValue([]);
    db.cancelUser.mockResolvedValue(user());
    db.inSupport.mockResolvedValue(false);
    db.stillRenewing.mockResolvedValue(false);
  });
  afterEach(() => vi.unstubAllEnvs());
  const run = async (qs = "", secret = "s3cret") => {
    const { GET } = await import("@/app/api/cron/cancel-emails/route");
    const res = await GET(new Request(`http://x/api/cron/cancel-emails${qs}`, { headers: { authorization: `Bearer ${secret}` } }));
    return { status: res.status, body: await res.json() };
  };

  it("needs the secret", async () => {
    expect((await run("", "nope")).status).toBe(401);
    expect(sendCancelEmail).not.toHaveBeenCalled();
  });
  it("does nothing while both switches are off", async () => {
    db.getConfig.mockResolvedValue(off);
    expect((await run()).body.enabled).toBe(false);
    expect(db.recentCancels).not.toHaveBeenCalled();
  });
  it("claims, sends once and records it", async () => {
    db.recentCancels.mockResolvedValue([ev(), ev({ id: "evt2" })]); // same person twice
    expect((await run()).body).toMatchObject({ sent: { paid: 1, trial: 0 }, skipped: { already_emailed: 1 } });
    expect(db.claim.mock.invocationCallOrder[0]).toBeLessThan(sendCancelEmail.mock.invocationCallOrder[0]);
    expect(sendCancelEmail).toHaveBeenCalledTimes(1);
    expect(db.patchSend).toHaveBeenCalledWith("row1", expect.objectContaining({ message_id: "<m1>" }));
  });
  it("a lost claim sends nothing", async () => {
    db.claim.mockResolvedValue(null);
    await run();
    expect(sendCancelEmail).not.toHaveBeenCalled();
  });
  it.each([
    ["came_back", () => db.personEvents.mockResolvedValue([rc("UNCANCELLATION", "2030-01-10T12:04:00Z")])],
    ["unsubscribed", () => trialDb.isSuppressed.mockResolvedValue(true)],
    ["in_support", () => db.inSupport.mockResolvedValue(true)],
    ["still_renewing", () => db.stillRenewing.mockResolvedValue(true)],
  ])("skips %s and records why", async (reason, setup) => {
    setup();
    expect((await run()).body.skipped).toEqual({ [reason]: 1 });
    expect(db.patchSend).toHaveBeenCalledWith("row1", { skip_reason: reason });
    expect(sendCancelEmail).not.toHaveBeenCalled();
  });
  it("a trial cancelled within 3 hours is skipped; a paid cancel is not", async () => {
    db.getConfig.mockResolvedValue({ paid_enabled: true, paid_started_at: "2030-01-01T00:00:00Z", trial_enabled: true, trial_started_at: "2030-01-01T00:00:00Z" });
    db.recentCancels.mockResolvedValue([ev(), ev({ id: "evt2", app_user_id: ID.replace(/1$/, "2"), period_type: "TRIAL" })]);
    db.personEvents.mockResolvedValue([{ ...rc("INITIAL_PURCHASE", "2030-01-10T11:30:00Z"), period_type: "TRIAL" }]);
    expect((await run()).body).toMatchObject({ sent: { paid: 1, trial: 0 }, skipped: { cancelled_within_3h: 1 } });
  });
  it("a failed send is recorded without the address and never freed for a retry", async () => {
    sendCancelEmail.mockRejectedValue(Object.assign(new Error("550 a@example.com rejected"), { code: "EENVELOPE" }));
    const r = await run();
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain("example.com");
    expect(db.patchSend).toHaveBeenCalledWith("row1", { error: "EENVELOPE" });
  });
  it("dry run checks both kinds but claims and sends nothing", async () => {
    db.getConfig.mockResolvedValue(off);
    db.recentCancels.mockResolvedValue([ev(), ev({ id: "evt2", app_user_id: ID.replace(/1$/, "2"), period_type: "TRIAL" })]);
    db.personEvents.mockResolvedValue([{ ...rc("INITIAL_PURCHASE", "2030-01-08T00:00:00Z"), period_type: "TRIAL" }]);
    expect((await run("?dry=1")).body).toMatchObject({ dry: true, sent: { paid: 1, trial: 1 } });
    for (const f of [db.claim, db.patchSend, sendCancelEmail]) expect(f).not.toHaveBeenCalled();
  });
});

describe("unsubscribe", () => {
  beforeEach(() => vi.stubEnv("CRON_SECRET", "s3cret"));
  afterEach(() => vi.unstubAllEnvs());
  const post = async (id: string) => {
    const { makeToken } = await import("@/lib/trial-emails/core");
    const { POST } = await import("@/app/api/cancel-emails/unsubscribe/route");
    return (await POST(new Request(`http://x/u?t=${makeToken(id, "unsub")}`, { method: "POST" }))).text();
  };
  it("adds the address to the shared list", async () => {
    db.getSend.mockResolvedValue({ id: "row1", app_user_id: ID, unsubscribed_at: null });
    db.cancelUser.mockResolvedValue(user());
    trialDb.suppress.mockReset();
    expect(await post("cancel:row1")).toContain("You're unsubscribed");
    expect(trialDb.suppress).toHaveBeenCalledWith("a@example.com", ID, "unsubscribe", "cancel-email");
  });
  it("never claims success it didn't have", async () => {
    db.getSend.mockResolvedValue(null);
    expect(await post("cancel:gone")).not.toContain("You're unsubscribed");
    expect(await post("a-trial-id")).not.toContain("You're unsubscribed");
  });
});

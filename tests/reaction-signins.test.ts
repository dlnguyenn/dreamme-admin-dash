import { beforeEach, describe, expect, it, vi } from "vitest";

const { sbGet, sbPatch, send } = vi.hoisted(() => ({ sbGet: vi.fn(), sbPatch: vi.fn(), send: vi.fn() }));
vi.mock("@/lib/revenue-plan/db", () => ({ internalConfigured: () => true, sbGet: (...a: unknown[]) => sbGet(...a), sbPatch: (...a: unknown[]) => sbPatch(...a) }));
vi.mock("@/lib/support/mailer", () => ({ mailerConfigured: () => true, sendOperationalAlert: (...a: unknown[]) => send(...a) }));
vi.mock("@/lib/errors/server-report", () => ({ withErrorReport: (_: string, h: unknown) => h }));
import { GET } from "@/app/api/cron/reaction-signins/route";

const call = (q = "", secret = "cron-test") => (GET as (r: Request) => Promise<Response>)(new Request(`https://dash.test/api/cron/reaction-signins${q}`, { headers: { authorization: `Bearer ${secret}` } }));
const rosa = { id: "a1", name: "Rosa\r\nBcc: x", email: "rosa@example.com", created_at: "2026-12-24T01:30:00Z" };
const lee = { id: "b2", name: "Lee", email: "lee@example.com", created_at: "2026-12-24T01:32:00Z" };

describe("reaction tool sign-in email", () => {
  beforeEach(() => { vi.stubEnv("CRON_SECRET", "cron-test"); sbGet.mockReset(); sbPatch.mockReset(); send.mockReset(); });

  it("needs the cron secret", async () => {
    expect((await call("", "wrong")).status).toBe(401);
    expect(sbGet).not.toHaveBeenCalled();
  });
  it("sends nothing when nobody is new", async () => {
    sbGet.mockResolvedValue([]);
    expect(await (await call()).json()).toEqual({ ok: true, sent: false, people: 0 });
    expect(send).not.toHaveBeenCalled();
  });
  it("names one person, on one subject line, and marks them", async () => {
    sbGet.mockResolvedValue([rosa]);
    await call("?admin=https://tool.test/admin");
    expect(send.mock.calls[0][0].bodyText).toContain("Switch them off here: https://tool.test/admin");
    expect(send.mock.calls[0][0].subject).toBe("Rosa Bcc: x signed in to the reaction tool");
    expect(send.mock.calls[0][0].bodyText).toContain("rosa@example.com, Dec 23, 8:30 PM ET");
    expect(sbPatch).toHaveBeenCalledWith("rt_creators?id=in.(a1)", { notified_at: expect.any(String) });
  });
  it("puts several people in one email", async () => {
    sbGet.mockResolvedValue([rosa, lee]);
    await call();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].subject).toBe("2 new people signed in to the reaction tool");
  });
  it("takes the mark off when the email fails, and never marks in a dry run", async () => {
    sbGet.mockResolvedValue([lee]);
    send.mockRejectedValue(new Error("smtp"));
    await expect(call()).rejects.toThrow("smtp");
    expect(sbPatch).toHaveBeenLastCalledWith("rt_creators?id=in.(b2)", { notified_at: null });
    send.mockReset(); sbPatch.mockReset();
    expect((await (await call("?dry=1")).json()).sent).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(sbPatch).not.toHaveBeenCalled();
  });
});

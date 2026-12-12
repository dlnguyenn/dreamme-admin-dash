import { describe, expect, it } from "vitest";
import { checkView, helperOnline, isOpen, PC_OFF, type CreatorCheck } from "@/lib/creator-check";

const now = Date.parse("2026-12-11T20:00:00Z");
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const C = (p: Partial<CreatorCheck>): CreatorCheck => ({ id: 1, status: "requested", requested_at: ago(0), started_at: null, finished_at: null, added: null, result: null, ...p });
const view = (c: CreatorCheck | null, seen: string | null = ago(1)) => checkView(c, seen, now, () => "at 3:00 PM");

describe("creator check", () => {
  it("knows when the PC has gone quiet", () => {
    expect(helperOnline(ago(1), now)).toBe(true);
    expect(helperOnline(ago(4), now)).toBe(false);
    expect(helperOnline(null, now)).toBe(false);
  });
  it("stops counting a request or run as open once it has gone stale", () => {
    expect(isOpen(C({}), now)).toBe(true);
    expect(isOpen(C({ requested_at: ago(11) }), now)).toBe(false);
    expect(isOpen(C({ status: "running", requested_at: ago(39), started_at: ago(38) }), now)).toBe(true);
    expect(isOpen(C({ status: "running", requested_at: ago(45), started_at: ago(41) }), now)).toBe(false);
  });
  it("stays busy while running even though the helper can't report in mid-check", () => {
    expect(view(C({ status: "running", started_at: ago(5) }), ago(5))).toMatchObject({ busy: true, tone: "quiet" });
  });
  it("says so when the PC is off, before and after a press", () => {
    expect(view(null, ago(30))).toEqual({ busy: false, tone: "problem", text: PC_OFF });
    expect(view(C({}), ago(30))).toMatchObject({ busy: true, tone: "problem" });
  });
  it("shows the result, the failure, or an unfinished check", () => {
    expect(view(C({ status: "done", finished_at: ago(2), result: "No new videos." })).text).toBe("Checked at 3:00 PM. No new videos.");
    expect(view(C({ status: "failed", finished_at: ago(2), result: "Couldn't read Kora." }))).toMatchObject({ busy: false, tone: "problem", text: "Last check failed at 3:00 PM. Couldn't read Kora." });
    expect(view(C({ status: "running", started_at: ago(60) })).text).toMatch(/didn't finish/);
  });
});

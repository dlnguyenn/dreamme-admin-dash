import { afterEach, describe, expect, it, vi } from "vitest";
import fixture from "./fixtures/waiting-on-you-invented.json";
import { isOwnerAccount, ownerAuthStatus } from "@/lib/auth-ingest";
import { SESSION_COOKIE, newGoogleSession, signToken } from "@/lib/dad-session";
import { NOT_IN_WAITING_BLOCK, waitingNavItems } from "@/lib/nav-groups";
import { countRows } from "@/lib/overview-first-screen";
import {
  ActionSchema,
  ListSchema,
  SyncSchema,
  addDays,
  countsOf,
  daysWaiting,
  itemMeta,
  linkFor,
  listIsOld,
  mergeActions,
  payloadFor,
  plainLine,
  requestDay,
  snoozeUntil,
  splitLine,
  wentAheadLink,
  type WaitingAction,
  type WaitingList,
} from "@/lib/waiting-on-you";

// Invented items only (the repo is public): tests/fixtures/waiting-on-you-invented.json.
const LIST = ListSchema.parse(fixture) as WaitingList;
const TODAY = "2026-12-20";
let n = 0;
const act = (a: Omit<WaitingAction, "id" | "at">): WaitingAction => ({ id: ++n, at: "2026-12-20T12:00:00Z", ...a });
const first = LIST.items[0];
const second = LIST.items[1];

describe("the invented fixture", () => {
  it("parses as a pushed list, oldest first", () => {
    expect(LIST.items).toHaveLength(20);
    expect(first.since).toBe("2026-11-16");
    expect(LIST.items.some((i) => i.private) && LIST.items.some((i) => i.stale)).toBe(true);
  });
});

describe("laying the tab's presses over the list", () => {
  it("with no presses, gives the counts of the list as it is", () => {
    const v = mergeActions(LIST, [], TODAY);
    expect(v.counts).toEqual({ open: 20, design_build: 12, oldest_days: 34, oldest_title: first.title, snoozed: 0 });
    expect(v.items.map((i) => i.id)).toEqual(LIST.items.map((i) => i.id));
  });

  it("Done hides an item and the oldest moves to the next one", () => {
    const v = mergeActions(LIST, [act({ action: "done", item_id: first.id, value: null })], TODAY);
    expect(v.counts.open).toBe(19);
    expect(v.items[0].id).toBe(second.id);
    expect(v.counts.oldest_days).toBe(31);
    expect(v.counts.design_build).toBe(11);
  });

  it("Snooze hides an item until its day and counts it as snoozed; a day already reached shows it again", () => {
    const later = mergeActions(LIST, [act({ action: "snooze", item_id: second.id, value: "2026-12-23" })], TODAY);
    expect(later.items.some((i) => i.id === second.id)).toBe(false);
    expect(later.counts.snoozed).toBe(1);
    const back = mergeActions(LIST, [act({ action: "snooze", item_id: second.id, value: "2026-12-23" })], "2026-12-23");
    expect(back.items.some((i) => i.id === second.id)).toBe(true);
    expect(back.counts.snoozed).toBe(0);
  });

  it("Undo cancels the Done or Snooze before it, whatever order the rows come in", () => {
    const done = act({ action: "done", item_id: first.id, value: null });
    const undo = act({ action: "undo", item_id: first.id, value: null });
    expect(mergeActions(LIST, [undo, done], TODAY).counts.open).toBe(20);
    const redo = act({ action: "done", item_id: first.id, value: null });
    expect(mergeActions(LIST, [done, undo, redo], TODAY).counts.open).toBe(19);
  });

  it("the last switch sets the default go-ahead", () => {
    const v = mergeActions(LIST, [act({ action: "switch", item_id: null, value: "off" })], TODAY);
    expect(v.default_go_ahead).toBe(false);
    expect(mergeActions(v, [act({ action: "switch", item_id: null, value: "on" })], TODAY).default_go_ahead).toBe(true);
  });

  it("a press on an item the list no longer has changes nothing", () => {
    expect(mergeActions(LIST, [act({ action: "done", item_id: "pr:example/app#999", value: null })], TODAY).counts.open).toBe(20);
  });

  it("keeps the vault's own snoozed count and adds the tab's", () => {
    const v = mergeActions({ ...LIST, snoozed: 2 }, [act({ action: "snooze", item_id: first.id, value: "2026-12-27" })], TODAY);
    expect(v.counts.snoozed).toBe(3);
  });

  it("counts an empty list as nothing open", () => {
    expect(countsOf([], 0, TODAY)).toEqual({ open: 0, design_build: 0, oldest_days: 0, oldest_title: null, snoozed: 0 });
  });
});

describe("days", () => {
  it("snooze choices come back on the right day, across a month and a year", () => {
    expect(snoozeUntil("2026-12-20", 1)).toBe("2026-12-21");
    expect(snoozeUntil("2026-12-30", 3)).toBe("2027-01-02");
    expect(snoozeUntil("2026-02-25", 7)).toBe("2026-03-04");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("days waiting never go below 0", () => {
    expect(daysWaiting({ since: "2026-12-21" }, TODAY)).toBe(0);
    expect(daysWaiting({ since: "2026-11-16" }, TODAY)).toBe(34);
  });

  it("a list over 48 hours old, or none, is old", () => {
    const built = Date.parse("2026-12-18T07:00:00Z");
    expect(listIsOld("2026-12-18T07:00:00Z", built + 47 * 3_600_000)).toBe(false);
    expect(listIsOld("2026-12-18T07:00:00Z", built + 49 * 3_600_000)).toBe(true);
    expect(listIsOld(null, built)).toBe(true);
    expect(listIsOld("not a time", built)).toBe(true);
    expect(payloadFor(null, [], TODAY, built)).toEqual({ view: null, old: true, today: TODAY });
  });

  it("uses the browser's day when it is close to the server's, the server's otherwise", () => {
    const now = Date.parse("2026-12-21T02:00:00Z");
    expect(requestDay("2026-12-20", now)).toBe("2026-12-20");
    expect(requestDay("2027-06-01", now)).toBe("2026-12-21");
    expect(requestDay("garbage", now)).toBe("2026-12-21");
  });
});

describe("words and links", () => {
  it("shows days, kind, still open? and (private)", () => {
    expect(itemMeta(first, TODAY)).toBe("Waiting 34 days \u00b7 build");
    expect(itemMeta({ ...first, since: "2026-12-19" }, TODAY)).toBe("Waiting 1 day \u00b7 build");
    expect(itemMeta({ ...first, since: TODAY }, TODAY)).toBe("New today \u00b7 build");
    expect(itemMeta({ ...first, stale: true, private: true }, TODAY)).toBe("Waiting 34 days \u00b7 build \u00b7 still open? (private)");
  });

  it("names the link's button from where it goes, and opens vault pages in Knowledge", () => {
    expect(linkFor("https://github.com/example/app/pull/7")).toEqual({ href: "https://github.com/example/app/pull/7", label: "Open PR" });
    expect(linkFor("https://discord.com/channels/1/2/3")?.label).toBe("Open handoff");
    expect(linkFor("https://claude.ai/chat/x")?.label).toBe("Open chat");
    expect(linkFor("https://example.test/x")?.label).toBe("Open link");
    expect(linkFor("wiki/example-page.md")).toEqual({ href: "/?tab=knowledge&page=example-page", label: "Open page" });
    expect(linkFor("[[example-page|Example]]")?.href).toBe("/?tab=knowledge&page=example-page");
    expect(linkFor("javascript:alert(1)")).toBeNull();
    expect(linkFor("")).toBeNull();
  });

  it("splits a went-ahead line into its name and the rest, without the lead-in or links", () => {
    const [pr, , page] = LIST.went_ahead;
    expect(splitLine(pr.text)).toEqual({ title: "Reminder sheet: shorter helper line", rest: "The 9 word line passed the copy check and is in the draft build." });
    expect(plainLine(page.text)).not.toMatch(/\[\[|went ahead/i);
    expect(wentAheadLink(pr.text)?.label).toBe("Open PR");
    expect(wentAheadLink(page.text)).toEqual({ href: "/?tab=knowledge&page=example-g3", label: "Open page" });
    expect(splitLine("Short line with no full stop")).toEqual({ title: "Short line with no full stop", rest: "" });
    // The vault log's own shape: "<name>: went ahead by default, <what happened> -> [[page]]".
    expect(splitLine("Streak badge colour: went ahead by default after the review. B of three. -> [[example-page]]")).toEqual({
      title: "Streak badge colour",
      rest: "After the review. B of three.",
    });
  });
});

describe("what the routes accept", () => {
  it("takes the four presses and nothing else", () => {
    expect(ActionSchema.safeParse({ action: "done", item_id: first.id }).success).toBe(true);
    expect(ActionSchema.safeParse({ action: "snooze", item_id: first.id, value: "2026-12-21" }).success).toBe(true);
    expect(ActionSchema.safeParse({ action: "snooze", item_id: first.id, value: "3" }).success).toBe(false);
    expect(ActionSchema.safeParse({ action: "switch", value: "maybe" }).success).toBe(false);
    expect(ActionSchema.safeParse({ action: "delete", item_id: first.id }).success).toBe(false);
  });

  it("a push may carry no list, only the presses taken in", () => {
    expect(SyncSchema.parse({})).toEqual({ applied: [] });
    expect(SyncSchema.safeParse({ snapshot: { ...fixture, items: [{ ...first, kind: "chore" }] } }).success).toBe(false);
  });
});

describe("who sees it", () => {
  const ENV = {
    DAD_SESSION_SECRET: "test-secret",
    DAD_ADMIN_EMAILS: "owner@example.test, admin@example.test",
    DAD_MANAGER_EMAILS: "manager@example.test",
    DAD_VIEWER_EMAILS: "viewer@example.test",
    DAD_OWNER_EMAILS: "owner@example.test, manager@example.test",
  };
  afterEach(() => vi.unstubAllEnvs());
  const as = (who: string) =>
    new Request("https://dash.example.test/api/waiting-on-you", {
      headers: { cookie: `${SESSION_COOKIE}=${encodeURIComponent(signToken(newGoogleSession(`${who}@example.test`), "test-secret"))}` },
    });

  it("only the owner, never another admin, a manager (even one on the owner list), a viewer or a Claude key", () => {
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
    expect(ownerAuthStatus(as("owner"))).toBe(200);
    expect(ownerAuthStatus(as("admin"))).toBe(403);
    expect(ownerAuthStatus(as("manager"))).toBe(403);
    expect(ownerAuthStatus(as("viewer"))).toBe(403);
    expect(ownerAuthStatus(as("stranger"))).toBe(401);
    expect(ownerAuthStatus(new Request("https://dash.example.test/api/waiting-on-you", { headers: { "x-dreamme-secret": "x" } }))).toBe(401);
    expect(isOwnerAccount({ kind: "claude", name: "Claude", role: "admin", kid: "k" }, ENV)).toBe(false);
    expect(isOwnerAccount({ kind: "dev", name: "localhost", role: "admin" }, ENV)).toBe(true);
  });

  it("nobody is the owner while DAD_OWNER_EMAILS is unset", () => {
    for (const [k, v] of Object.entries({ ...ENV, DAD_OWNER_EMAILS: "" })) vi.stubEnv(k, v);
    expect(ownerAuthStatus(as("owner"))).toBe(403);
  });

  it("the tab stays out of the menu's own \"Waiting on you\" block", () => {
    expect(NOT_IN_WAITING_BLOCK).toContain("waiting");
    const tabs = [{ id: "waiting" }, { id: "support" }];
    expect(waitingNavItems(tabs, { waiting: 4, support: 1 }, undefined)).toEqual([{ id: "support" }]);
  });

  it("Overview lists it once, with the oldest, and not when the list is old or empty", () => {
    const [row] = countRows({ waitingOpen: 20, waitingOldest: 34 }, []);
    expect(row).toMatchObject({ id: "count:waiting", title: "20 waiting on you, oldest 34 days", link: { tab: "waiting" } });
    expect(countRows({ waitingOpen: 1, waitingOldest: 1 }, [])[0].title).toBe("1 waiting on you, oldest 1 day");
    expect(countRows({ waitingOpen: null, waitingOldest: null }, [])).toEqual([]);
    expect(countRows({ waitingOpen: 0, waitingOldest: 0 }, [])).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import {
  DEFAULT_OPEN_GROUPS,
  groupNavItems,
  groupSlug,
  isGroupFolded,
  itemsToShow,
  navGroupMap,
  parseOpenGroups,
  searchNavItems,
  UNGROUPED,
  waitingNavItems,
} from "@/lib/nav-groups";

// Vitest here only transforms .ts (no JSX), so Shell.tsx can't be imported.
// This fixture copies the shape that matters in NAV_ITEMS: Overview and
// Knowledge come first with no group, then the group label sits on the first
// item of each run, and most of those heads are admin-only.
interface Item { id: string; label: string; desc: string; group?: string; adminOnly?: boolean }
const NAV_ITEMS: Item[] = [
  { id: "overview", label: "Overview", desc: "Everything at a glance", adminOnly: true },
  { id: "knowledge", label: "Knowledge", desc: "Playbooks and notes", adminOnly: true },
  { id: "spend", label: "Spend", desc: "AI + business expenses", adminOnly: true, group: "Money and ads" },
  { id: "apple-ads", label: "Apple Ads", desc: "Search ads and keywords", adminOnly: true },
  { id: "competitor-ads", label: "Competitor ads", desc: "What other apps run", adminOnly: true },
  { id: "creators", label: "Creators", desc: "Videos to review", adminOnly: true, group: "Creators" },
  { id: "creator-pipeline", label: "Creator Pipeline", desc: "Calls, applicants, inbox", adminOnly: true },
  { id: "content", label: "Content Pipeline", desc: "Daily output", group: "Content" },
  { id: "captions", label: "Caption Library", desc: "All captions, searchable" },
  { id: "hooks", label: "Hook Analytics", desc: "What's stopping the scroll" },
  { id: "roadmap", label: "Roadmap", desc: "Now, next and later", adminOnly: true, group: "Product" },
  { id: "experiments", label: "Experiments", desc: "Every test and change", adminOnly: true },
  { id: "errors", label: "Errors", desc: "App crashes, grouped", adminOnly: true },
  { id: "support", label: "Support Inbox", desc: "Email + in-app feedback", adminOnly: true, group: "Support" },
  { id: "reviews", label: "Store Reviews", desc: "Reviews that need a reply", adminOnly: true },
];
const visibleNavItems = (viewAs: "admin" | "user") =>
  viewAs === "admin" ? NAV_ITEMS : NAV_ITEMS.filter((n) => !n.adminOnly);

const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("nav groups", () => {
  it("leaves the items before the first label ungrouped and groups the rest", () => {
    const map = navGroupMap(NAV_ITEMS);
    expect(map.size).toBe(NAV_ITEMS.length);
    expect(map.get("overview")).toBe(UNGROUPED);
    expect(map.get("knowledge")).toBe(UNGROUPED);
    expect(map.get("competitor-ads")).toBe("Money and ads");
    expect(map.get("reviews")).toBe("Support");
  });

  it("admin sees Overview and Knowledge first, then the groups in nav order", () => {
    const groups = groupNavItems(visibleNavItems("admin"), NAV_ITEMS);
    expect(groups.map((g) => g.group)).toEqual([UNGROUPED, "Money and ads", "Creators", "Content", "Product", "Support"]);
    expect(ids(groups[0].items)).toEqual(["overview", "knowledge"]);
  });

  it("viewer keeps group membership even though the label-carrying items are admin-only", () => {
    const groups = groupNavItems(visibleNavItems("user"), NAV_ITEMS);
    expect(groups.map((g) => g.group)).toEqual(["Content"]);
    expect(groups.flatMap((g) => g.items).every((i) => !i.adminOnly)).toBe(true);
  });

  it("viewer still lands on Content Pipeline (first visible tab)", () => {
    expect(visibleNavItems("user")[0].id).toBe("content");
  });

  it("an item that loses its group head (More-sheet exclusion) stays in its group", () => {
    const visible = visibleNavItems("admin").filter((n) => n.id !== "support" && n.id !== "overview");
    const groups = groupNavItems(visible, NAV_ITEMS);
    expect(ids(groups.find((g) => g.group === "Support")!.items)).toEqual(["reviews"]);
    expect(ids(groups.find((g) => g.group === UNGROUPED)!.items)).toEqual(["knowledge"]);
    expect(ids(groups.find((g) => g.group === "Product")!.items)).not.toContain("reviews");
  });

  it("a collapsed group still shows the current tab", () => {
    const money = groupNavItems(visibleNavItems("admin"), NAV_ITEMS).find((g) => g.group === "Money and ads")!;
    expect(ids(itemsToShow(money.items, true, "apple-ads"))).toEqual(["apple-ads"]);
    expect(itemsToShow(money.items, true, "content")).toEqual([]);
    expect(itemsToShow(money.items, false, "content")).toHaveLength(money.items.length);
  });

  it("turns group labels into id-safe slugs", () => {
    expect(groupSlug("Money and ads")).toBe("money-and-ads");
    expect(groupSlug("Support")).toBe("support");
    expect(groupSlug("")).toBe("other");
  });
});

describe("nav folding", () => {
  it("a new browser has only Money and ads open", () => {
    expect(DEFAULT_OPEN_GROUPS).toEqual(["Money and ads"]);
    const open = parseOpenGroups(null);
    expect(isGroupFolded("Money and ads", open, 5)).toBe(false);
    for (const g of ["Creators", "Content", "Product", "Support"]) expect(isGroupFolded(g, open, 5)).toBe(true);
  });

  it("parses stored open groups defensively", () => {
    expect(parseOpenGroups("not json")).toEqual(["Money and ads"]);
    expect(parseOpenGroups('{"a":1}')).toEqual(["Money and ads"]);
    expect(parseOpenGroups('["Creators", 3, "Support"]')).toEqual(["Creators", "Support"]);
    // Everything folded on purpose stays folded.
    expect(parseOpenGroups("[]")).toEqual([]);
  });

  it("never folds the ungrouped top or a group that is the only one visible", () => {
    expect(isGroupFolded(UNGROUPED, [], 5)).toBe(false);
    expect(isGroupFolded("Content", [], 1)).toBe(false);
    expect(isGroupFolded("Content", [], 2)).toBe(true);
  });
});

describe("find a tab", () => {
  const admin = visibleNavItems("admin");

  it("returns nothing for an empty query", () => {
    expect(searchNavItems(admin, "")).toEqual([]);
    expect(searchNavItems(admin, "   ")).toEqual([]);
  });

  it("puts label prefixes first, then word starts, then label contains, then description", () => {
    // "Creators" and "Creator Pipeline" start with it; nothing else's label does.
    expect(ids(searchNavItems(admin, "cre"))).toEqual(["creators", "creator-pipeline"]);
    // a word in the label starting with it; ties keep nav order
    expect(ids(searchNavItems(admin, "ads"))).toEqual(["apple-ads", "competitor-ads"]);
    // "Support Inbox" (label) beats Creator Pipeline (description only), though it comes later in the nav
    expect(ids(searchNavItems(admin, "inbox"))).toEqual(["support", "creator-pipeline"]);
    expect(ids(searchNavItems(admin, "pipe"))[0]).toBe("creator-pipeline");
  });

  it("is case-insensitive and trims", () => {
    expect(ids(searchNavItems(admin, "  ROAD "))).toEqual(["roadmap"]);
  });

  it("a viewer can never find an admin-only tab", () => {
    expect(searchNavItems(visibleNavItems("user"), "support")).toEqual([]);
    expect(ids(searchNavItems(visibleNavItems("user"), "caption"))).toEqual(["captions"]);
  });

  it("no match gives an empty list", () => {
    expect(searchNavItems(admin, "zzz")).toEqual([]);
  });
});

describe("waiting on you", () => {
  const admin = visibleNavItems("admin");

  it("lists tabs with a count or an alert, alerted first, otherwise nav order", () => {
    const w = waitingNavItems(admin, { creators: 3, "creator-pipeline": 7, support: 1 }, { support: true });
    expect(ids(w)).toEqual(["support", "creators", "creator-pipeline"]);
  });

  it("treats a count of 0 as not waiting and lists an alert with no count", () => {
    expect(ids(waitingNavItems(admin, { creators: 0, support: 0 }, { support: true }))).toEqual(["support"]);
    expect(waitingNavItems(admin, { creators: 0 }, undefined)).toEqual([]);
    expect(waitingNavItems(admin, undefined, undefined)).toEqual([]);
  });

  it("only lists tabs visible in this view", () => {
    expect(waitingNavItems(visibleNavItems("user"), { support: 4, creators: 2 }, { support: true })).toEqual([]);
  });
});

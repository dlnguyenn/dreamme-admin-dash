/**
 * Sidebar groups (Money and ads / Creators / Content / Product / Support),
 * plus the pure parts of the menu: tab search and the "Waiting on you" list.
 *
 * In NAV_ITEMS a `group` label sits only on the first item of each run; items
 * before the first label (Overview, Knowledge) are ungrouped. That head item
 * can drop out of what's rendered (viewer role hides adminOnly items, the
 * mobile More sheet skips tabs that have a bottom-bar slot), so membership is
 * worked out from the full ordered list, never from the filtered one.
 */

export interface GroupableItem<Id extends string = string> {
  id: Id;
  group?: string;
}

export interface NavGroup<T> {
  group: string;
  items: T[];
}

/** Items before the first labelled item fall under this (none today). */
export const UNGROUPED = "";

/** id → group label, walking the full ordered nav list. */
export function navGroupMap<Id extends string>(
  all: readonly GroupableItem<Id>[],
): Map<Id, string> {
  const map = new Map<Id, string>();
  let current = UNGROUPED;
  for (const item of all) {
    if (item.group) current = item.group;
    map.set(item.id, current);
  }
  return map;
}

/**
 * Split `visible` (any subset of `all`, in display order) into groups in the
 * order they first appear. Groups with no visible items are left out.
 */
export function groupNavItems<T extends GroupableItem>(
  visible: readonly T[],
  all: readonly GroupableItem<T["id"]>[],
): NavGroup<T>[] {
  const map = navGroupMap(all);
  const out: NavGroup<T>[] = [];
  const byGroup = new Map<string, NavGroup<T>>();
  for (const item of visible) {
    const g = map.get(item.id) ?? UNGROUPED;
    let bucket = byGroup.get(g);
    if (!bucket) {
      bucket = { group: g, items: [] };
      byGroup.set(g, bucket);
      out.push(bucket);
    }
    bucket.items.push(item);
  }
  return out;
}

/** A group label as an id-safe slug ("Money and ads" -> "money-and-ads"). */
export function groupSlug(group: string): string {
  return group.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "other";
}

export interface SearchableItem {
  id: string;
  label: string;
  desc: string;
}

/**
 * Tabs matching a "Find a tab" query, best first: label starts with it, then
 * a word in the label starts with it, then the label contains it, then only
 * the description does. Ties keep nav order. Empty query: no results.
 */
export function searchNavItems<T extends SearchableItem>(items: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rank = (item: T): number => {
    const label = item.label.toLowerCase();
    if (label.startsWith(q)) return 0;
    if (label.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 1;
    if (label.includes(q)) return 2;
    if (item.desc.toLowerCase().includes(q)) return 3;
    return -1;
  };
  return items
    .map((item, i) => ({ item, i, r: rank(item) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.item);
}

/**
 * "Waiting on you": visible tabs with a count above 0 or an alert, alerted
 * ones first, otherwise in nav order. Built from `visible` so a tab hidden in
 * this view never shows up, whatever counts are passed in.
 */
export function waitingNavItems<T extends { id: string }>(
  visible: readonly T[],
  badges: Partial<Record<T["id"], number>> | undefined,
  alerts: Partial<Record<T["id"], boolean>> | undefined,
): T[] {
  const alerted = (i: T) => !!alerts?.[i.id as T["id"]];
  const counted = (i: T) => (badges?.[i.id as T["id"]] ?? 0) > 0;
  return [
    ...visible.filter(alerted),
    ...visible.filter((i) => !alerted(i) && counted(i)),
  ];
}

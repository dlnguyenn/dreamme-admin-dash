/**
 * The "Waiting on you" tab: one list of everything that waits for the owner's answer, oldest first.
 *
 * The list is built once a day in the vault (`.claude-setup/waiting-on-dan.js build`) and pushed here by
 * `waiting-on-dan.js push` (POST /api/waiting-on-you/sync, the ingest token). Presses in the tab (Done, Snooze,
 * Undo, the default go-ahead switch) are kept as actions. Until the vault page has taken an action in, the tab
 * lays it over the last snapshot, so nothing pressed is lost between pushes. Table: migration 0176.
 *
 * Pure: no fetch, no env. Shared by the routes, the tab and the tests.
 */
import { z } from "zod";
import { knowledgePageHref } from "./knowledge-shared";

export const WAITING_KINDS = ["design", "build", "copy", "creator", "money", "other"] as const;
export type WaitingKind = (typeof WAITING_KINDS)[number];

/** One item, as the vault page stores it (wiki/waiting-on-dan.md, its data block). */
export interface WaitingItem {
  id: string;
  kind: WaitingKind;
  title: string;
  /** YYYY-MM-DD, when it started waiting. */
  since: string;
  context: string;
  recommend: string;
  link: string;
  source: string;
  private: boolean;
  stale: boolean;
}

/** A line from the vault log that went ahead by default in the last 7 days. */
export interface WentAhead {
  date: string;
  text: string;
  kind?: string;
}

/** The list as the vault pushed it, or as the tab sees it after the actions are laid over it. */
export interface WaitingList {
  /** ISO time the vault page was built. */
  built: string;
  default_go_ahead: boolean;
  /** Open items only: the vault leaves out what it already cleared or snoozed. */
  items: WaitingItem[];
  problems: string[];
  creators: string[];
  went_ahead: WentAhead[];
  /** Items snoozed on the vault page (not shown). */
  snoozed: number;
}

export interface WaitingCounts {
  open: number;
  design_build: number;
  oldest_days: number;
  oldest_title: string | null;
  snoozed: number;
}

export interface WaitingView extends WaitingList {
  counts: WaitingCounts;
}

export type WaitingActionName = "done" | "snooze" | "undo" | "switch";

export interface WaitingAction {
  id: number;
  item_id: string | null;
  action: WaitingActionName;
  /** snooze: YYYY-MM-DD it comes back. switch: "on" or "off". */
  value: string | null;
  at: string;
}

// ---------------------------------------------------------------------------
// Dates. Plain YYYY-MM-DD days, counted the way the vault script counts them.

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const dayNum = (s: string) => Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY);

/** The local calendar day of a time (the browser's own day, as the vault uses the computer's). */
export const localDay = (d: Date = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function daysBetween(from: string, to: string): number {
  return isDay(from) && isDay(to) ? dayNum(to) - dayNum(from) : 0;
}

export function addDays(day: string, n: number): string {
  return new Date((dayNum(day) + n) * DAY).toISOString().slice(0, 10);
}

/** How long an item has waited, in whole days, never below 0. */
export const daysWaiting = (it: Pick<WaitingItem, "since">, today: string) => Math.max(0, daysBetween(it.since, today));

/** The three snooze choices, as in the Creators "Needs you" menu. The value is the day it comes back. */
export const SNOOZE_CHOICES = [
  { label: "Until tomorrow", days: 1, text: "until tomorrow" },
  { label: "For 3 days", days: 3, text: "for 3 days" },
  { label: "For a week", days: 7, text: "for a week" },
] as const;

export const snoozeUntil = (today: string, days: number) => addDays(today, days);

/** A list older than this, or none at all, shows "List not built since ..." and no counts. */
export const OLD_AFTER_HOURS = 48;

export function listIsOld(built: string | null | undefined, now: number): boolean {
  const t = built ? Date.parse(built) : NaN;
  return !Number.isFinite(t) || now - t > OLD_AFTER_HOURS * 3_600_000;
}

// ---------------------------------------------------------------------------
// Laying the actions over the list

/**
 * Pending actions over a list, in the order they were pressed. Done hides an item; Snooze hides it until its day
 * (counted under snoozed); Undo cancels the Done or Snooze before it; the last switch sets the default go-ahead.
 * Returns the items oldest first and the counts worked out again.
 */
export function mergeActions(list: WaitingList, actions: readonly WaitingAction[], today: string): WaitingView {
  const state = new Map<string, { done: true } | { until: string }>();
  let goAhead = list.default_go_ahead;
  for (const a of [...actions].sort((x, y) => x.id - y.id)) {
    if (a.action === "switch") goAhead = a.value === "on";
    else if (!a.item_id) continue;
    else if (a.action === "done") state.set(a.item_id, { done: true });
    else if (a.action === "snooze" && a.value && isDay(a.value)) state.set(a.item_id, { until: a.value });
    else if (a.action === "undo") state.delete(a.item_id);
  }
  let snoozed = list.snoozed;
  const items = list.items.filter((it) => {
    const s = state.get(it.id);
    if (!s) return true;
    if ("done" in s) return false;
    if (s.until > today) {
      snoozed++;
      return false;
    }
    return true;
  });
  items.sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { ...list, default_go_ahead: goAhead, items, snoozed, counts: countsOf(items, snoozed, today) };
}

export function countsOf(items: readonly WaitingItem[], snoozed: number, today: string): WaitingCounts {
  const oldest = items.reduce<WaitingItem | null>((o, it) => (!o || it.since < o.since ? it : o), null);
  return {
    open: items.length,
    design_build: items.filter((it) => it.kind === "design" || it.kind === "build").length,
    oldest_days: oldest ? daysWaiting(oldest, today) : 0,
    oldest_title: oldest?.title ?? null,
    snoozed,
  };
}

/** Design or build items above this stop new mock-ups (the vault's rule). */
export const DESIGN_BUILD_LIMIT = 10;

// ---------------------------------------------------------------------------
// Words

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Waiting 34 days · build · still open? (private)" */
export function itemMeta(it: WaitingItem, today: string): string {
  const d = daysWaiting(it, today);
  let s = `${d === 0 ? "New today" : `Waiting ${plural(d, "day", "days")}`} \u00b7 ${it.kind}`;
  if (it.stale) s += " \u00b7 still open?";
  if (it.private) s += " (private)";
  return s;
}

/** "2 days ago", "Yesterday", "Today" for a went-ahead line. */
export function dayAgo(day: string, today: string): string {
  const d = daysBetween(day, today);
  return d <= 0 ? "Today" : d === 1 ? "Yesterday" : `${d} days ago`;
}

/** A went-ahead log line for reading: without its "went ahead by default" lead-in, its links and its [[page]] marks. */
export function plainLine(text: string): string {
  return text
    .replace(/^\s*went ahead by default\s*[:,-]?\s*/i, "")
    .replace(/\s*->\s*(\[\[[^\]]*\]\]|https?:\/\/\S+)(\s*,\s*(\[\[[^\]]*\]\]|https?:\/\/\S+))*\s*$/, "")
    .replace(/\s*\(?https?:\/\/\S+\)?/g, "")
    .replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_, p: string, l?: string) => (l ?? p).trim())
    .trim();
}

/**
 * A went-ahead line split into its name and the rest. The vault log writes "<name>: went ahead by default ...";
 * other lines split at their first full stop.
 */
export function splitLine(text: string): { title: string; rest: string } {
  const named = /^(.{3,140}?):\s*went ahead by default\b[\s,.:;-]*(.*)$/i.exec(text.trim());
  if (named) {
    const rest = plainLine(named[2]);
    return { title: plainLine(named[1]), rest: rest.charAt(0).toUpperCase() + rest.slice(1) };
  }
  const plain = plainLine(text);
  const m = /^(.{6,140}?[^\s.])\.\s+(.+)$/.exec(plain);
  return m ? { title: m[1], rest: m[2] } : { title: plain, rest: "" };
}

/**
 * Where an item's link goes and what its button says. Web links open as they are (http and https only); a vault
 * page opens in the Knowledge tab. null when there is nothing to open.
 */
export function linkFor(link: string | null | undefined): { href: string; label: string } | null {
  const s = String(link ?? "").trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) {
    let u: URL;
    try {
      u = new URL(s);
    } catch {
      return null;
    }
    const host = u.hostname.replace(/^www\./, "");
    if (host === "github.com" && /\/pull\/\d+/.test(u.pathname)) return { href: u.href, label: "Open PR" };
    if (host === "discord.com" || host.endsWith(".discord.com")) return { href: u.href, label: "Open handoff" };
    if (host === "claude.ai") return { href: u.href, label: "Open chat" };
    return { href: u.href, label: "Open link" };
  }
  const page = /^\[\[([^\]|#]+)/.exec(s)?.[1] ?? (/^[\w./ -]+\.md$/.test(s) || /^wiki\/[\w./-]+$/.test(s) ? s : null);
  if (!page) return null;
  const slug = page.trim().replace(/\.md$/, "").split("/").pop();
  return slug ? { href: knowledgePageHref(slug), label: "Open page" } : null;
}

/** For the went-ahead rows: the first web link or [[page]] in the line. */
export function wentAheadLink(text: string): { href: string; label: string } | null {
  const url = /https?:\/\/[^\s)\]]+/.exec(text)?.[0];
  if (url) return linkFor(url);
  const m = /\[\[([^\]|#]+)/.exec(text);
  return m ? linkFor(`[[${m[1]}]]`) : null;
}

// ---------------------------------------------------------------------------
// What the routes accept

const str = (max: number) => z.string().max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const ItemSchema = z.object({
  id: str(200).min(1),
  kind: z.enum(WAITING_KINDS),
  title: str(500).min(1),
  since: day,
  context: str(2000).default(""),
  recommend: str(2000).default(""),
  link: str(2000).default(""),
  source: str(200).default(""),
  private: z.boolean().default(false),
  stale: z.boolean().default(false),
});

export const ListSchema = z.object({
  built: z.string().refine((s) => Number.isFinite(Date.parse(s)), "built must be a time"),
  default_go_ahead: z.boolean(),
  items: z.array(ItemSchema).max(500),
  problems: z.array(str(1000)).max(50).default([]),
  creators: z.array(str(1000)).max(50).default([]),
  went_ahead: z.array(z.object({ date: day, text: str(2000), kind: str(100).optional() })).max(200).default([]),
  snoozed: z.number().int().min(0).max(10_000).default(0),
});

/** The vault job's push: an optional new list, and the action ids it has taken into the page. */
export const SyncSchema = z.object({
  snapshot: ListSchema.optional(),
  applied: z.array(z.number().int().positive()).max(1000).default([]),
});

/** A press in the tab. */
export const ActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("done"), item_id: str(200).min(1) }),
  z.object({ action: z.literal("undo"), item_id: str(200).min(1) }),
  z.object({ action: z.literal("snooze"), item_id: str(200).min(1), value: day }),
  z.object({ action: z.literal("switch"), value: z.enum(["on", "off"]) }),
]);
export type ActionInput = z.infer<typeof ActionSchema>;

/** What GET /api/waiting-on-you answers. view is null when no list was ever pushed. */
export interface WaitingPayload {
  view: WaitingView | null;
  /** True when the list is missing or older than OLD_AFTER_HOURS: the tab then shows no counts. */
  old: boolean;
  today: string;
}

/** The answer for the page: the snapshot with the pending actions laid over it. */
export function payloadFor(list: WaitingList | null, actions: readonly WaitingAction[], today: string, now: number): WaitingPayload {
  return { view: list ? mergeActions(list, actions, today) : null, old: listIsOld(list?.built, now), today };
}

/** The day the request asked for (the browser's own day), or the server's UTC day. */
export function requestDay(v: string | null | undefined, now: number): string {
  if (v && isDay(v) && Math.abs(dayNum(v) - Math.floor(now / DAY)) <= 2) return v;
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * Is each account ready to post every day? Pure: the Organic Pipeline tab and
 * the morning alert both read this. Days are New York days.
 *
 * Pamba books an exact time, so its posts land on their day. HumanPost picks
 * the time itself, so its waiting posts are counted one a day from the first
 * open day. A post that should have gone out already is late, and late posts
 * never count as covering a day.
 *
 * HumanPost can leave a post on "posting" for days after it is live (12 of 12
 * checked on Facebook, Dec 22 2026), so an old "posting" post is unconfirmed,
 * not late.
 */
import { stageOf, toolOf, type OrganicPost, type Tool } from "./organic-pipeline";

export type DayState = "posted" | "booked" | "queued" | "empty";
export interface ReadyDay { day: string; state: DayState; at: string | null }
export interface AccountReady {
  account_id: string;
  account_name: string;
  platform: string;
  tool: Tool | null;
  /** Today first. */
  days: ReadyDay[];
  /** empty = nothing for today or later; gap = today or tomorrow is open; ready = both covered. */
  state: "empty" | "late" | "gap" | "ready";
  /** Covered without a break through this day, or null when today is open. */
  through: string | null;
  late: number;
  late_since: string | null;
  /** Old HumanPost posts still on "posting": probably live, not confirmed. They cover nothing. */
  unconfirmed: number;
  /** Drafts not marked "don't post". */
  drafts: number;
  last_posted: string | null;
}

export const READY_DAYS = 7;
const LATE_QUEUED_MS = 24 * 3_600_000; // HumanPost: a day in the queue
const LATE_BOOKED_MS = 3 * 3_600_000; // Pamba: the booked time, plus room for a slow phone

const ny = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
export const nyDay = (t: number | string) => ny.format(new Date(t));
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function accountReadiness(posts: OrganicPost[], now: number): AccountReady[] {
  const today = nyDay(now);
  const by = new Map<string, OrganicPost[]>();
  for (const p of posts) {
    if (!p.account_id || stageOf(p.status) === "stopped") continue;
    by.set(p.account_id, [...(by.get(p.account_id) ?? []), p]);
  }
  const out = [...by].map(([account_id, all]): AccountReady => {
    const days: ReadyDay[] = Array.from({ length: READY_DAYS }, (_, i) => ({ day: addDays(today, i), state: "empty", at: null }));
    const liveAt = all.filter((p) => stageOf(p.status) === "live" && p.posted_at).map((p) => p.posted_at as string).sort();
    const last_posted = liveAt[liveAt.length - 1] ?? null;
    if (last_posted && nyDay(last_posted) === today) days[0] = { day: today, state: "posted", at: last_posted };

    const waiting = all.filter((p) => stageOf(p.status) === "scheduled");
    const late: string[] = [];
    let undated = 0;
    let unconfirmed = 0;
    for (const p of waiting) {
      if (p.scheduled_for) {
        if (now - Date.parse(p.scheduled_for) > LATE_BOOKED_MS) late.push(p.scheduled_for);
        else {
          const d = days.find((x) => x.day === nyDay(p.scheduled_for as string)); // past the strip: not shown
          if (d && (d.state === "empty" || (d.state === "booked" && (d.at as string) > p.scheduled_for))) Object.assign(d, { state: "booked", at: p.scheduled_for });
        }
      } else if (p.queued_at && now - Date.parse(p.queued_at) > LATE_QUEUED_MS) {
        if (p.status === "posting") unconfirmed++;
        else late.push(p.queued_at);
      }
      else undated++;
    }
    for (const d of days) if (undated > 0 && d.state === "empty") { d.state = "queued"; undated--; }

    const open = days.findIndex((d) => d.state === "empty");
    const ahead = days.some((d) => d.state === "booked" || d.state === "queued");
    const named = all.find((p) => p.account_name);
    return {
      account_id,
      account_name: named?.account_name ?? account_id,
      platform: all[0].platform,
      tool: all.map(toolOf).find(Boolean) ?? null,
      days,
      state: open === -1 || open >= 2 ? "ready" : late.length || unconfirmed ? "late" : ahead ? "gap" : "empty",
      through: open === -1 ? days[days.length - 1].day : open > 0 ? days[open - 1].day : null,
      late: late.length,
      late_since: late.sort()[0] ?? null,
      unconfirmed,
      drafts: all.filter((p) => stageOf(p.status) === "draft" && !p.hold_reason).length,
      last_posted,
    };
  });
  const order = { empty: 0, late: 1, gap: 2, ready: 3 };
  return out.sort((a, b) => order[a.state] - order[b.state] || a.account_name.localeCompare(b.account_name) || a.platform.localeCompare(b.platform));
}

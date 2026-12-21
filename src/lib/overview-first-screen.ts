/**
 * Pure rules behind the Overview's first screen (tested in
 * tests/overview-first-screen.test.ts): the "Needs you" list (action words,
 * the count rows and how they merge with urgent alerts), the one-line read
 * next to the title, and the width breakpoints.
 */
import type { UrgentAlert } from "@/lib/overview-alerts";

// ---------------------------------------------------------------------------
// Needs you

export type ActionWord = "Fix" | "Reply" | "Review" | "Decide" | "Check";

/**
 * The verb on a row, from what the item is (its id prefix) and then how bad
 * it is: people waiting get Reply, things to look over get Review, tests get
 * Decide, anything else critical is Fix, the rest Check.
 */
export function actionWord(a: Pick<UrgentAlert, "id" | "level">): ActionWord {
  const id = a.id;
  if (id.startsWith("support:") || id.startsWith("reviews:") || id === "count:support") {
    return "Reply";
  }
  if (id === "count:creator-review" || id === "count:ad-comments" || id.startsWith("competitor-format:") || id === "creator-views") return "Review";
  if (id.startsWith("experiment-") || id === "count:experiments") return "Decide";
  return a.level === "critical" ? "Fix" : "Check";
}

/** Counts the app already has; undefined or null = not known. */
export interface NeedsYouCounts {
  supportUnread?: number | null;
  /** Support threads unanswered more than 24 hours. */
  supportAttention?: number | null;
  /** Creator videos waiting for a review. */
  creatorReview?: number | null;
  /** Comments on our Meta ads that need a reply or hiding. */
  adComments?: number | null;
  /** The daily ad comment check failed or is over 36 hours old. */
  adCommentsStale?: boolean | null;
  /** Experiments that need a decision (experiment check). */
  experimentsNeedYou?: number | null;
  /** The owner's "Waiting on you" list: open items and the oldest in days. null when missing or old. */
  waitingOpen?: number | null;
  waitingOldest?: number | null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pos = (n: number | null | undefined): number => (n != null && Number.isFinite(n) && n > 0 ? Math.round(n) : 0);

/**
 * Rows for the counts, shaped like alerts so dismissal works the same way.
 * The fingerprint is the count, so a dismissed row comes back when it
 * changes. A problem an alert already covers is not listed twice: no support
 * row when a support alert exists, and experiments the check already listed
 * one by one are taken off the experiments count.
 */
export function countRows(counts: NeedsYouCounts, alerts: readonly UrgentAlert[] | null): UrgentAlert[] {
  const all = alerts ?? [];
  const out: UrgentAlert[] = [];

  const unread = pos(counts.supportUnread);
  const waiting = pos(counts.supportAttention);
  if ((unread > 0 || waiting > 0) && !all.some((a) => a.id.startsWith("support:"))) {
    out.push({
      id: "count:support",
      fingerprint: `${unread}:${waiting}`,
      level: "warning",
      title: waiting > 0 ? `${plural(waiting, "support thread")} waiting over 24 hours` : `${plural(unread, "unread support message")}`,
      // With nothing unread, "0 unread" says nothing; the title already does.
      detail: waiting > 0 ? (unread > 0 ? `${unread} unread in the support inbox.` : "") : "In the support inbox.",
      link: { tab: "support", label: "Support Inbox" },
    });
  }

  const review = pos(counts.creatorReview);
  if (review > 0) {
    out.push({
      id: "count:creator-review",
      fingerprint: String(review),
      level: "warning",
      title: `${plural(review, "creator video")} to review`,
      detail: "Sent by creators and not reviewed yet.",
      link: { tab: "creators", label: "Creators" },
    });
  }

  const comments = pos(counts.adComments);
  const stale = !!counts.adCommentsStale;
  if (comments > 0 || stale) {
    out.push({
      id: comments > 0 ? "count:ad-comments" : "ad-comments-check",
      fingerprint: comments > 0 ? `${comments}${stale ? ":stale" : ""}` : "stale",
      level: "warning",
      title: comments > 0 ? `${plural(comments, "ad comment needs", "ad comments need")} you` : "Ad comments weren't checked",
      detail: comments > 0
        ? stale ? "The last check failed or is old, so there may be more." : "Hide or reply from the list."
        : "The last daily check failed or is over 36 hours old.",
      link: { tab: "comments", label: "Ad comments" },
    });
  }

  const listed = all.filter((a) => a.id.startsWith("experiment-")).length;
  const tests = pos(counts.experimentsNeedYou) - listed;
  if (tests > 0) {
    out.push({
      id: "count:experiments",
      fingerprint: String(tests),
      level: "warning",
      title: `${plural(tests, listed > 0 ? "more test" : "test", listed > 0 ? "more tests" : "tests")} need${tests === 1 ? "s" : ""} a decision`,
      detail: "From the latest experiment check.",
      link: { tab: "experiments", label: "Experiments" },
    });
  }

  const open = pos(counts.waitingOpen);
  if (open > 0) {
    const oldest = pos(counts.waitingOldest);
    out.push({
      id: "count:waiting",
      fingerprint: `${open}:${oldest}`,
      level: "warning",
      title: `${open} waiting on you, oldest ${plural(oldest, "day")}`,
      detail: "Decisions only you can make, oldest first.",
      link: { tab: "waiting", label: "Waiting on you" },
    });
  }

  return out;
}

/**
 * One list, most urgent first: critical alerts, then support waiting over
 * 24 hours, then the other alerts, then the other counts. Order within each
 * band is kept.
 */
export function mergeNeedsYou(alerts: readonly UrgentAlert[] | null, counts: NeedsYouCounts): UrgentAlert[] {
  const rows = countRows(counts, alerts);
  const list = alerts ?? [];
  const supportWaiting = rows.filter((r) => r.id === "count:support" && pos(counts.supportAttention) > 0);
  return [
    ...list.filter((a) => a.level === "critical"),
    ...supportWaiting,
    ...list.filter((a) => a.level !== "critical"),
    ...rows.filter((r) => !supportWaiting.includes(r)),
  ];
}

/** Rows shown before "Show all". */
export const NEEDS_YOU_MAX = 7;

// ---------------------------------------------------------------------------
// Verdict line

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
/** Whole trials: "about 41 a day", never "41.3". */
const count = (n: number) => Math.round(n).toLocaleString("en-US");

/**
 * Up to two short sentences from numbers already on the page. Trials:
 * yesterday against the usual (the 7 days before), steady within 15%. MRR:
 * the 7-day change. Either input missing leaves its sentence out; no causes.
 */
export function verdictLine(input: {
  trialsYesterday: number | null | undefined;
  usualPerDay: number | null | undefined;
  mrrChange7d: number | null | undefined;
}): string[] {
  const out: string[] = [];
  const y = input.trialsYesterday;
  const usual = input.usualPerDay;
  if (y != null && usual != null && Number.isFinite(y) && Number.isFinite(usual) && usual > 0) {
    const ratio = (y - usual) / usual;
    if (Math.abs(ratio) <= 0.15) out.push(`Trials are steady at about ${count(usual)} a day.`);
    else out.push(`Trials are ${ratio > 0 ? "up" : "down"}: ${count(y)} yesterday against ${count(usual)} a day usually.`);
  }
  const m = input.mrrChange7d;
  if (m != null && Number.isFinite(m)) {
    if (Math.round(m) === 0) out.push("MRR is flat over 7 days.");
    else out.push(`MRR is ${m > 0 ? "up" : "down"} ${money(m)} in 7 days.`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Layout

export type OverviewLayout = "wide" | "mid" | "narrow";

/**
 * From the Overview's own width (0 = not measured yet: assume desktop unless
 * the viewport is a phone, so the first paint doesn't jump).
 */
export function overviewLayout(width: number, isMobile: boolean): OverviewLayout {
  if (width <= 0) return isMobile ? "narrow" : "wide";
  // 900 keeps a 1280px laptop (about 950px of content beside the menu) on the wide layout.
  if (width >= 900) return "wide";
  if (width >= 640) return "mid";
  return "narrow";
}

export const STRIP_COLUMNS: Record<OverviewLayout, number> = { wide: 6, mid: 3, narrow: 2 };

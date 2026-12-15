/**
 * Cancel emails — pure rules and copy (no I/O), tested in
 * tests/cancel-emails.test.ts.
 *
 * One plain-text question from Dan, 5-10 minutes after someone turns renewal
 * off: "what made you cancel?". Paid and trial cancels have separate switches
 * (cancel_email_config), because a trial cancel email would also reach the
 * no-email arm of the trial email test. Route: /api/cron/cancel-emails.
 */
import { firstName, isRealUserId, type RcEventLite } from "@/lib/trial-emails/core";

const MIN = 60_000;
/** Wait this long, so someone who changes their mind at once gets nothing. */
export const MIN_AGE_MS = 5 * MIN;
/** Never email later than this: after an outage, stay quiet instead. */
export const MAX_AGE_MS = 60 * MIN;
/** Anyone who wrote to support this recently has already told us. */
export const SUPPORT_LOOKBACK_MS = 30 * 24 * 60 * MIN;

/** A trial cancelled sooner than this after it started gets no email (Dan, 2026-12-15). */
export const MIN_TRIAL_MS = 3 * 60 * MIN;

export type CancelKind = "paid" | "trial";

export interface CancelEvent {
  id: string;
  app_user_id: string;
  original_transaction_id: string | null;
  product_id: string | null;
  period_type: string | null;
  store: string | null;
  event_at: string;
  received_at: string;
}

export interface CancelConfig {
  paid_enabled: boolean;
  paid_started_at: string | null;
  trial_enabled: boolean;
  trial_started_at: string | null;
}

export function kindOf(periodType: string | null): CancelKind | null {
  if (periodType === "NORMAL") return "paid";
  if (periodType === "TRIAL") return "trial";
  return null;
}

/** Is this cancel covered by a switch that was already on when it happened? */
export function switchedOn(ev: CancelEvent, cfg: CancelConfig): boolean {
  const kind = kindOf(ev.period_type);
  if (!kind) return false;
  const on = kind === "paid" ? cfg.paid_enabled : cfg.trial_enabled;
  const since = kind === "paid" ? cfg.paid_started_at : cfg.trial_started_at;
  return on && !!since && Date.parse(ev.event_at) >= Date.parse(since);
}

/** The user's later events say the cancel no longer stands. `events` = every event of this person. */
export function changedSince(events: RcEventLite[], cancelledAt: string): "came_back" | "refunded" | null {
  const t = Date.parse(cancelledAt);
  const later = events.filter((e) => Date.parse(e.event_at) > t);
  if (events.some((e) => e.type === "CANCELLATION" && e.cancel_reason === "CUSTOMER_SUPPORT" && Date.parse(e.event_at) > t - 60 * 24 * 60 * MIN)) {
    return "refunded";
  }
  if (later.some((e) => ["UNCANCELLATION", "RENEWAL", "INITIAL_PURCHASE", "PRODUCT_CHANGE"].includes(e.type))) return "came_back";
  return null;
}

/** Trial cancels only: too soon after the trial started, or we can't tell when it did. */
export function trialTooNew(events: RcEventLite[], cancelledAt: string): "cancelled_within_3h" | "no_trial_start" | null {
  const t = Date.parse(cancelledAt);
  const starts = events
    .filter((e) => e.type === "INITIAL_PURCHASE" && e.period_type === "TRIAL" && Date.parse(e.event_at) <= t)
    .map((e) => Date.parse(e.event_at));
  if (!starts.length) return "no_trial_start";
  return t - Math.max(...starts) < MIN_TRIAL_MS ? "cancelled_within_3h" : null;
}

export interface CancelUser {
  email: string | null;
  display_name: string | null;
  language: string | null;
  birthday: string | null;
  is_admin: boolean | null;
  is_ugc_creator: boolean | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ageOn(birthday: string | null, now: Date): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthday ?? "");
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const before = now.getUTCMonth() + 1 < mo || (now.getUTCMonth() + 1 === mo && now.getUTCDate() < d);
  return now.getUTCFullYear() - y - (before ? 1 : 0);
}

/** Why this person must not be emailed, or null. */
export function userSkipReason(u: CancelUser | undefined, now: Date): string | null {
  if (!u?.email || !EMAIL_RE.test(u.email)) return "no_email";
  if (u.is_admin || u.is_ugc_creator || /@dreamme\.life$/i.test(u.email)) return "team_or_creator";
  if (u.language && !/^en\b/i.test(u.language)) return "not_english";
  const age = ageOn(u.birthday, now);
  if (age !== null && age < 18) return "under_18";
  return null;
}

export { isRealUserId };

// ---------------------------------------------------------------- copy --

/** "your monthly plan", "your free trial"... Unknown products are just "your plan". */
export function planWords(kind: CancelKind, productId: string | null): string {
  if (kind === "trial") return "your free trial";
  const p = (productId ?? "").toLowerCase();
  if (p.includes("yearly")) return "your yearly plan";
  if (p.includes("quarterly")) return "your quarterly plan";
  if (p.includes("monthly")) return "your monthly plan";
  return "your plan";
}

export const SUBJECT = "A quick question about DreamMe";

/** Dan's approved wording (2026-12-14); only the plan words change. */
export function renderCancelEmail(kind: CancelKind, productId: string | null, displayName: string | null): { subject: string; text: string } {
  const name = firstName(displayName);
  const text = `${name === "there" ? "Hi," : `Hi ${name},`}

I'm Dan, one of the co-founders of DreamMe. You recently canceled ${planWords(kind, productId)}, and that's completely okay.

I have one question: what made you cancel?

Even one sentence helps, and you can be blunt. Just hit reply. It comes straight to me and I read every one.

Thank you for giving DreamMe a try.

Dan
Co-founder, DreamMe

P.S. If you'd rather not get emails like this, tell me and I won't send another.
`;
  return { subject: SUBJECT, text };
}

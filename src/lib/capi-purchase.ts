/**
 * First subscription payments → Meta "Purchase", the pure part of
 * /api/cron/capi-purchase: which payments count, what the event looks like,
 * and what to do given the log. No I/O. Switches: migration 0178.
 */
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { MAX_EVENT_AGE_MS } from "@/lib/attr-capi";

/**
 * Meta's own app-event example uses "Purchase". RevenueCat's pearl-pack events
 * arrive under the App Events alias "fb_mobile_purchase". That ours lands in
 * the same Purchase row in Events Manager is to be confirmed on the first real
 * event.
 */
export const PURCHASE_EVENT_NAME = "Purchase";

/** One too-old event makes Meta reject the request, so stop an hour early. */
export const TOO_OLD_MS = MAX_EVENT_AGE_MS - 3_600_000;
export const MAX_ATTEMPTS = 5;
/**
 * Wait after attempt N (the index) before the next one: 5 attempts over about
 * 17 h, so an outage or an expired token doesn't use them all up in minutes.
 */
export const RETRY_BACKOFF_MS = [0, 15 * 60_000, 3_600_000, 4 * 3_600_000, 12 * 3_600_000];
/** Longer than the route can run (300 s), so a stale claim means a crashed run. */
export const STALE_CLAIM_MS = 15 * 60_000;

export interface PurchaseRow {
  id: string;
  type: string;
  period_type: string | null;
  store: string | null;
  environment: string | null;
  product_id: string | null;
  original_transaction_id: string | null;
  price_usd: number | string | null;
  event_at: string;
  received_at: string | null;
  is_trial_conversion?: unknown;
  is_family_share?: unknown;
  /** rc_events.raw->event->subscriber_attributes */
  attrs?: Record<string, { value?: unknown } | null> | null;
}

export const purchaseKind = (r: PurchaseRow) => (r.type === "INITIAL_PURCHASE" ? "direct" : "trial_conversion");

/** The first money a subscription brings in: a no-trial buy, or a trial converting. */
export function isFirstPayment(r: PurchaseRow): boolean {
  if (r.environment !== "PRODUCTION" || r.store !== "APP_STORE" || !r.original_transaction_id) return false;
  const price = Number(r.price_usd);
  if (!Number.isFinite(price) || price <= 0) return false;
  if (r.is_family_share === true) return false;
  if (r.period_type !== "NORMAL") return false;
  if (r.type === "INITIAL_PURCHASE") return true;
  return r.type === "RENEWAL" && (r.is_trial_conversion === true || r.is_trial_conversion === "true");
}

/**
 * When the person paid. event_at is RevenueCat's purchased_at, which for a
 * trial conversion is the start of the paid period. Apple bills ahead of it, so
 * the webhook usually reaches us about 8 h before event_at. The earlier of the
 * two is the closest to the real payment and is never in the future.
 */
export function paidAt(r: PurchaseRow): number {
  const event = Date.parse(r.event_at);
  const received = Date.parse(r.received_at ?? "");
  return Number.isNaN(received) ? event : Math.min(event, received);
}

/** `iPhone18,2-iOS-Version 27.2.1 (Build 24B156)` → model and OS version. */
export function parseDeviceVersion(s: string | null | undefined): { model: string; os: string } {
  const m = /^([\w,]+)-iOS-Version (\d+(?:\.\d+)*)/.exec(s ?? "");
  // 17.0 is the other senders' placeholder: CAPI rejects an empty OS version.
  return m ? { model: m[1], os: m[2] } : { model: "", os: "17.0" };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ZERO_UUID = "00000000-0000-0000-0000-000000000000";

function attr(r: PurchaseRow, name: string): string {
  const v = r.attrs?.[name]?.value;
  return typeof v === "string" ? v.trim() : "";
}

export const attAuthorized = (r: PurchaseRow) => attr(r, "$attConsentStatus") === "authorized";

/**
 * A web quiz sale: RevenueCat Web Billing, paid on dreamme.life. STRIPE rows are
 * an older checkout and stay out. Web plans have no trial, so the first payment
 * is always the INITIAL_PURCHASE.
 */
export function isWebFirstPayment(r: PurchaseRow): boolean {
  const price = Number(r.price_usd);
  return (
    r.environment === "PRODUCTION" &&
    r.store === "RC_BILLING" &&
    r.type === "INITIAL_PURCHASE" &&
    r.period_type === "NORMAL" &&
    r.is_family_share !== true &&
    !!r.original_transaction_id &&
    Number.isFinite(price) &&
    price > 0
  );
}

/** Fixed, never read from the row: a page address could carry the quiz id. */
export const WEB_PAGE_URL = "https://www.dreamme.life/start/paywall.html";
const FB_COOKIE_RE = /^fb\.\d\.\d+\.\S+$/;

/**
 * The CAPI event for a web sale. An allow-list like purchaseEvent: the row also
 * carries quiz_id, which leads to health answers and must never be added.
 */
export function webPurchaseEvent(r: PurchaseRow, now: number) {
  const email = attr(r, "$email").toLowerCase();
  const ip = attr(r, "$ip");
  const userAgent = attr(r, "$userAgent");
  const fbc = attr(r, "$fbc");
  const fbp = attr(r, "$fbp");
  return {
    event_name: PURCHASE_EVENT_NAME,
    event_time: Math.floor(Math.min(paidAt(r), now) / 1000),
    event_id: `purchase:${r.original_transaction_id}`,
    action_source: "website",
    event_source_url: WEB_PAGE_URL,
    user_data: {
      ...(email.includes("@") ? { em: [createHash("sha256").update(email).digest("hex")] } : {}),
      ...(isIP(ip) ? { client_ip_address: ip } : {}),
      ...(userAgent ? { client_user_agent: userAgent } : {}),
      ...(FB_COOKIE_RE.test(fbc) ? { fbc } : {}),
      ...(FB_COOKIE_RE.test(fbp) ? { fbp } : {}),
    },
    custom_data: {
      value: Number(r.price_usd),
      currency: "USD",
      content_type: "product",
      content_ids: r.product_id ? [r.product_id] : [],
    },
  };
}
export type WebPurchaseEvent = ReturnType<typeof webPurchaseEvent>;

/** The CAPI event. An allow-list: nothing else from the row may be added here. */
export function purchaseEvent(r: PurchaseRow, now: number) {
  const email = attr(r, "$email").toLowerCase();
  const anonId = attr(r, "$fbAnonId");
  const idfa = attr(r, "$idfa");
  const idfv = attr(r, "$idfv");
  const ip = attr(r, "$ip");
  const authorized = attAuthorized(r);
  const { model, os } = parseDeviceVersion(attr(r, "$deviceVersion"));
  return {
    event_name: PURCHASE_EVENT_NAME,
    event_time: Math.floor(Math.min(paidAt(r), now) / 1000),
    event_id: `purchase:${r.original_transaction_id}`,
    action_source: "app",
    user_data: {
      ...(email.includes("@") ? { em: [createHash("sha256").update(email).digest("hex")] } : {}),
      ...(anonId ? { anon_id: anonId } : {}),
      // Some denied users still carry a real IDFA. It only goes out with consent.
      ...(authorized && UUID_RE.test(idfa) && idfa !== ZERO_UUID ? { madid: idfa } : {}),
      ...(isIP(ip) ? { client_ip_address: ip } : {}),
    },
    // price_usd is the USD-converted gross price, the same number RevenueCat
    // sends Meta on Subscribe. Never pair it with the row's local currency.
    custom_data: {
      value: Number(r.price_usd),
      currency: "USD",
      content_type: "product",
      content_ids: r.product_id ? [r.product_id] : [],
    },
    app_data: {
      // Both follow ATT consent, mirroring what RevenueCat's Conversions API
      // events send for the same payment.
      advertiser_tracking_enabled: authorized ? 1 : 0,
      application_tracking_enabled: authorized ? 1 : 0,
      ...(UUID_RE.test(idfv) ? { vendor_id: idfv } : {}),
      extinfo: ["i2", "com.dreamme.app", "1", "1.0", os, model, "", "", "", "0", "0", "0", "0", "0", "0", ""],
    },
  };
}
export type PurchaseEvent = ReturnType<typeof purchaseEvent>;

/** Names of the match keys an event carries. Never the values. */
export function matchKeys(e: PurchaseEvent | WebPurchaseEvent): string[] {
  return [...Object.keys(e.user_data), ...("app_data" in e && e.app_data.vendor_id ? ["vendor_id"] : [])];
}

export type Verdict = "send" | "too_old" | "no_match_key";

export interface PurchaseItem {
  oid: string;
  row: PurchaseRow;
  paidAt: number;
  event: PurchaseEvent | WebPurchaseEvent;
  verdict: Verdict;
}

/**
 * First payments made at or after `cutoff`, one per transaction (the earliest).
 * Payments before the cutoff are dropped, not judged. `skipTooOld` is for the
 * dry run, whose lookback may be longer than Meta's 7 days. Web sales have their
 * own cutoff and stay out without one.
 */
export function selectPurchases(
  rows: PurchaseRow[],
  { now, cutoff, webCutoff = Infinity, skipTooOld = false }: { now: number; cutoff: number; webCutoff?: number; skipTooOld?: boolean },
): PurchaseItem[] {
  const first = new Map<string, PurchaseRow>();
  for (const r of rows.filter((r) => isFirstPayment(r) || isWebFirstPayment(r)).sort((a, b) => paidAt(a) - paidAt(b))) {
    const oid = r.original_transaction_id as string;
    if (!first.has(oid)) first.set(oid, r);
  }
  const out: PurchaseItem[] = [];
  for (const [oid, row] of first) {
    const paid = paidAt(row);
    const web = isWebFirstPayment(row);
    if (!(paid >= (web ? webCutoff : cutoff))) continue;
    const event = web ? webPurchaseEvent(row, now) : purchaseEvent(row, now);
    const u: Record<string, unknown> = event.user_data;
    // Meta requires a browser user agent on every website event.
    const matchable = web ? u.client_user_agent && (u.em || u.fbc || u.fbp) : u.em || u.anon_id || u.madid;
    const verdict: Verdict = !skipTooOld && now - paid > TOO_OLD_MS ? "too_old" : matchable ? "send" : "no_match_key";
    out.push({ oid, row, paidAt: paid, event, verdict });
  }
  return out;
}

export interface PurchaseLogRow {
  original_transaction_id: string;
  status: "claimed" | "sent" | "send_failed" | "gave_up" | "too_old" | "no_match_key";
  attempts: number;
  claimed_at: string | null;
}

export type ClaimDecision = "claim_new" | "retry" | "give_up" | "skip";

/**
 * A failed send waits out its backoff (no readable claimed_at counts as due); a
 * claim is retried once stale. That is safe: event_id is stable and Meta
 * dedupes on name + id. Giving up needs no wait.
 */
export function claimDecision(log: PurchaseLogRow | undefined, now: number): ClaimDecision {
  if (!log) return "claim_new";
  if (log.status !== "send_failed" && log.status !== "claimed") return "skip";
  const age = now - Date.parse(log.claimed_at ?? "");
  if (log.status === "claimed" && age <= STALE_CLAIM_MS) return "skip";
  if (log.attempts >= MAX_ATTEMPTS) return "give_up";
  if (log.status === "send_failed" && age < RETRY_BACKOFF_MS[log.attempts]) return "skip";
  return "retry";
}

/**
 * claimDecision plus the verdict. A payment that can't be sent is closed with
 * its verdict if it was never tried, or given up on if it aged out mid-retry
 * (at once, not after the backoff: by then it may be past the route's lookback).
 */
export function nextStep(verdict: Verdict, log: PurchaseLogRow | undefined, now: number): ClaimDecision | "close" {
  const d = claimDecision(log, now);
  if (verdict === "send") return d;
  if (d === "claim_new") return "close";
  if (log?.status === "send_failed") return "give_up";
  return d === "retry" ? "give_up" : d;
}

/** The event with every identifier blanked, for dry-run output. */
export function redactEvent(e: PurchaseEvent | WebPurchaseEvent) {
  return {
    ...e,
    event_id: "purchase:<redacted>",
    user_data: Object.fromEntries(Object.keys(e.user_data).map((k) => [k, "<redacted>"])),
    ...("app_data" in e ? { app_data: { ...e.app_data, ...(e.app_data.vendor_id ? { vendor_id: "<redacted>" } : {}) } } : {}),
  };
}

/**
 * Cancel emails — I/O. Internal Supabase through the service-role helpers;
 * the consumer database is read only. Addresses are read at send time and
 * never stored here.
 */
import { spGet, spPatch, spPost } from "@/lib/support/db";
import type { RcEventLite } from "@/lib/trial-emails/core";
import { MAX_AGE_MS, MIN_AGE_MS, SUPPORT_LOOKBACK_MS, type CancelConfig, type CancelEvent, type CancelKind, type CancelUser } from "./core";

export async function getConfig(): Promise<CancelConfig | null> {
  const rows = await spGet<CancelConfig[]>(
    "cancel_email_config?select=paid_enabled,paid_started_at,trial_enabled,trial_started_at&limit=1",
  );
  return rows[0] ?? null;
}

/** People who turned renewal off themselves, by when the news reached us. Oldest first. */
export async function recentCancels(now: Date): Promise<CancelEvent[]> {
  const iso = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const q = new URLSearchParams({
    select: "id,app_user_id,original_transaction_id,product_id,period_type,store,event_at,received_at",
    type: "eq.CANCELLATION",
    cancel_reason: "eq.UNSUBSCRIBE",
    environment: "eq.PRODUCTION",
    order: "received_at.asc",
  });
  // event_at is the indexed column; a cancel older than a day is not "just now".
  q.append("event_at", `gt.${iso(24 * 3_600_000)}`);
  q.append("received_at", `gt.${iso(MAX_AGE_MS)}`);
  q.append("received_at", `lte.${iso(MIN_AGE_MS)}`);
  return spGet<CancelEvent[]>(`rc_events?${q}`);
}

const inList = (ids: string[]) => `in.(${ids.map((x) => `"${x.replace(/["\\]/g, "")}"`).join(",")})`;

/** Event ids already handled, and people who already got (or are getting) the email. */
export async function handled(events: CancelEvent[]): Promise<{ events: Set<string>; people: Set<string> }> {
  if (!events.length) return { events: new Set(), people: new Set() };
  const [a, b] = await Promise.all([
    spGet<{ rc_event_id: string }[]>(`cancel_email_sends?select=rc_event_id&rc_event_id=${encodeURIComponent(inList(events.map((e) => e.id)))}`),
    spGet<{ app_user_id: string }[]>(
      `cancel_email_sends?select=app_user_id&skip_reason=is.null&app_user_id=${encodeURIComponent(inList([...new Set(events.map((e) => e.app_user_id))]))}`,
    ),
  ]);
  return { events: new Set(a.map((r) => r.rc_event_id)), people: new Set(b.map((r) => r.app_user_id)) };
}

/**
 * Claim this person for one email by inserting the row first. Two unique
 * indexes (the event, and one live row per person) mean overlapping runs
 * can't both win. Null = someone else has it. A row left with neither sent_at
 * nor skip_reason crashed mid-send; it is never retried.
 */
export async function claim(ev: CancelEvent, kind: CancelKind): Promise<string | null> {
  try {
    const rows = await spPost<{ id: string }>("cancel_email_sends", [
      {
        rc_event_id: ev.id,
        app_user_id: ev.app_user_id,
        original_transaction_id: ev.original_transaction_id,
        kind,
        product_id: ev.product_id,
        store: ev.store,
        cancelled_at: ev.event_at,
      },
    ]);
    return rows[0]?.id ?? null;
  } catch (e) {
    if (e instanceof Error && /Supabase 409/.test(e.message)) return null;
    throw e;
  }
}

export async function patchSend(id: string, patch: Record<string, unknown>) {
  await spPatch(`cancel_email_sends?id=eq.${encodeURIComponent(id)}`, patch);
}

export async function getSend(id: string): Promise<{ id: string; app_user_id: string; unsubscribed_at: string | null } | null> {
  const rows = await spGet<{ id: string; app_user_id: string; unsubscribed_at: string | null }[]>(
    `cancel_email_sends?select=id,app_user_id,unsubscribed_at&id=eq.${encodeURIComponent(id)}&limit=1`,
  );
  return rows[0] ?? null;
}

/** Every production event of this person, across all their subscriptions. */
export async function personEvents(appUserId: string): Promise<RcEventLite[]> {
  return spGet<RcEventLite[]>(
    `rc_events?select=type,period_type,event_at,price_usd,cancel_reason&environment=eq.PRODUCTION&app_user_id=eq.${encodeURIComponent(appUserId)}&order=event_at.asc`,
  );
}

/** Wrote to support in the last 30 days, or is still waiting on us. */
export async function inSupport(userId: string, email: string, now: Date): Promise<boolean> {
  const q = (v: string) => `"${v.replace(/["\\]/g, "")}"`;
  const since = new Date(now.getTime() - SUPPORT_LOOKBACK_MS).toISOString();
  const who = `(resolved_app_user_id.eq.${q(userId)},counterpart_email.eq.${q(email.toLowerCase())})`;
  const rows = await spGet<unknown[]>(
    `support_threads?select=id&last_inbound_at=gt.${encodeURIComponent(since)}&or=${encodeURIComponent(who)}&limit=1`,
  );
  return rows.length > 0;
}

async function cGet<T>(path: string): Promise<T> {
  const url = process.env.CONSUMER_SUPABASE_URL ?? "";
  const key = process.env.CONSUMER_SERVICE_ROLE_KEY ?? "";
  const res = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store" });
  if (!res.ok) throw new Error(`consumer ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json() as Promise<T>;
}

export async function cancelUser(id: string): Promise<CancelUser | undefined> {
  const rows = await cGet<CancelUser[]>(
    `users?select=email,display_name,language,birthday,is_admin,is_ugc_creator&id=eq.${encodeURIComponent(id)}&limit=1`,
  );
  return rows[0];
}

/** Still has a live subscription that renews (bought again, or on another store). */
export async function stillRenewing(id: string, now: Date): Promise<boolean> {
  const rows = await cGet<unknown[]>(
    `subscriptions?select=id&user_id=eq.${encodeURIComponent(id)}&environment=eq.production&is_active=is.true&auto_renew=is.true&expires_at=gt.${encodeURIComponent(now.toISOString())}&limit=1`,
  );
  return rows.length > 0;
}

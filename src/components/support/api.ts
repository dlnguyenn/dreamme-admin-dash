/**
 * Support Inbox — client-side API helpers (same-origin; the routes accept
 * same-origin calls behind the password gate).
 */
import type {
  InboxView,
  SubscriptionInfo,
  SupportDraftRow,
  SupportThreadRow,
  ThreadDetailPayload,
  ThreadStatus,
} from "@/lib/support/types";
import type { OfferCodeCounts, OfferCodeRow, OfferName } from "@/lib/support/offer-codes";
import type { OfferRedemption } from "@/lib/support/offer-redemptions";

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as
    | (T & { ok?: boolean; error?: string })
    | null;
  if (!res.ok || !body || body.ok === false) {
    throw new Error(body?.error || `request failed: ${res.status}`);
  }
  return body;
}

export async function fetchThreads(
  status?: InboxView,
  q?: string,
): Promise<{
  threads: SupportThreadRow[];
  unreadCount: number;
  /** open threads whose customer has waited >24h for a reply */
  needsAttentionCount: number;
  /** size of the Feature requests folder (absent on search results) */
  featureRequestCount?: number;
  /** set when ingestion has stalled — see lib/support/health.ts */
  health?: string | null;
}> {
  const params = new URLSearchParams();
  if (q?.trim()) {
    params.set("q", q.trim()); // search overrides the status filter
  } else if (status && status !== "open") {
    params.set("status", status);
  }
  const qs = params.toString() ? `?${params.toString()}` : "";
  return json(await fetch(`/api/support/threads${qs}`, { cache: "no-store" }));
}

export async function fetchThreadDetail(
  id: string,
): Promise<ThreadDetailPayload> {
  return json(
    await fetch(`/api/support/threads/${encodeURIComponent(id)}`, {
      cache: "no-store",
    }),
  );
}

/** Redemption status of the thread's offer codes; slow, so never awaited by the thread. */
export async function fetchThreadRedemptions(
  id: string,
): Promise<{ redemptions: Record<string, OfferRedemption> }> {
  return json(
    await fetch(`/api/support/threads/${encodeURIComponent(id)}/redemptions`, {
      cache: "no-store",
    }),
  );
}

export async function patchThread(
  id: string,
  patch: {
    status?: ThreadStatus;
    snoozed_until?: string | null;
    unread?: boolean;
    feature_request_moved_at?: string | null;
  },
): Promise<{ thread: SupportThreadRow }> {
  return json(
    await fetch(`/api/support/threads/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }),
  );
}

export async function sendReply(
  id: string,
  params: {
    body: string;
    draftId?: string;
    to?: string;
    /** per-dialog key so retries/double-clicks dedupe server-side */
    idempotencyKey?: string;
  },
): Promise<{ messageId: string; to: string }> {
  return json(
    await fetch(`/api/support/threads/${encodeURIComponent(id)}/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    }),
  );
}

export async function retriage(
  id: string,
): Promise<{ thread: SupportThreadRow; drafts: SupportDraftRow[] }> {
  return json(
    await fetch(`/api/support/threads/${encodeURIComponent(id)}/retriage`, {
      method: "POST",
    }),
  );
}

export interface StripeLookupResult {
  subscription: {
    id: string;
    status: string;
    cancel_at_period_end: boolean;
    current_period_end: number;
    trial_end: number | null;
  };
  latestCharge: {
    paymentIntentId: string | null;
    chargeId: string | null;
    amount: number;
    currency: string;
    created: number;
    refunded: boolean;
    amountRefunded: number;
  } | null;
}

export async function runAction(
  id: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return json(
    await fetch(`/api/support/threads/${encodeURIComponent(id)}/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

export interface StripeSuggestion {
  customerId: string;
  name: string | null;
  email: string | null;
  lastChargeAt: string | null;
  /** free-trial window and when billing actually started */
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  firstChargeAt: string | null;
  chargeCount: number;
  /** gross charged and refunded — net can be $0 with a real charge behind it */
  chargedUsd: number;
  refundedUsd: number;
  /** full SubscriptionInfo rows — the server embeds ctx.subscriptions
   *  verbatim, and the chips need stripeStatus/lastEventType to tell a
   *  past_due (still-retrying) sub from a truly inactive one */
  subscriptions: SubscriptionInfo[];
  totalSpentUsd: number;
}

/** "Maybe this user?" — auto-matched on the sender's name, or `q` search. */
export async function fetchSuggestions(
  id: string,
  q?: string,
): Promise<{ suggestions: StripeSuggestion[]; manual: boolean }> {
  const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return json(
    await fetch(`/api/support/threads/${encodeURIComponent(id)}/suggestions${qs}`, {
      cache: "no-store",
    }),
  );
}

export async function linkStripeCustomer(
  id: string,
  params: { customerId?: string; name?: string | null; unlink?: boolean },
): Promise<{ thread: SupportThreadRow }> {
  return json(
    await fetch(`/api/support/threads/${encodeURIComponent(id)}/link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    }),
  );
}

export async function fetchOfferCodes(): Promise<{
  codes: OfferCodeRow[];
  counts: OfferCodeCounts;
  /** redemption status by code; null when the lookup failed */
  redemptions: Record<string, OfferRedemption> | null;
}> {
  return json(await fetch(`/api/support/offer-codes`, { cache: "no-store" }));
}

export async function markOfferCode(
  code: string,
  used: boolean,
): Promise<{ code: OfferCodeRow }> {
  return json(
    await fetch(`/api/support/offer-codes`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, used }),
    }),
  );
}

function offerCodeUrl(id: string, offer: OfferName): string {
  return `/api/support/threads/${encodeURIComponent(id)}/offer-code?offer=${encodeURIComponent(offer)}`;
}

/** Next free code of one offer for this thread (same one on repeat). */
export async function claimThreadOfferCode(
  id: string,
  offer: OfferName,
): Promise<{ code: OfferCodeRow; created: boolean }> {
  return json(await fetch(offerCodeUrl(id, offer), { method: "POST" }));
}

export async function releaseThreadOfferCode(
  id: string,
  offer: OfferName,
): Promise<{ released: string }> {
  return json(await fetch(offerCodeUrl(id, offer), { method: "DELETE" }));
}

export async function pollNow(): Promise<{
  report: {
    emailsFetched: number;
    emailsInserted: number;
    feedbackFetched: number;
    feedbackInserted: number;
    threadsTriaged: number;
    threadsAutoClosed?: number;
    triageErrors: string[];
    legErrors: string[];
    healthAlert?: string | null;
  };
}> {
  return json(await fetch(`/api/support/poll`, { method: "POST" }));
}

export function timeAgo(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

/**
 * First subscription payments → Meta Conversions API Purchase, with value.
 *
 * Every 5 min (pg_cron, migration 0178) while capi_purchase_config.enabled is
 * on: no-trial buys and trial conversions paid after started_at, one event per
 * original_transaction_id, next to the Subscribe RevenueCat already sends. All
 * decisions are in src/lib/capi-purchase.ts.
 *
 * Web quiz sales go out as website events and have their own switch and start
 * time (web_enabled, web_started_at, migration 0183).
 *
 * Each event is claimed in capi_purchase_log before it is sent, so overlapping
 * ticks can't both send it. Errors and responses never carry the Meta token or
 * anything that identifies a person. Payments whose webhook arrives more than 7
 * days after the payment are never fetched and so never logged.
 *
 * Query params: ?dry_run=1 (writes and sends nothing, works with the switch
 * off) and, for dry runs only, ?hours=N (default 24, max 336). There is no
 * test_event_code on purpose: test-coded events to the live dataset are not
 * allowed here.
 */
import { NextResponse } from "next/server";
import { MAX_EVENT_AGE_MS } from "@/lib/attr-capi";
import { checkCronAuth } from "@/lib/auth-ingest";
import {
  attAuthorized,
  matchKeys,
  nextStep,
  purchaseKind,
  redactEvent,
  selectPurchases,
  type PurchaseItem,
  type PurchaseLogRow,
  type PurchaseRow,
} from "@/lib/capi-purchase";
import { withErrorReport } from "@/lib/errors/server-report";
import { resolveMeta } from "@/lib/meta-resolve";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const INTERNAL_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const INTERNAL_KEY = (process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY) ?? "";
const META_DATASET_ID = process.env.META_DATASET_ID ?? "1777837186267557";
const META_API_VERSION = process.env.META_API_VERSION ?? "v21.0";

const MAX_PER_RUN = 50;
/** Stop starting sends here, so a slow Meta can't run into maxDuration mid-send. */
const SEND_BUDGET_MS = 240_000;
const IN_CHUNK = 100;

async function sb<T>(path: string, init: { method?: string; prefer?: string; body?: unknown } = {}): Promise<T[]> {
  const res = await fetch(`${INTERNAL_URL}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: INTERNAL_KEY,
      Authorization: `Bearer ${INTERNAL_KEY}`,
      "Content-Type": "application/json",
      ...(init.prefer ? { Prefer: init.prefer } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Supabase ${res.status} on ${init.method ?? "GET"} ${path.split("?")[0]}`);
  return (await res.json()) as T[];
}

/** event_at is never before the payment time, so this is a superset of it. */
async function fetchRows(since: number): Promise<PurchaseRow[]> {
  const base =
    `rc_events?select=id,type,period_type,store,environment,product_id,original_transaction_id,price_usd,event_at,received_at,` +
    `is_trial_conversion:raw->event->is_trial_conversion,is_family_share:raw->event->is_family_share,` +
    `attrs:raw->event->subscriber_attributes` +
    `&environment=eq.PRODUCTION&period_type=eq.NORMAL&store=in.(APP_STORE,RC_BILLING)` +
    `&event_at=gte.${new Date(since).toISOString()}&order=event_at.asc&limit=1000`;
  // Filters match rc_events_direct_starts_idx (0160) and rc_events_trial_conversions_idx (0162).
  const [direct, conversions] = await Promise.all([
    sb<PurchaseRow>(`${base}&type=eq.INITIAL_PURCHASE`),
    sb<PurchaseRow>(`${base}&type=eq.RENEWAL&raw->event->>is_trial_conversion=eq.true`),
  ]);
  return [...direct, ...conversions];
}

async function fetchLog(oids: string[]): Promise<Map<string, PurchaseLogRow>> {
  const out = new Map<string, PurchaseLogRow>();
  for (let i = 0; i < oids.length; i += IN_CHUNK) {
    const list = oids.slice(i, i + IN_CHUNK).map((v) => `"${v.replace(/["\\]/g, "")}"`).join(",");
    const rows = await sb<PurchaseLogRow>(
      `capi_purchase_log?select=original_transaction_id,status,attempts,claimed_at&original_transaction_id=in.(${encodeURIComponent(list)})`,
    );
    for (const r of rows) out.set(r.original_transaction_id, r);
  }
  return out;
}

/** Insert the first log row for a payment. False = another run got there first. */
async function insertLog(it: PurchaseItem, state: { status: string; attempts: number; claimed_at: string | null }): Promise<boolean> {
  const rows = await sb("capi_purchase_log?on_conflict=original_transaction_id", {
    method: "POST",
    prefer: "resolution=ignore-duplicates,return=representation",
    body: [
      {
        original_transaction_id: it.oid,
        rc_event_id: it.row.id,
        product_id: it.row.product_id,
        value: it.event.custom_data.value,
        currency: it.event.custom_data.currency,
        paid_at: new Date(it.paidAt).toISOString(),
        att_authorized: attAuthorized(it.row),
        match_keys: it.verdict === "send" ? matchKeys(it.event) : [],
        ...state,
      },
    ],
  });
  return rows.length > 0;
}

/** Update the row only if it is still as we last saw it. False = another run changed it. */
async function patchLog(oid: string, seen: { status: string; attempts: number }, patch: Record<string, unknown>): Promise<boolean> {
  const rows = await sb(
    `capi_purchase_log?original_transaction_id=eq.${encodeURIComponent(oid)}&status=eq.${seen.status}&attempts=eq.${seen.attempts}`,
    { method: "PATCH", prefer: "return=representation", body: { ...patch, updated_at: new Date().toISOString() } },
  );
  return rows.length > 0;
}

/** One event per request, so one bad event can't block the others. Never throws. */
async function send(it: PurchaseItem, token: string): Promise<{ ok: boolean; response: unknown }> {
  try {
    const res = await fetch(
      `https://graph.facebook.com/${META_API_VERSION}/${META_DATASET_ID}/events?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: [it.event] }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    // Meta's "malformed access token" error repeats the token, so blank it.
    const body = JSON.parse((await res.text()).replaceAll(token, "<token>")) as { error?: unknown };
    return { ok: res.ok && !body.error, response: body };
  } catch (e) {
    // The name only: a message could contain the URL, and the URL has the token.
    return { ok: false, response: { error: e instanceof Error ? e.name : "Error" } };
  }
}

function dryRunReport(rows: PurchaseRow[], items: PurchaseItem[], hours: number) {
  const toSend = items.filter((i) => i.verdict === "send");
  const byValue = new Map<string, { source: string; value: number; currency: string; product_id: string | null; kind: string; n: number }>();
  const keyCounts: Record<string, number> = {};
  for (const { row, event } of toSend) {
    const { value, currency } = event.custom_data;
    const g = { source: event.action_source, value, currency, product_id: row.product_id, kind: purchaseKind(row), n: 0 };
    const id = JSON.stringify(g);
    if (!byValue.has(id)) byValue.set(id, g);
    byValue.get(id)!.n++;
    for (const k of matchKeys(event)) keyCounts[k] = (keyCounts[k] ?? 0) + 1;
  }
  return {
    ok: true,
    dry_run: true,
    lookback_hours: hours,
    rows_seen: rows.length,
    eligible: items.length,
    would_send: toSend.length,
    no_match_key: items.length - toSend.length,
    att_authorized: toSend.filter((i) => attAuthorized(i.row)).length,
    match_key_counts: keyCounts,
    by_value: [...byValue.values()].sort((a, b) => b.n - a.n || b.value - a.value),
    samples: toSend.slice(0, 3).map((i) => redactEvent(i.event)),
    web_samples: toSend.filter((i) => i.event.action_source === "website").slice(0, 3).map((i) => redactEvent(i.event)),
  };
}

async function handleGET(req: Request) {
  if (!checkCronAuth(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!INTERNAL_URL || !INTERNAL_KEY) {
    return NextResponse.json({ ok: false, error: "internal Supabase env missing" }, { status: 500 });
  }

  const params = new URL(req.url).searchParams;
  const now = Date.now();

  if (params.get("dry_run") === "1") {
    const n = Number(params.get("hours") ?? "24");
    const hours = Number.isFinite(n) ? Math.min(Math.max(n, 1), 336) : 24;
    const since = now - hours * 3_600_000;
    const rows = await fetchRows(since);
    // As if go-live were at the start of the window. The too-old rule is off so
    // a 14-day lookback is reported in full; a real run would skip those rows.
    return NextResponse.json(dryRunReport(rows, selectPurchases(rows, { now, cutoff: since, webCutoff: since, skipTooOld: true }), hours));
  }

  // select=* so this still runs before migration 0183 adds the web columns.
  const [config] = await sb<{ enabled: boolean; started_at: string | null; web_enabled?: boolean; web_started_at?: string | null }>(
    "capi_purchase_config?select=*&limit=1",
  );
  // Infinity = off: no payment is ever after it.
  const cutoff = config?.enabled && config.started_at ? Date.parse(config.started_at) : Infinity;
  const webCutoff = config?.web_enabled && config.web_started_at ? Date.parse(config.web_started_at) : Infinity;
  const earliest = Math.min(cutoff, webCutoff);
  if (!Number.isFinite(earliest)) {
    return NextResponse.json({ ok: true, enabled: false, sent: 0 });
  }

  const rows = await fetchRows(Math.max(earliest, now - MAX_EVENT_AGE_MS));
  const items = selectPurchases(rows, { now, cutoff, webCutoff });
  const log = await fetchLog(items.map((i) => i.oid));
  const steps = items.map((it) => ({ it, seen: log.get(it.oid), step: nextStep(it.verdict, log.get(it.oid), now) }));

  const counts = {
    rows_seen: rows.length,
    eligible: items.length,
    claimed: 0,
    sent: 0,
    failed: 0,
    retried: 0,
    gave_up: 0,
    too_old: 0,
    no_match_key: 0,
    skipped_logged: steps.filter((s) => s.step === "skip").length,
  };

  // Before any write, so a missing token never uses up an attempt.
  const meta = steps.some((s) => s.step === "claim_new" || s.step === "retry") ? await resolveMeta() : null;
  let tried = 0;
  for (const { it, seen, step } of steps) {
    if (step === "skip") continue;
    if (step === "close") {
      if (it.verdict !== "send" && (await insertLog(it, { status: it.verdict, attempts: 0, claimed_at: null }))) counts[it.verdict]++;
      continue;
    }
    if (step === "give_up") {
      if (seen && (await patchLog(it.oid, seen, { status: "gave_up" }))) counts.gave_up++;
      continue;
    }

    // Claimed one at a time, right before its send, so a run that stops early
    // leaves no claims behind.
    if (!meta || tried >= MAX_PER_RUN || Date.now() - now > SEND_BUDGET_MS) continue;
    tried++;
    const claim = { status: "claimed", attempts: (seen?.attempts ?? 0) + 1, claimed_at: new Date().toISOString() };
    const ours = seen ? await patchLog(it.oid, seen, claim) : await insertLog(it, claim);
    if (!ours) continue;
    counts.claimed++;
    if (seen) counts.retried++;

    const { ok, response } = await send(it, meta.token);
    if (ok) counts.sent++;
    else counts.failed++;
    await patchLog(it.oid, claim, { status: ok ? "sent" : "send_failed", meta_response: response });
  }

  const noToken = !meta && steps.some((s) => s.step === "claim_new" || s.step === "retry");
  // withErrorReport reports 5xx answers: 502 when a purchase was lost for good or
  // nothing can be sent. A failed send that will be retried stays 200.
  const alert = noToken || counts.gave_up > 0;
  return NextResponse.json(
    {
      ok: !alert && counts.failed === 0,
      ...counts,
      ...(noToken ? { send_error: "no Meta token (OAuth connection or META_ACCESS_TOKEN)" } : {}),
    },
    { status: alert ? 502 : 200 },
  );
}

export const GET = withErrorReport("/api/cron/capi-purchase", handleGET);

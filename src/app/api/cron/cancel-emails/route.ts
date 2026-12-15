/**
 * Cancel emails sender — fired every 5 minutes by pg_cron (migration 0166)
 * while a switch in cancel_email_config is on. Bearer CRON_SECRET only.
 *
 * Picks up cancels that reached us 5-60 minutes ago, re-checks each person
 * right before sending (came back, refunded, in support, unsubscribed...), and
 * sends one plain-text question. One email per person, ever.
 *
 *   ?dry=1  checks the last hour as if both switches were on; claims and
 *           sends nothing, returns counts only.
 */
import { NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/auth-ingest";
import { withErrorReport } from "@/lib/errors/server-report";
import { supportDbConfigured } from "@/lib/support/db";
import { consumerConfigured, isSuppressed } from "@/lib/trial-emails/db";
import { mailerReady } from "@/lib/trial-emails/send";
import { changedSince, isRealUserId, kindOf, renderCancelEmail, switchedOn, trialTooNew, userSkipReason, type CancelEvent, type CancelUser } from "@/lib/cancel-emails/core";
import { cancelUser, claim, getConfig, handled, inSupport, patchSend, personEvents, recentCancels, stillRenewing } from "@/lib/cancel-emails/db";
import { sendCancelEmail } from "@/lib/cancel-emails/send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Everything that must hold right before sending. */
async function check(ev: CancelEvent, now: Date): Promise<{ reason: string } | { user: CancelUser }> {
  if (!isRealUserId(ev.app_user_id)) return { reason: "anonymous_id" };
  const events = await personEvents(ev.app_user_id);
  const early = kindOf(ev.period_type) === "trial" ? trialTooNew(events, ev.event_at) : null;
  if (early) return { reason: early };
  const changed = changedSince(events, ev.event_at);
  if (changed) return { reason: changed };
  const user = await cancelUser(ev.app_user_id);
  const reason = userSkipReason(user, now);
  if (reason) return { reason };
  if (await isSuppressed(user!.email!)) return { reason: "unsubscribed" };
  if (await inSupport(ev.app_user_id, user!.email!, now)) return { reason: "in_support" };
  if (await stillRenewing(ev.app_user_id, now)) return { reason: "still_renewing" };
  return { user: user! };
}

async function handleGET(req: Request) {
  if (!checkCronAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!supportDbConfigured() || !consumerConfigured()) return NextResponse.json({ ok: false, error: "Supabase env missing" }, { status: 500 });
  const dry = new URL(req.url).searchParams.get("dry") === "1";
  const cfg = await getConfig();
  if (!dry && !cfg?.paid_enabled && !cfg?.trial_enabled) return NextResponse.json({ ok: true, enabled: false });
  if (!mailerReady()) return NextResponse.json({ ok: false, error: "DREAMME_SMTP_PASS not set" }, { status: 500 });

  const now = new Date();
  const counts = { seen: 0, sent: { paid: 0, trial: 0 }, skipped: {} as Record<string, number>, errors: [] as string[] };
  const skip = (r: string) => (counts.skipped[r] = (counts.skipped[r] ?? 0) + 1);

  const all = await recentCancels(now);
  const due = dry ? all.filter((e) => kindOf(e.period_type)) : all.filter((e) => switchedOn(e, cfg!));
  counts.seen = due.length;
  const done = await handled(due);
  for (const ev of due) {
    if (done.events.has(ev.id)) continue;
    if (done.people.has(ev.app_user_id)) {
      skip("already_emailed");
      continue;
    }
    const kind = kindOf(ev.period_type)!;
    let id: string | null = null;
    try {
      if (!dry) {
        id = await claim(ev, kind);
        if (!id) continue;
      }
      const r = await check(ev, new Date());
      if ("reason" in r) {
        skip(r.reason);
        if (id) await patchSend(id, { skip_reason: r.reason });
        continue;
      }
      if (id) {
        const messageId = await sendCancelEmail(r.user.email!, renderCancelEmail(kind, ev.product_id, r.user.display_name), id);
        await patchSend(id, { sent_at: new Date().toISOString(), message_id: messageId });
      }
      done.people.add(ev.app_user_id);
      counts.sent[kind]++;
    } catch (e) {
      // The claim stays, so a send that may have gone out is never repeated.
      // Never echo SMTP text: it can contain the address.
      const msg = e instanceof Error ? ((e as { code?: string }).code ?? e.name) : "unknown";
      counts.errors.push(`${ev.id}: ${msg}`);
      if (id) await patchSend(id, { error: msg }).catch(() => {});
    }
  }
  return NextResponse.json({ ok: !counts.errors.length, dry, ...counts }, { status: counts.errors.length ? 500 : 200 });
}

export const GET = withErrorReport("/api/cron/cancel-emails", handleGET);

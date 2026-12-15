/**
 * Send the cancel email versions to Dan's own inbox (recipient fixed in code).
 * Bearer CRON_SECRET only.
 */
import { NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/auth-ingest";
import { renderCancelEmail, type CancelKind } from "@/lib/cancel-emails/core";
import { sendCancelEmail } from "@/lib/cancel-emails/send";
import { TEST_RECIPIENT } from "@/lib/trial-emails/core";
import { mailerReady } from "@/lib/trial-emails/send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VERSIONS: [CancelKind, string][] = [["paid", "monthly"], ["paid", "yearly"], ["trial", "yearly"]];

export async function POST(req: Request) {
  if (!checkCronAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!mailerReady()) return NextResponse.json({ ok: false, error: "DREAMME_SMTP_PASS not set" }, { status: 500 });
  for (const [kind, product] of VERSIONS) {
    const m = renderCancelEmail(kind, product, "Dan");
    await sendCancelEmail(TEST_RECIPIENT, { ...m, subject: `[Test ${kind} ${product}] ${m.subject}` }, "test");
  }
  return NextResponse.json({ ok: true, to: TEST_RECIPIENT, sent: VERSIONS.length });
}

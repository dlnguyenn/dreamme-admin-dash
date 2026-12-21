/**
 * The vault job's door to the "Waiting on you" tab: `waiting-on-dan.js push`. The ingest token only, sent the
 * way the vault's other DAD writers send it (x-dreamme-secret, see .claude-setup/team/experiment.js). Narrower
 * than those writers' routes on purpose: no sign-in and no localhost bypass, because a sign-in could be a
 * campaign manager's and this route reads the whole private list's actions.
 *
 * POST { snapshot?, applied?: number[] } — marks the presses the page has taken in, stores the new list (keeping
 * only the newest) and answers { actions }: every press still pending, oldest first.
 */
import { NextResponse } from "next/server";
import { checkServerToken } from "@/lib/auth-ingest";
import { SyncSchema } from "@/lib/waiting-on-you";
import { sync, waitingDbConfigured } from "@/lib/waiting-on-you-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!checkServerToken(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!waitingDbConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  const parsed = SyncSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "bad push", details: parsed.error.flatten() }, { status: 400 });
  try {
    const actions = await sync(parsed.data.snapshot, parsed.data.applied);
    return NextResponse.json({ ok: true, actions }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

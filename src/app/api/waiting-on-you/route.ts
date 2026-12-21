/**
 * The "Waiting on you" tab (src/lib/waiting-on-you.ts). The owner only: 403 for anyone else signed in.
 *
 * GET  ?today=YYYY-MM-DD (the browser's day) — the last list the vault pushed, with the presses it has not taken
 *      in yet laid over it, and the counts worked out again. `old` is true when the list is missing or over 48 hours.
 * POST { action: "done" | "undo", item_id } | { action: "snooze", item_id, value: YYYY-MM-DD } | { action: "switch", value: "on" | "off" }
 */
import { NextResponse } from "next/server";
import { ownerAuthStatus } from "@/lib/auth-ingest";
import { ActionSchema, payloadFor, requestDay } from "@/lib/waiting-on-you";
import { addAction, latestList, pendingActions, waitingDbConfigured } from "@/lib/waiting-on-you-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

function guard(req: Request): NextResponse | null {
  const status = ownerAuthStatus(req);
  if (status !== 200) return NextResponse.json({ ok: false, error: status === 401 ? "unauthorized" : "forbidden" }, { status });
  if (!waitingDbConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  return null;
}

const fail = (e: unknown) => NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });

export async function GET(req: Request) {
  const bad = guard(req);
  if (bad) return bad;
  try {
    const now = Date.now();
    const today = requestDay(new URL(req.url).searchParams.get("today"), now);
    const [list, actions] = await Promise.all([latestList(), pendingActions()]);
    return NextResponse.json({ ok: true, ...payloadFor(list, actions, today, now) }, { headers: NO_STORE });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  const bad = guard(req);
  if (bad) return bad;
  const parsed = ActionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "bad action", details: parsed.error.flatten() }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, action: await addAction(parsed.data) }, { headers: NO_STORE });
  } catch (e) {
    return fail(e);
  }
}

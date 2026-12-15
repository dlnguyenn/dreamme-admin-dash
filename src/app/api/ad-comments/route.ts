import { NextResponse } from "next/server";
import { checkAdminAuth } from "@/lib/auth-ingest";
import { checkIsStale, sortForDan } from "@/lib/ad-comments";
import { adCommentsDbConfigured, countNeeding, lastCheck, moveState, needing, quiet, recentlyHandled } from "@/lib/ad-comments-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/** What the Ad comments tab shows. `?countOnly=1` is the sidebar badge. Filled by /api/cron/ad-comments. */
export async function GET(req: Request) {
  if (!checkAdminAuth(req)) return fail("unauthorized", 401);
  if (!adCommentsDbConfigured()) return fail("Supabase service role not configured", 500);
  try {
    if (new URL(req.url).searchParams.get("countOnly")) {
      const [needsYou, check] = await Promise.all([countNeeding(), lastCheck()]);
      return NextResponse.json({ ok: true, needsYou, stale: checkIsStale(check) });
    }
    const [open, handled, rest, check] = await Promise.all([needing(), recentlyHandled(), quiet(), lastCheck()]);
    return NextResponse.json({ ok: true, needsYou: sortForDan(open), handled, quiet: rest, check });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e), 500);
  }
}

/** Marks a comment done (or not) on the dashboard. Nothing is sent to Meta; that is act/route.ts. */
export async function PATCH(req: Request) {
  if (!checkAdminAuth(req)) return fail("unauthorized", 401);
  if (!adCommentsDbConfigured()) return fail("Supabase service role not configured", 500);
  try {
    const b = (await req.json().catch(() => ({}))) as { comment_id?: unknown; done?: unknown };
    if (typeof b.comment_id !== "string" || !b.comment_id || typeof b.done !== "boolean") return fail("comment_id and done required", 400);
    const row = await (b.done ? moveState(b.comment_id, "open", "done") : moveState(b.comment_id, "done", "open"));
    return row ? NextResponse.json({ ok: true, comment: row }) : fail("That comment changed a moment ago. Reload to see it.", 409);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e), 500);
  }
}

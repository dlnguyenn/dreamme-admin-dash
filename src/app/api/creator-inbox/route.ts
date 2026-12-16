import { NextResponse } from "next/server";
import { checkCreatorAuth } from "@/lib/auth-ingest";
import { creativePipelineDbConfigured } from "@/lib/creative-pipeline";
import { listInboxChecks, listInboxThreads, setInboxDone, setInboxSnooze } from "@/lib/creator-inbox-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function guard(req: Request): NextResponse | null {
  if (!checkCreatorAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  }
  return null;
}

const fail = (e: unknown) =>
  NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });

export async function GET(req: Request) {
  const bad = guard(req);
  if (bad) return bad;
  try {
    const [threads, checks] = await Promise.all([listInboxThreads(), listInboxChecks()]);
    return NextResponse.json({ ok: true, threads, checks });
  } catch (e) {
    return fail(e);
  }
}

export async function PATCH(req: Request) {
  const bad = guard(req);
  if (bad) return bad;
  try {
    const b = (await req.json()) as { source?: string; thread_id?: string; done_at?: string | null; snoozed_until?: string | null };
    if (b.source && b.thread_id && b.snoozed_until !== undefined) {
      const left = b.snoozed_until === null ? null : Date.parse(b.snoozed_until) - Date.now();
      if (left !== null && !(left > 0 && left <= 60 * 86_400_000)) {
        return NextResponse.json({ ok: false, error: "snoozed_until must be in the next 60 days" }, { status: 400 });
      }
      await setInboxSnooze(b.source, b.thread_id, b.snoozed_until);
      return NextResponse.json({ ok: true });
    }
    if (!b.source || !b.thread_id || b.done_at === undefined) {
      return NextResponse.json({ ok: false, error: "source, thread_id and done_at required" }, { status: 400 });
    }
    if (b.done_at !== null && Number.isNaN(Date.parse(b.done_at))) {
      return NextResponse.json({ ok: false, error: "bad done_at" }, { status: 400 });
    }
    await setInboxDone(b.source, b.thread_id, b.done_at);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}

import { NextResponse } from "next/server";
import { checkCreatorAuth } from "@/lib/auth-ingest";
import { creativePipelineDbConfigured } from "@/lib/creative-pipeline";
import { DecisionRefused, countToReview, decide, listSubmissions, table } from "@/lib/creator-review-db";
import { type Decision } from "@/lib/creator-review";
import { TEAM_SOURCES } from "@/lib/creator-team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Rows come from team_load.py. See src/lib/creator-review.ts for how a decision reaches the platform. `?countOnly=1` is the sidebar badge. */
export async function GET(req: Request) {
  if (!checkCreatorAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  }
  try {
    if (new URL(req.url).searchParams.get("countOnly")) {
      return NextResponse.json({ ok: true, toReview: await countToReview() });
    }
    return NextResponse.json({ ok: true, submissions: await listSubmissions() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/**
 * Dan's decision on one video, stored only. decision null takes it back while it is unsent.
 * With `tabled` (true or false) instead, tables the video for 24 hours or brings it back; the decision is untouched.
 */
export async function PATCH(req: Request) {
  if (!checkCreatorAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  }
  try {
    const b = (await req.json()) as { source?: string; submission_id?: string; decision?: string | null; note?: string | null; tabled?: unknown };
    if (!b.source || !(TEAM_SOURCES as readonly string[]).includes(b.source) || !b.submission_id) {
      return NextResponse.json({ ok: false, error: "source and submission_id required" }, { status: 400 });
    }
    // Checked before the decision: a body without `decision` would otherwise read as Undo.
    if ("tabled" in b) {
      if (typeof b.tabled !== "boolean") return NextResponse.json({ ok: false, error: "tabled must be true or false" }, { status: 400 });
      return NextResponse.json({ ok: true, submission: await table(b.source, b.submission_id, b.tabled) });
    }
    if (b.decision != null && b.decision !== "approve" && b.decision !== "revise" && b.decision !== "reject") {
      return NextResponse.json({ ok: false, error: "decision must be approve, revise, reject or null" }, { status: 400 });
    }
    const note = typeof b.note === "string" ? b.note : null;
    const row = await decide(b.source, b.submission_id, (b.decision ?? null) as Decision | null, note);
    return NextResponse.json({ ok: true, submission: row });
  } catch (e) {
    if (e instanceof DecisionRefused) return NextResponse.json({ ok: false, error: e.message }, { status: 409 });
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

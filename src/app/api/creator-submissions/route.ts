import { NextResponse } from "next/server";
import { checkCreatorAuth, requestAccount } from "@/lib/auth-ingest";
import { creativePipelineDbConfigured } from "@/lib/creative-pipeline";
import { DecisionRefused, countToReview, decide, listSubmissions, setEditNote, setNeedsEdit, table } from "@/lib/creator-review-db";
import { parseEditNote, type Decision } from "@/lib/creator-review";
import { raterFor } from "@/lib/creator-ratings";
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
 * With `needs_edit` (true or false) instead, sets or clears Dan's private mark; the campaign manager can see it, not change it.
 * `edit_note` (text or null) works the same way: what Dan wants changed in this one video.
 */
export async function PATCH(req: Request) {
  if (!checkCreatorAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  }
  try {
    const b = (await req.json()) as { source?: string; submission_id?: string; decision?: string | null; note?: string | null; tabled?: unknown; needs_edit?: unknown; edit_note?: unknown };
    if (!b.source || !(TEAM_SOURCES as readonly string[]).includes(b.source) || !b.submission_id) {
      return NextResponse.json({ ok: false, error: "source and submission_id required" }, { status: 400 });
    }
    // Checked before the decision: a body without `decision` would otherwise read as Undo.
    if ("tabled" in b) {
      if (typeof b.tabled !== "boolean") return NextResponse.json({ ok: false, error: "tabled must be true or false" }, { status: 400 });
      return NextResponse.json({ ok: true, submission: await table(b.source, b.submission_id, b.tabled) });
    }
    if ("needs_edit" in b) {
      if (typeof b.needs_edit !== "boolean") return NextResponse.json({ ok: false, error: "needs_edit must be true or false" }, { status: 400 });
      if (raterFor(requestAccount(req)?.role) !== "dan") return NextResponse.json({ ok: false, error: "Only Dan can change this mark." }, { status: 403 });
      return NextResponse.json({ ok: true, submission: await setNeedsEdit(b.source, b.submission_id, b.needs_edit) });
    }
    if ("edit_note" in b) {
      const p = parseEditNote(b.edit_note);
      if ("error" in p) return NextResponse.json({ ok: false, error: p.error }, { status: 400 });
      if (raterFor(requestAccount(req)?.role) !== "dan") return NextResponse.json({ ok: false, error: "Only Dan can change this note." }, { status: 403 });
      return NextResponse.json({ ok: true, submission: await setEditNote(b.source, b.submission_id, p.note) });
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

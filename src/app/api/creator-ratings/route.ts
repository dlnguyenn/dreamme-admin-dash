import { NextResponse } from "next/server";
import { checkCreatorAuth } from "@/lib/auth-ingest";
import { creativePipelineDbConfigured } from "@/lib/creative-pipeline";
import { listMarks, saveMark } from "@/lib/creator-ratings-db";
import { parseMarkPatch } from "@/lib/creator-ratings";
import { TEAM_SOURCES } from "@/lib/creator-team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Dan's rating and private note per creator. See src/lib/creator-ratings.ts. */
export async function GET(req: Request) {
  if (!checkCreatorAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  try {
    return NextResponse.json({ ok: true, marks: await listMarks() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/** { source, member_id, rating?, note? }: only the keys sent are changed. */
export async function PATCH(req: Request) {
  if (!checkCreatorAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  try {
    const b = (await req.json()) as Record<string, unknown>;
    if (typeof b.source !== "string" || !(TEAM_SOURCES as readonly string[]).includes(b.source) || typeof b.member_id !== "string" || !b.member_id) {
      return NextResponse.json({ ok: false, error: "source and member_id required" }, { status: 400 });
    }
    const p = parseMarkPatch(b);
    if ("error" in p) return NextResponse.json({ ok: false, error: p.error }, { status: 400 });
    return NextResponse.json({ ok: true, mark: await saveMark(b.source, b.member_id, p.patch) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

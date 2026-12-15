import { NextResponse } from "next/server";
import { checkAdminAuth } from "@/lib/auth-ingest";
import { creativePipelineDbConfigured } from "@/lib/creative-pipeline";
import { loadCreatorNeeds } from "@/lib/creator-needs-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every creator with one status (src/lib/creator-needs.ts). The creators_needs_me MCP tool reads the same list. */
export async function GET(req: Request) {
  if (!checkAdminAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  }
  try {
    return NextResponse.json({ ok: true, ...(await loadCreatorNeeds()) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

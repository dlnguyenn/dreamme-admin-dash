import { NextResponse } from "next/server";
import { checkAdminAuth } from "@/lib/auth-ingest";
import { creativePipelineDbConfigured } from "@/lib/creative-pipeline";
import { listDriveRaws } from "@/lib/creator-raws-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Creators' raw-clip folders in Drive, as last read by the hourly task. See src/lib/creator-raws.ts. */
export async function GET(req: Request) {
  if (!checkAdminAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  try {
    return NextResponse.json({ ok: true, ...(await listDriveRaws()) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { checkCreatorAuth } from "@/lib/auth-ingest";
import { creativePipelineDbConfigured } from "@/lib/creative-pipeline";
import { CheckRefused, checkState, requestCheck, type CheckState } from "@/lib/creator-check-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function answer(req: Request, run: () => Promise<CheckState>) {
  if (!checkCreatorAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  try {
    return NextResponse.json({ ok: true, ...(await run()) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: e instanceof CheckRefused ? 409 : 500 });
  }
}

/** The last "Check now" on To review, and when the PC helper was last heard from. See src/lib/creator-check.ts. */
export const GET = (req: Request) => answer(req, () => checkState());
/** Dan pressed Check now. Stores a request; the helper on his PC does the reading. */
export const POST = (req: Request) => answer(req, () => requestCheck());

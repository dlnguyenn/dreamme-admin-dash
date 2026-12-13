/**
 * GET /api/support/threads/[id]/redemptions — redemption status of the offer
 * codes handed to this thread, by code.
 *
 * Its own route because the lookup reads purchase events: inside the thread
 * GET it held back the messages until it finished or timed out (13-15 s on
 * 2026-12-12). The client calls this only for threads holding a code.
 */
import { NextResponse } from "next/server";
import { checkIngestAuth } from "@/lib/auth-ingest";
import { getOfferRedemptions, getThreadOfferCodes, supportDbConfigured } from "@/lib/support/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!checkIngestAuth(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!supportDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Supabase not configured" }, { status: 500 });
  }
  const { id } = await params;
  try {
    const codes = await getThreadOfferCodes(id);
    const all = codes.length ? await getOfferRedemptions() : {};
    return NextResponse.json({
      ok: true,
      redemptions: Object.fromEntries(
        codes.filter((c) => all[c.code]).map((c) => [c.code, all[c.code]]),
      ),
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}

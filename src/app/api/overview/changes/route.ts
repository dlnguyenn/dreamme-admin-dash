/**
 * GET /api/overview/changes — the Overview "What changed" card
 * (src/lib/overview-changes.ts): 8 weeks of daily trial starts and ad spend,
 * plus dated events. Cached in dad-cache under its own key, fresh for 30
 * minutes, then served stale while one request recomputes it in the
 * background. Not a warm-cron job: spend syncs daily, so re-reading every 10
 * minutes buys nothing. ?fresh=1 recomputes. Read-only.
 */
import { NextResponse } from "next/server";
import { checkIngestAuth } from "@/lib/auth-ingest";
import { internalConfigured } from "@/lib/revenue-plan/db";
import { cached, HOUR, MIN, wantsFresh, type CachePolicy } from "@/lib/dad-cache";
import { loadOverviewChanges } from "@/lib/overview-changes-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Versioned so a shape change never serves an old copy. */
const KEY = "overview-changes:v1";
const POLICY: CachePolicy = { freshMs: 30 * MIN, maxStaleMs: 12 * HOUR };

export async function GET(req: Request) {
  if (!checkIngestAuth(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!internalConfigured()) {
    return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  }
  try {
    const { value, meta } = await cached(KEY, POLICY, () => loadOverviewChanges(), { force: wantsFresh(req) });
    return NextResponse.json({ ok: true, ...(value as object), cache: meta });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

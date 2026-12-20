/**
 * GET /api/overview/ads: the Overview "Ad performance" card
 * (src/lib/overview-ads.ts): every iOS Meta ad's hook, hold and CTR beside
 * Singular's installs and trials, and whether a stat tracks with trials.
 * Cached like /api/overview/changes: both sources sync once a day.
 * ?fresh=1 recomputes. Read-only.
 */
import { NextResponse } from "next/server";
import { checkIngestAuth } from "@/lib/auth-ingest";
import { internalConfigured } from "@/lib/revenue-plan/db";
import { cached, HOUR, MIN, wantsFresh, type CachePolicy } from "@/lib/dad-cache";
import { loadOverviewAds } from "@/lib/overview-ads-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Versioned so a shape change never serves an old copy. */
const KEY = "overview-ads:v2";
const POLICY: CachePolicy = { freshMs: 30 * MIN, maxStaleMs: 12 * HOUR };

export async function GET(req: Request) {
  if (!checkIngestAuth(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!internalConfigured()) {
    return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  }
  try {
    const { value, meta } = await cached(KEY, POLICY, () => loadOverviewAds(), { force: wantsFresh(req) });
    return NextResponse.json({ ok: true, ...(value as object), cache: meta });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/**
 * Daily watch time and drop-off per Meta video ad, into ad_video_daily.
 * Separate from sync-ad-insights so a problem with the video fields never
 * costs us the day's spend and trials. ?days=N for a one-off backfill.
 */
import { NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/auth-ingest";
import { fetchAdVideoDaily } from "@/lib/vendors/meta-ads";
import { resolveMeta } from "@/lib/meta-resolve";
import { withErrorReport } from "@/lib/errors/server-report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE_ROLE =
  (process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY) ?? "";
const DAY = 24 * 60 * 60 * 1000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

async function handleGET(req: Request) {
  if (!checkCronAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const meta = await resolveMeta();
  if (!meta) return NextResponse.json({ ok: false, error: "No Meta token" }, { status: 500 });
  if (!SUPABASE_URL || !SERVICE_ROLE) {
    return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  }

  const asked = Number(new URL(req.url).searchParams.get("days") ?? "14");
  const days = Number.isFinite(asked) && asked > 0 ? Math.min(asked, 120) : 14;
  const now = Date.now();
  const window = { since: iso(now - (days - 1) * DAY), until: iso(now) };

  let rows: Awaited<ReturnType<typeof fetchAdVideoDaily>>;
  try {
    rows = await fetchAdVideoDaily({
      accountId: process.env.META_AD_ACCOUNT_ID ?? meta.account,
      ...window,
      accessToken: meta.token,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 502 });
  }
  if (!rows.length) return NextResponse.json({ ok: true, upserted: 0, window });

  const synced_at = new Date(now).toISOString();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/ad_video_daily?on_conflict=ad_id,date`, {
    method: "POST",
    headers: {
      apikey: SERVICE_ROLE,
      Authorization: `Bearer ${SERVICE_ROLE}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(rows.map((r) => ({ ...r, synced_at }))),
  });
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: `upsert failed: ${res.status} ${await res.text()}` }, { status: 500 });
  }
  return NextResponse.json({ ok: true, upserted: rows.length, window });
}

export const GET = withErrorReport("/api/cron/sync-ad-video", handleGET);

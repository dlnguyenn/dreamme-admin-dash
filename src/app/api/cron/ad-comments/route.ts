/**
 * Daily 12:00 UTC (Vercel may start it up to an hour late): read the comments on our Meta ads
 * (active, or ran in the last 14 days), sort them, and email Dan only when a new one needs him. Reads Meta, never writes.
 *
 * Returns counts only, never comment text: cron output can end up in public logs.
 * ?dry=1 reads and sorts but saves and sends nothing.
 */
import { NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/auth-ingest";
import { runAdCommentCheck } from "@/lib/ad-comments-run";
import { withErrorReport } from "@/lib/errors/server-report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handleGET(req: Request) {
  if (!checkCronAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const result = await runAdCommentCheck({ dry: new URL(req.url).searchParams.get("dry") === "1" });
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}

export const GET = withErrorReport("/api/cron/ad-comments", handleGET);

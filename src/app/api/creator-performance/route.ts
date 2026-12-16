import { NextResponse } from "next/server";
import { checkCreatorAuth } from "@/lib/auth-ingest";
import { internalConfigured } from "@/lib/revenue-plan/db";
import { loadCreatorPerformance, loadPerformanceInputs } from "@/lib/creator-performance-data";
import { loadCreatorTracker } from "@/lib/creator-tracker-data";
import { listSubmissions } from "@/lib/creator-review-db";
import { reviewQueue } from "@/lib/creator-review";
import type { CreatorPerformanceView, QueueItem } from "@/lib/creator-performance-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

/**
 * Creator names and what we pay them: admins and campaign managers only.
 *
 * One read of the posts and rosters feeds both the per-creator list and the
 * numbers at the top (the Overview Creators card's rules, so the two pages
 * agree). The numbers and the review queue can each fail without taking the
 * list down.
 */
export async function GET(req: Request) {
  if (!checkCreatorAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!internalConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  const now = Date.now();
  try {
    const inputs = await loadPerformanceInputs(now);
    const [performance, tracker, queue] = await Promise.all([
      loadCreatorPerformance(now, inputs),
      loadCreatorTracker(now, inputs).then(
        (t): CreatorPerformanceView["tracker"] => ({ windows: t.windows, payoutsError: t.payoutsError, error: null }),
        (e: unknown): CreatorPerformanceView["tracker"] => ({ windows: null, payoutsError: null, error: message(e) }),
      ),
      listSubmissions(now).then(
        (subs): CreatorPerformanceView["queue"] => ({
          // The same queue, in the same order, as Creators > To review.
          items: reviewQueue(subs, now).to_review.map(
            ({ source, submission_id, creator_name, campaign, version, submitted_at, poster_url }): QueueItem => ({
              source, submission_id, creator_name, campaign, version, submitted_at, poster_url,
            }),
          ),
          error: null,
        }),
        (e: unknown): CreatorPerformanceView["queue"] => ({ items: [], error: message(e) }),
      ),
    ]);
    const body: CreatorPerformanceView = { ...performance, tracker, queue };
    return NextResponse.json({ ok: true, ...body });
  } catch (e) {
    return NextResponse.json({ ok: false, error: message(e) }, { status: 500 });
  }
}

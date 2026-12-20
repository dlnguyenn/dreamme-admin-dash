import { NextResponse } from "next/server";
import { checkAdminAuth } from "@/lib/auth-ingest";
import { creativePipelineDbConfigured } from "@/lib/creative-pipeline";
import { buildView, parsePostInput, parseStatInput, type OrganicStat } from "@/lib/organic-pipeline";
import { accountReadiness } from "@/lib/organic-readiness";
import { listOrganicPosts, listOrganicStats, savePost, saveStats } from "@/lib/organic-pipeline-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The Organic Pipeline tab: posts going out, by account, and how the posted ones do. See src/lib/organic-pipeline.ts. */
export async function GET(req: Request) {
  if (!checkAdminAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  try {
    const [posts, stats] = await Promise.all([listOrganicPosts(), listOrganicStats(30)]);
    const now = Date.now();
    return NextResponse.json({ ...buildView(posts, stats, now), readiness: accountReadiness(posts, now) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/**
 * { posts?: [...], stats?: [...] }. Posts are upserted by post_id with only the
 * keys sent; stats by (post_id, day). Used by Claude sessions after they make
 * or read posts in the posting tool, and by a sync once one exists.
 */
export async function POST(req: Request) {
  if (!checkAdminAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  try {
    const b = (await req.json()) as { posts?: unknown[]; stats?: unknown[] };
    const posts = Array.isArray(b.posts) ? b.posts : [];
    const statsIn = Array.isArray(b.stats) ? b.stats : [];
    if (posts.length + statsIn.length === 0) return NextResponse.json({ ok: false, error: "send posts and/or stats" }, { status: 400 });
    if (posts.length > 200 || statsIn.length > 2000) return NextResponse.json({ ok: false, error: "too many rows in one call" }, { status: 400 });
    const rows: Record<string, unknown>[] = [];
    for (const p of posts) {
      const r = parsePostInput(p);
      if ("error" in r) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
      rows.push(r.row);
    }
    const stats: OrganicStat[] = [];
    for (const s of statsIn) {
      const r = parseStatInput(s);
      if ("error" in r) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
      stats.push(r.row);
    }
    for (const r of rows) await savePost(r);
    await saveStats(stats);
    return NextResponse.json({ ok: true, posts: rows.length, stats: stats.length });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

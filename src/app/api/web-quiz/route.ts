/** Web quiz tab: GET the visits of the last N days, newest first (admin). Read only. src/lib/web-quiz/visits.ts. */
import { NextResponse } from "next/server";
import { checkAdminAuth } from "@/lib/auth-ingest";
import { PAGE_SIZE } from "@/lib/pagedFetch";
import { MissingTableError, consumerConfigured, internalConfigured, sbGet } from "@/lib/revenue-plan/db";
import { STEPS, type Visit, type VisitRow } from "@/lib/web-quiz/visits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The newest 10,000 visits; the page says so when there are more. */
const MAX_PAGES = 10;

/** Ad names by id. An ad Meta has not reported on yet keeps its id, so this never breaks the page. */
async function adNames(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length || !internalConfigured()) return new Map();
  try {
    const rows = await sbGet<{ ad_id: string; ad_name: string | null }[]>(
      "internal",
      `ad_insights_daily?select=ad_id,ad_name&ad_id=in.(${ids.join(",")})&order=date.desc&limit=1000`,
    );
    const out = new Map<string, string>();
    for (const r of rows) if (r.ad_name && !out.has(r.ad_id)) out.set(r.ad_id, r.ad_name);
    return out;
  } catch {
    return new Map();
  }
}

export async function GET(req: Request) {
  if (!checkAdminAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!consumerConfigured()) return NextResponse.json({ ok: false, error: "The app database is not connected here (CONSUMER_* is missing)." }, { status: 500 });
  const asked = Number(new URL(req.url).searchParams.get("days"));
  const days = Number.isInteger(asked) && asked >= 1 && asked <= 90 ? asked : 30;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  try {
    const rows: VisitRow[] = [];
    let more = true;
    for (let i = 0; more && i < MAX_PAGES; i++) {
      const page = await sbGet<VisitRow[]>(
        "consumer",
        `web_quiz_visits?select=no,started_at,seen_at,ad_id,device,app,plan,path&started_at=gte.${since}&order=no.desc&limit=${PAGE_SIZE}&offset=${i * PAGE_SIZE}`,
      );
      rows.push(...page);
      more = page.length === PAGE_SIZE;
    }
    const ids = [...new Set(rows.map((r) => r.ad_id).filter((x): x is string => !!x && /^\d+$/.test(x)))].slice(0, 100);
    const names = await adNames(ids);
    const visits: Visit[] = rows.map((r) => ({ ...r, ad_name: r.ad_id ? (names.get(r.ad_id) ?? null) : null }));
    return NextResponse.json({ ok: true, now: new Date().toISOString(), days, steps: STEPS, visits, more });
  } catch (e) {
    if (e instanceof MissingTableError) return NextResponse.json({ ok: true, now: new Date().toISOString(), days, steps: STEPS, visits: [], notStarted: true });
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

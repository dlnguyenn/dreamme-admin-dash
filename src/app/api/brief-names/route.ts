import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { BRIEF_SOURCES, cleanQuery, suggestNames } from "@/lib/brief-names";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE_ROLE = (process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY) ?? "";

/**
 * GET /api/brief-names?source=trybe|sideshift|kora|all&q=<4+ letters>, header x-brief-key: BRIEF_NAMES_KEY.
 * Called only by the creator brief's own server (api/names.js), after it checked the creator's brief password cookie.
 * Returns up to 5 team names. Names only, nothing else about a creator. See src/lib/brief-names.ts.
 */
export async function GET(req: Request) {
  const want = process.env.BRIEF_NAMES_KEY ?? "";
  const got = req.headers.get("x-brief-key") ?? "";
  if (!want || got.length !== want.length || !timingSafeEqual(Buffer.from(got), Buffer.from(want))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const source = url.searchParams.get("source") ?? "";
  const q = cleanQuery(url.searchParams.get("q"));
  if (!q || !(source === "all" || (BRIEF_SOURCES as readonly string[]).includes(source))) return NextResponse.json({ ok: true, names: [] });
  try {
    const where = source === "all" ? "" : `&source=eq.${source}`;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/creator_team?select=name${where}&limit=2000`, {
      headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}` },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Supabase ${res.status}`);
    const rows = (await res.json()) as { name: string }[];
    return NextResponse.json({ ok: true, names: suggestNames(rows.map((r) => r.name), q) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

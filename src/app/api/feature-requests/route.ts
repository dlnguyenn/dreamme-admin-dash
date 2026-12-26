import { NextResponse } from "next/server";
import { checkAdminAuth } from "@/lib/auth-ingest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE_ROLE = (process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY) ?? "";

/** Every ticket, newest first, for the Feature Requests tab (admins only, like the tab). */
export async function GET(req: Request) {
  if (!checkAdminAuth(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!SUPABASE_URL || !SERVICE_ROLE) {
    return NextResponse.json(
      { ok: false, error: "Supabase service role not configured" },
      { status: 500 },
    );
  }
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/feature_requests?select=*&order=created_at.desc`,
      {
        headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}` },
        cache: "no-store",
      },
    );
    if (!res.ok) {
      throw new Error(`feature_requests read failed: ${res.status} ${await res.text()}`);
    }
    return NextResponse.json({ ok: true, requests: await res.json() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}

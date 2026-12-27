/**
 * Meta connection status + disconnect for the dashboard Integrations panel.
 * Owner only (Google sign-in). Never returns the
 * stored access token — only non-sensitive connection metadata.
 */
import { NextResponse, type NextRequest } from "next/server";
import { ownerAuthStatus } from "@/lib/auth-ingest";
import { getConnectionPublic, disconnectAll } from "@/lib/meta-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function refused(req: NextRequest): NextResponse | null {
  const auth = ownerAuthStatus(req);
  return auth === 200 ? null : NextResponse.json({ error: "Only the dashboard's owner can manage this" }, { status: auth });
}

export async function GET(req: NextRequest) {
  const no = refused(req);
  if (no) return no;
  return NextResponse.json(await getConnectionPublic());
}

export async function DELETE(req: NextRequest) {
  const no = refused(req);
  if (no) return no;
  await disconnectAll();
  return NextResponse.json({ ok: true });
}

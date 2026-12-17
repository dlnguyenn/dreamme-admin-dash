import { NextResponse } from "next/server";
import { checkCreatorAuth, requestAccount } from "@/lib/auth-ingest";
import { creativePipelineDbConfigured } from "@/lib/creative-pipeline";
import { listAiGrades, listMarks, saveMark } from "@/lib/creator-ratings-db";
import { parseMarkPatch, raterFor } from "@/lib/creator-ratings";
import { TEAM_SOURCES } from "@/lib/creator-team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dan's marks must load even if one of the newer tables can't be read.
const soft = <T,>(what: string, p: Promise<T[]>): Promise<T[]> => p.catch((e) => { console.error(`${what} load failed`, e); return []; });

/** Dan's and the campaign manager's rating and note per creator, the AI's grades, and which of them this account may change. */
export async function GET(req: Request) {
  if (!checkCreatorAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  try {
    const [marks, managerMarks, grades] = await Promise.all([listMarks("dan"), soft("manager ratings", listMarks("manager")), soft("AI grades", listAiGrades())]);
    return NextResponse.json({
      ok: true, marks, managerMarks, grades,
      me: raterFor(requestAccount(req)?.role),
      managerName: process.env.DAD_MANAGER_NAME?.trim() || "Campaign manager",
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/** { source, member_id, rating?, note? }: only the keys sent are changed, and only on the signed-in person's own mark. */
export async function PATCH(req: Request) {
  if (!checkCreatorAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!creativePipelineDbConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  try {
    const b = (await req.json()) as Record<string, unknown>;
    if (typeof b.source !== "string" || !(TEAM_SOURCES as readonly string[]).includes(b.source) || typeof b.member_id !== "string" || !b.member_id) {
      return NextResponse.json({ ok: false, error: "source and member_id required" }, { status: 400 });
    }
    const p = parseMarkPatch(b);
    if ("error" in p) return NextResponse.json({ ok: false, error: p.error }, { status: 400 });
    return NextResponse.json({ ok: true, mark: await saveMark(raterFor(requestAccount(req)?.role), b.source, b.member_id, p.patch) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

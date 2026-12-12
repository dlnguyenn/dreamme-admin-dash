/**
 * POST /api/support/threads/[id]/agent-draft — store the agent's reply draft
 * in Draft B's place (variant 2 of the newest generation).
 *
 * Body: { body: string, model?: string }
 * Called by the departments runner after it writes a reply. Sends nothing:
 * the draft only goes out when Dan presses "Send this reply".
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { checkIngestAuth } from "@/lib/auth-ingest";
import {
  getThread,
  getThreadDrafts,
  spPatch,
  spPost,
  supportDbConfigured,
} from "@/lib/support/db";
import { AGENT_MODEL, planAgentDraft } from "@/lib/support/agent-draft";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  body: z.string().trim().min(1).max(20_000),
  model: z.string().regex(/^[a-z0-9 .-]{1,40}$/i).optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!checkIngestAuth(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!supportDbConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Supabase not configured" },
      { status: 500 },
    );
  }
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "bad request" }, { status: 400 });
  }
  try {
    const thread = await getThread(id);
    if (!thread) {
      return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
    }
    const plan = planAgentDraft(await getThreadDrafts(id));
    if (plan.kind === "refuse") {
      return NextResponse.json({ ok: false, error: plan.reason }, { status: 409 });
    }
    const model = parsed.data.model
      ? `${AGENT_MODEL}:${parsed.data.model}`
      : AGENT_MODEL;
    if (plan.kind === "patch") {
      await spPatch(`support_drafts?id=eq.${encodeURIComponent(plan.id)}`, {
        body: parsed.data.body,
        model,
        status: "proposed",
        updated_at: new Date().toISOString(),
      });
    } else {
      await spPost("support_drafts", [
        {
          thread_id: id,
          generation: plan.generation,
          variant: 2,
          body: parsed.data.body,
          model,
        },
      ]);
    }
    return NextResponse.json({ ok: true, replaced: plan.kind === "patch" });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}

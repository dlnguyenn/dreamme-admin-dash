import { NextResponse } from "next/server";
import { actOnComment, MAX_REPLY, type Act } from "@/lib/ad-comments-act";
import { adCommentsDbConfigured } from "@/lib/ad-comments-db";
import { requestAccount } from "@/lib/auth-ingest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

/**
 * Hide, unhide or answer a comment on Meta: public, as DreamMe. So only for an admin signed
 * in with Google: no cron or ingest token, no Claude session, no local dev server.
 */
export async function POST(req: Request) {
  const who = requestAccount(req);
  if (who?.kind !== "google" || who.role !== "admin") return fail("Only a signed-in admin can hide or reply.", 403);
  if (!adCommentsDbConfigured()) return fail("Supabase service role not configured", 500);
  const b = (await req.json().catch(() => ({}))) as { comment_id?: unknown; action?: unknown; text?: unknown };
  // Meta ids are digits and underscores; anything else must not reach a URL.
  if (typeof b.comment_id !== "string" || !/^[0-9_]{1,80}$/.test(b.comment_id)) return fail("comment_id required", 400);
  let act: Act;
  if (b.action === "hide" || b.action === "unhide") act = { action: b.action };
  else if (b.action === "reply") {
    const text = typeof b.text === "string" ? b.text.trim() : "";
    if (!text || text.length > MAX_REPLY) return fail(`Write a reply of up to ${MAX_REPLY} characters.`, 400);
    act = { action: "reply", text };
  } else return fail("action required", 400);
  try {
    const r = await actOnComment(b.comment_id, act);
    return r.ok ? NextResponse.json(r) : fail(r.error, r.status);
  } catch {
    return fail("Couldn't save that. Reload to see where it stands.", 500);
  }
}

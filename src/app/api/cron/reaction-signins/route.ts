/**
 * Emails Dan when someone new signs in to the reaction tool with Google. The
 * tool is its own project; its address stays out of this public repo.
 * pg_cron calls this every 5 minutes, and only when rt_creators holds someone
 * he hasn't been told about (rt_signin_notice_tick, in the tool's migrations).
 *
 *   GET ?admin=<url>   the tool's admin page, for the link in the email
 *   GET ?dry=1         returns the email; nothing is sent or marked
 */
import { NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/auth-ingest";
import { withErrorReport } from "@/lib/errors/server-report";
import { internalConfigured, sbGet, sbPatch } from "@/lib/revenue-plan/db";
import { mailerConfigured, sendOperationalAlert } from "@/lib/support/mailer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Person = { id: string; name: string; email: string; created_at: string };

function buildEmail(people: Person[], adminUrl: string | null): { subject: string; bodyText: string } {
  const at = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  return {
    subject: people.length === 1 ? `${clean(people[0].name)} signed in to the reaction tool` : `${people.length} new people signed in to the reaction tool`,
    bodyText: [
      ...people.map((p) => `${clean(p.name)}, ${clean(p.email)}, ${at(p.created_at)} ET`),
      "",
      `Don't know someone? Switch them off ${adminUrl ? `here: ${adminUrl}` : "on the tool's admin page."}`,
    ].join("\n"),
  };
}

async function handleGET(req: Request) {
  if (!checkCronAuth(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!internalConfigured()) return NextResponse.json({ ok: false, error: "Supabase service role not configured" }, { status: 500 });
  const people = await sbGet<Person[]>("internal", "rt_creators?select=id,name,email,created_at&notified_at=is.null&order=created_at&limit=50");
  if (!people.length) return NextResponse.json({ ok: true, sent: false, people: 0 });
  const q = new URL(req.url).searchParams;
  const mail = buildEmail(people, q.get("admin"));
  if (q.get("dry") === "1") return NextResponse.json({ ok: true, sent: false, reason: "dry run", ...mail });
  if (!mailerConfigured()) return NextResponse.json({ ok: false, error: "mailer not configured (DREAMME_SMTP_PASS)" }, { status: 500 });
  // Marked before the send, so nothing can make the same email repeat every
  // five minutes. A failed send takes the mark off again and is retried.
  const mark = (at: string | null) => sbPatch(`rt_creators?id=in.(${people.map((p) => p.id).join(",")})`, { notified_at: at });
  await mark(new Date().toISOString());
  try {
    await sendOperationalAlert(mail);
  } catch (e) {
    await mark(null);
    throw e;
  }
  return NextResponse.json({ ok: true, sent: true, people: people.length });
}

export const GET = withErrorReport("/api/cron/reaction-signins", handleGET);

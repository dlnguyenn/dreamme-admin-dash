/**
 * Public: the one-click unsubscribe named in a cancel email's headers. GET
 * shows a confirm button (link scanners only GET); POST adds the address to
 * email_suppressions, the list every user email honours. Signed token only.
 */
import { readToken } from "@/lib/trial-emails/core";
import { suppress } from "@/lib/trial-emails/db";
import { badLinkPage, unsubscribeConfirmPage, unsubscribedPage } from "@/lib/trial-emails/pages";
import { cancelUser, getSend, patchSend } from "@/lib/cancel-emails/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sendIdFrom(t: string | null): string | null {
  const tok = readToken(t);
  if (!tok || tok.purpose !== "unsub" || !tok.originalTransactionId.startsWith("cancel:")) return null;
  return tok.originalTransactionId.slice("cancel:".length);
}

export async function GET(req: Request) {
  const t = new URL(req.url).searchParams.get("t");
  return sendIdFrom(t) ? unsubscribeConfirmPage(t!, "/api/cancel-emails/unsubscribe") : badLinkPage();
}

export async function POST(req: Request) {
  const id = sendIdFrom(new URL(req.url).searchParams.get("t"));
  if (!id) return badLinkPage();
  if (id === "test") return unsubscribedPage();
  const row = await getSend(id);
  const email = row ? (await cancelUser(row.app_user_id))?.email : null;
  // Never say "unsubscribed" when nothing was recorded.
  if (!row || !email) return badLinkPage();
  await suppress(email, row.app_user_id, "unsubscribe", "cancel-email");
  if (!row.unsubscribed_at) await patchSend(row.id, { unsubscribed_at: new Date().toISOString() });
  return unsubscribedPage();
}

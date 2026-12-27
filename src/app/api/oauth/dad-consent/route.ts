/**
 * "Claude wants to connect to the DAD" (or to the image MCP). Reached from /api/oauth/authorize. Only a person
 * signed in with Google and allowed to connect can approve: admins and campaign managers for the DAD, the owner
 * for the image MCP. A Claude session can't, or Claude could connect itself.
 *
 *   GET  -> the question (or a link to sign in)
 *   POST -> Connect or Cancel, then back to Claude
 *
 * The form carries the request's id and must come from this site, so another page can't approve for you;
 * the page can't be framed.
 */
import { NextResponse } from "next/server";
import { DAD_MCP_PATH, isTrustedReturn, levelFor, mayConnectImages, DAD_MCP_SCOPE } from "@/lib/dad-mcp-access";
import { CONSENT_COOKIE, CONSENT_PATH, pendingConsent, type PendingConsent } from "@/lib/dad-consent";
import { consentPage, messagePage } from "@/lib/dad-consent-page";
import { clearCookie, getRequestAccount, isHttps } from "@/lib/dad-session";
import { createAuthorizationCode, originFromRequest } from "@/lib/mcp-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIGN_IN = `/api/auth/google/start?next=${encodeURIComponent(CONSENT_PATH)}`;

function page(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "same-origin",
      // No form-action: browsers apply it to every redirect after the form too, which would stop the return to Claude.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}
const expired = () =>
  page(messagePage({ title: "This request has expired", text: "Go back to Claude and press Connect again." }), 400);

function backToClaude(p: PendingConsent, params: Record<string, string>, secure: boolean): Response {
  const to = new URL(p.redirect_uri);
  for (const [k, v] of Object.entries(params)) to.searchParams.set(k, v);
  if (p.state) to.searchParams.set("state", p.state);
  const res = NextResponse.redirect(to.toString(), 303);
  res.headers.append("Set-Cookie", clearCookie(CONSENT_COOKIE, secure));
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function GET(req: Request) {
  const p = pendingConsent(req);
  if (!p) return expired();
  const who = getRequestAccount(req);
  if (!who) return NextResponse.redirect(new URL(SIGN_IN, req.url), 303);
  if (who.kind !== "google") {
    return page(messagePage({ title: "Sign in as yourself", text: "This browser is signed in as Claude. Connecting needs your own Google account.", link: { href: SIGN_IN, label: "Sign in with Google" } }), 403);
  }
  const level = levelFor(who.name);
  const image = p.server === "image";
  if (!level || (image && !mayConnectImages(who.name))) {
    return page(messagePage({ title: "This account can't connect Claude", text: image ? `Only the dashboard's owner can connect Image Studio, and ${who.name} isn't the owner.` : `${who.name} doesn't have access to this.`, link: { href: SIGN_IN, label: "Use another Google account" } }), 403);
  }
  const back = new URL(p.redirect_uri);
  const shown = { action: CONSENT_PATH, id: p.jti, app: p.client_name, returnsTo: back.host, email: who.name, switchHref: SIGN_IN };
  return page(consentPage(image ? { ...shown, server: "image" } : { ...shown, server: "dad", level }));
}

export async function POST(req: Request) {
  const origin = originFromRequest(req);
  if (req.headers.get("origin") !== origin) return page(messagePage({ title: "Couldn't connect", text: "Go back to Claude and press Connect again." }), 403);
  const p = pendingConsent(req);
  const form = await req.formData().catch(() => null);
  if (!p || !form || form.get("id") !== p.jti || !isTrustedReturn(p.redirect_uri)) return expired();
  const secure = isHttps(req);
  if (form.get("answer") !== "connect") return backToClaude(p, { error: "access_denied" }, secure);
  const who = getRequestAccount(req);
  // The page named an account; if the sign-in changed since, ask again rather than approve as someone else.
  const image = p.server === "image";
  if (who?.kind !== "google" || !(image ? mayConnectImages(who.name) : levelFor(who.name)) || form.get("email") !== who.name) return NextResponse.redirect(`${origin}${CONSENT_PATH}`, 303);
  try {
    const code = await createAuthorizationCode({
      clientId: p.client_id,
      redirectUri: p.redirect_uri,
      codeChallenge: p.code_challenge,
      codeChallengeMethod: "S256",
      // No resource means the token route issues an image-MCP token, which the DAD MCP doesn't accept.
      ...(image ? { scope: "mcp" } : { scope: DAD_MCP_SCOPE, resource: `${origin}${DAD_MCP_PATH}` }),
      accountEmail: who.name,
    });
    return backToClaude(p, { code }, secure);
  } catch {
    return page(messagePage({ title: "Couldn't connect", text: "The dashboard's database didn't answer. Go back to Claude and try again." }), 502);
  }
}

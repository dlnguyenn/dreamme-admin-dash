/**
 * The pending "Claude wants to connect" request, carried in a short signed cookie while the person
 * signs in with Google. (The request is too long for the sign-in's `next` path.)
 */
import { NextResponse } from "next/server";
import { isHttps, nowSeconds, randomId, readCookie, serializeCookie, sessionSecret, signToken, verifyToken } from "@/lib/dad-session";

export const CONSENT_COOKIE = "dad_mcp_request";
export const CONSENT_PATH = "/api/oauth/dad-consent";
const SECONDS = 15 * 60;

export type ConsentServer = "dad" | "image";

export interface ConsentRequest {
  /** What is being connected: the DAD MCP or the image MCP. */
  server: ConsentServer;
  client_id: string;
  client_name: string;
  redirect_uri: string;
  code_challenge: string;
  state: string;
}
export type PendingConsent = ConsentRequest & { v: 1; typ: "dad-consent"; jti: string; exp: number };

export function startDadConsent(req: Request, r: ConsentRequest): Response {
  const secret = sessionSecret();
  const origin = new URL(req.url).origin;
  if (!secret) return new Response("Sign-in is not configured", { status: 500 });
  const pending: PendingConsent = { v: 1, typ: "dad-consent", jti: randomId(), exp: nowSeconds() + SECONDS, ...r, client_name: r.client_name.slice(0, 80) };
  const res = NextResponse.redirect(`${origin}${CONSENT_PATH}`, 303);
  res.headers.append("Set-Cookie", serializeCookie(CONSENT_COOKIE, signToken(pending, secret), { maxAge: SECONDS, secure: isHttps(req) }));
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export function pendingConsent(req: Request): PendingConsent | null {
  return verifyToken<PendingConsent>(readCookie(req, CONSENT_COOKIE), sessionSecret(), "dad-consent");
}

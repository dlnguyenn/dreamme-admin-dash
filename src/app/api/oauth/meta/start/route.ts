/**
 * Begin the "Login with Facebook" flow: check that the owner is signed in
 * (Google), set a signed CSRF state cookie, and redirect to the
 * Facebook Login dialog. The dialog returns to /api/oauth/meta/callback.
 */
import { NextResponse, type NextRequest } from "next/server";
import { ownerAuthStatus } from "@/lib/auth-ingest";
import {
  metaOAuthConfigured,
  buildAuthUrl,
  createState,
  defaultScopes,
} from "@/lib/meta-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function origin(req: NextRequest): string {
  const url = new URL(req.url);
  return `${url.protocol}//${url.host}`;
}

/** The browser is on its way to Facebook, so a refusal goes back to the tab's own banner, not a bare JSON page. */
function refuse(req: NextRequest, reason: string): NextResponse {
  return NextResponse.redirect(`${origin(req)}/?${new URLSearchParams({ tab: "integrations", meta: "error", reason })}`, { status: 302 });
}

export function GET(req: NextRequest) {
  if (ownerAuthStatus(req) !== 200) return refuse(req, "Sign in as the dashboard's owner, then connect again.");
  if (!metaOAuthConfigured()) {
    return refuse(req, "Meta OAuth not configured (set META_OAUTH_APP_ID, META_OAUTH_CLIENT_SECRET).");
  }

  const o = origin(req);
  const redirectUri = `${o}/api/oauth/meta/callback`;
  const state = createState();
  const authUrl = buildAuthUrl({ redirectUri, state, scopes: defaultScopes() });

  const res = NextResponse.redirect(authUrl, { status: 302 });
  res.cookies.set("meta_oauth_state", state, {
    httpOnly: true,
    secure: o.startsWith("https"),
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return res;
}

/**
 * Authorization endpoint. claude.ai redirects the user's browser here with
 * client_id, redirect_uri, code_challenge (PKCE S256), state, and (usually)
 * response_type=code.
 *
 * Checks the request, then hands over to /api/oauth/dad-consent, where the person approves with their
 * Google sign-in: admins and campaign managers for the DAD MCP, the owner only for the image MCP.
 * There is no password.
 */
import { getClient, oauthConfigured, originFromRequest } from "@/lib/mcp-oauth";
import { isTrustedReturn, wantsDadMcp } from "@/lib/dad-mcp-access";
import { startDadConsent } from "@/lib/dad-consent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface AuthParams {
  client_id: string;
  redirect_uri: string;
  response_type: string;
  code_challenge: string;
  code_challenge_method: string;
  state: string;
  scope: string;
}

function paramsFromQuery(url: URL): Partial<AuthParams> {
  return {
    client_id: url.searchParams.get("client_id") ?? "",
    redirect_uri: url.searchParams.get("redirect_uri") ?? "",
    response_type: url.searchParams.get("response_type") ?? "",
    code_challenge: url.searchParams.get("code_challenge") ?? "",
    code_challenge_method: url.searchParams.get("code_challenge_method") ?? "",
    state: url.searchParams.get("state") ?? "",
    scope: url.searchParams.get("scope") ?? "",
  };
}

function htmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function htmlError(message: string, status = 400): Response {
  const body = `<!doctype html><html><body style="font-family:system-ui;padding:40px;max-width:480px;margin:auto;color:#1c1c1c"><h1 style="font-size:20px">Authorization error</h1><p>${htmlEscape(message)}</p></body></html>`;
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

async function validateAndLoad(
  params: Partial<AuthParams>,
): Promise<
  | { ok: true; full: AuthParams; clientName: string }
  | { ok: false; status: number; message: string }
> {
  if (!oauthConfigured()) {
    return { ok: false, status: 500, message: "OAuth not configured" };
  }
  const required: (keyof AuthParams)[] = [
    "client_id",
    "redirect_uri",
    "response_type",
    "code_challenge",
    "code_challenge_method",
  ];
  for (const k of required) {
    if (!params[k]) {
      return { ok: false, status: 400, message: `missing ${k}` };
    }
  }
  if (params.response_type !== "code") {
    return {
      ok: false,
      status: 400,
      message: `unsupported response_type: ${params.response_type}`,
    };
  }
  if (params.code_challenge_method !== "S256") {
    return {
      ok: false,
      status: 400,
      message: "only code_challenge_method=S256 is supported",
    };
  }
  const client = await getClient(params.client_id!);
  if (!client) {
    return { ok: false, status: 400, message: "unknown client_id" };
  }
  if (!client.redirect_uris.includes(params.redirect_uri!)) {
    return {
      ok: false,
      status: 400,
      message: "redirect_uri does not match registered client",
    };
  }
  return {
    ok: true,
    full: {
      client_id: params.client_id!,
      redirect_uri: params.redirect_uri!,
      response_type: params.response_type!,
      code_challenge: params.code_challenge!,
      code_challenge_method: params.code_challenge_method!,
      state: params.state ?? "",
      scope: params.scope ?? "",
    },
    clientName: client.client_name ?? "An MCP client",
  };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const raw = paramsFromQuery(url);
  const validated = await validateAndLoad(raw);
  if (!validated.ok) return htmlError(validated.message, validated.status);
  // Approving is one click for someone signed in, so the answer may only go back to Claude.
  if (!isTrustedReturn(validated.full.redirect_uri)) {
    return htmlError("Only Claude can connect to the dashboard.", 403);
  }
  const resource = url.searchParams.get("resource");
  return startDadConsent(req, {
    server: wantsDadMcp({ resource, scope: validated.full.scope }, originFromRequest(req)) ? "dad" : "image",
    client_id: validated.full.client_id,
    client_name: validated.clientName,
    redirect_uri: validated.full.redirect_uri,
    code_challenge: validated.full.code_challenge,
    state: validated.full.state,
  });
}

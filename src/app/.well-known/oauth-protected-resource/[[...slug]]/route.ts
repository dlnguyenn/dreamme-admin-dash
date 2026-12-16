/**
 * OAuth 2.0 Protected Resource Metadata (RFC 9728), as required by the MCP
 * spec for HTTP-transport servers. claude.ai's custom-connector flow
 * fetches this to discover the authorization server.
 *
 * Optional catch-all so we serve both:
 *   /.well-known/oauth-protected-resource
 *   /.well-known/oauth-protected-resource/api/mcp/image
 * — different MCP clients pick different shapes; both point at the image
 * MCP. /.well-known/oauth-protected-resource/api/dad-mcp/mcp describes the
 * DAD MCP.
 */
import { NextResponse } from "next/server";
import { originFromRequest } from "@/lib/mcp-oauth";
import { DAD_MCP_PATH, DAD_MCP_SCOPE } from "@/lib/dad-mcp-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function buildMetadata(origin: string, resourcePath: string, scope: string) {
  return {
    resource: `${origin}${resourcePath}`,
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: [scope],
    resource_documentation: `${origin}/`,
  };
}

export async function GET(req: Request) {
  const origin = originFromRequest(req);
  const body = new URL(req.url).pathname.endsWith(DAD_MCP_PATH)
    ? buildMetadata(origin, DAD_MCP_PATH, DAD_MCP_SCOPE)
    : buildMetadata(origin, "/api/mcp/image", "mcp");
  return NextResponse.json(body, {
    headers: {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

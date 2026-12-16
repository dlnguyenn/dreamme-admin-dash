/**
 * DAD MCP (remote, Streamable HTTP) at /api/dad-mcp/mcp: lets Claude answer
 * questions from the dashboard's data. Read-only; the tools are in
 * src/lib/dad-mcp/tools.ts.
 *
 * Two ways in, both `Authorization: Bearer`:
 *   1. A connection a person approved with their Google sign-in (claude.ai, Claude Code; the MCP
 *      connectors tab). The owner's read the whole vault, a campaign
 *      manager's only their part; see src/lib/dad-mcp-access.ts.
 *   2. A Claude key, one per computer (table dad_claude_keys). Never reads private vault pages,
 *      because a key says which computer is asking, not who.
 * Revoking either stops it within 30 s. Separate from /api/ads-mcp, which can change ads.
 */
import { createMcpHandler } from "mcp-handler";
import { findLiveClaudeKey } from "@/lib/dad-claude-keys";
import { hashClaudeKey, looksLikeClaudeKey } from "@/lib/dad-session";
import { DAD_MCP_PATH, DAD_MCP_SCOPE, accessForToken } from "@/lib/dad-mcp-access";
import { dadTools, instructionsFor, type DadCaller } from "@/lib/dad-mcp/tools";
import { originFromRequest } from "@/lib/mcp-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** One handler per level of access, so a tool can't be handed the wrong one mid-request. */
const handlerFor = (caller: DadCaller) => createMcpHandler(
  (server) => {
    for (const t of dadTools(caller)) {
      server.tool(t.name, t.description, t.shape, { readOnlyHint: true, openWorldHint: false }, async (input: Record<string, unknown>) => {
        try {
          return { content: [{ type: "text" as const, text: JSON.stringify(await t.run(input)) }] };
        } catch (e) {
          return { content: [{ type: "text" as const, text: JSON.stringify({ error: e instanceof Error ? e.message : String(e) }) }], isError: true };
        }
      });
    }
  },
  { serverInfo: { name: "dreamme-dad", version: "1.0.0" }, instructions: instructionsFor(caller) },
  { basePath: "/api/dad-mcp", maxDuration: 120, disableSse: true, verboseLogs: false },
);

const handlers = { owner: handlerFor("owner"), admin: handlerFor("admin"), manager: handlerFor("manager"), key: handlerFor("key") };

/** A good token is remembered for 30 s, as the sign-in check in src/middleware.ts does. */
const LIVE_MS = 30_000;
const live = new Map<string, { at: number; caller: DadCaller }>();

/** null = not let in. */
async function accessFor(req: Request): Promise<{ caller: DadCaller } | null> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!token) return null;
  const hash = hashClaudeKey(token);
  const hit = live.get(hash);
  if (hit && Date.now() - hit.at < LIVE_MS) return hit;
  live.delete(hash);
  let caller: DadCaller;
  if (looksLikeClaudeKey(token)) {
    if (!(await findLiveClaudeKey(token))) return null;
    caller = "key";
  } else {
    const a = await accessForToken(token);
    if (!a) return null;
    caller = a.level;
  }
  if (live.size > 500) live.clear();
  const entry = { at: Date.now(), caller };
  live.set(hash, entry);
  return entry;
}

async function guarded(req: Request): Promise<Response> {
  let access: { caller: DadCaller } | null;
  try {
    access = await accessFor(req);
  } catch {
    // The database didn't answer. Not a 401: that would make Claude throw away a good sign-in.
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Couldn't check the sign-in, try again" } }, { status: 503 });
  }
  if (access) return handlers[access.caller](req);
  const metadata = `${originFromRequest(req)}/.well-known/oauth-protected-resource${DAD_MCP_PATH}`;
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } },
    { status: 401, headers: { "WWW-Authenticate": `Bearer resource_metadata="${metadata}", scope="${DAD_MCP_SCOPE}"` } },
  );
}

export { guarded as GET, guarded as POST, guarded as DELETE };

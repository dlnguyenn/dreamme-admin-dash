/**
 * The MCP connectors tab: who is connected, and how fresh the vault copy is.
 *
 *   GET                       -> { url, connections, keys, tools, vault, owner_set, can_disconnect }
 *   DELETE ?id=&kind=app|key  -> disconnects it. A Claude session can look but not disconnect.
 */
import { NextResponse } from "next/server";
import { checkAdminAuth, requestAccount } from "@/lib/auth-ingest";
import { listClaudeKeys, revokeClaudeKey } from "@/lib/dad-claude-keys";
import { DAD_MCP_PATH, isOwnerEmail, listConnections, revokeConnection } from "@/lib/dad-mcp-access";
import { roleForEmail } from "@/lib/dad-session";
import { dadTools } from "@/lib/dad-mcp/tools";
import { originFromRequest } from "@/lib/mcp-oauth";
import { vaultAreas, vaultState } from "@/lib/vault-index";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const deny = () => NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
const noStore = { headers: { "Cache-Control": "no-store" } };
const person = (req: Request) => {
  const a = requestAccount(req);
  return !!a && a.kind !== "claude" && a.role === "admin";
};
/** Each part loads on its own, so one failing read doesn't blank the tab. */
const part = async <T>(p: Promise<T>) => p.then((data) => ({ data, error: null }), (e: Error) => ({ data: null, error: e.message }));

export async function GET(req: Request) {
  if (!checkAdminAuth(req)) return deny();
  const [connections, keys, vault] = await Promise.all([
    part(listConnections().then((rows) => rows.map((r) => ({ ...r, allowed: roleForEmail(r.account_email) === "admin", whole_vault: isOwnerEmail(r.account_email) })))),
    part(listClaudeKeys().then((rows) => rows.filter((r) => !r.revoked_at).map(({ id, label, created_at, last_used_at }) => ({ id, label, created_at, last_used_at })))),
    part(
      Promise.all([vaultState(), vaultAreas(true)]).then(([state, areas]) => {
        const sum = (k: "files" | "readable" | "private_files" | "bytes") => areas.reduce((n, a) => n + Number(a[k]), 0);
        return state && { finished_at: state.finished_at, redacted: state.redacted.length, files: sum("files"), readable: sum("readable"), private_files: sum("private_files"), bytes: sum("bytes") };
      }),
    ),
  ]);
  return NextResponse.json(
    { ok: true, url: `${originFromRequest(req)}${DAD_MCP_PATH}`, connections, keys, vault, tools: dadTools(false).map((t) => t.name), owner_set: !!process.env.DAD_OWNER_EMAILS?.trim(), can_disconnect: person(req) },
    noStore,
  );
}

export async function DELETE(req: Request) {
  if (!person(req)) return deny();
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  try {
    const done = q.get("kind") === "key" ? !!(await revokeClaudeKey(id)) : await revokeConnection(id);
    return NextResponse.json({ ok: done, ...(done ? {} : { error: "not found" }) }, { status: done ? 200 : 404, ...noStore });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 502 });
  }
}

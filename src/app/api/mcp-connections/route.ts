/**
 * The MCP connectors tab: who is connected, and how fresh the vault copy is.
 *
 *   GET                       -> { url, connections, keys, tools, vault, owner_set, can_disconnect }
 *   DELETE ?id=&kind=app|key  -> disconnects it. A Claude session can look but not disconnect.
 *
 * A campaign manager gets only their own connections, here and in DELETE, and never a computer key.
 */
import { NextResponse } from "next/server";
import { checkConnectAuth, requestAccount } from "@/lib/auth-ingest";
import { listClaudeKeys, revokeClaudeKey } from "@/lib/dad-claude-keys";
import { DAD_MCP_PATH, levelFor, listConnections, revokeConnection } from "@/lib/dad-mcp-access";
import { mayConnectClaude } from "@/lib/dad-roles";
import { dadTools } from "@/lib/dad-mcp/tools";
import { originFromRequest } from "@/lib/mcp-oauth";
import { vaultAreas, vaultState } from "@/lib/vault-index";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const deny = () => NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
const noStore = { headers: { "Cache-Control": "no-store" } };
const person = (req: Request) => {
  const a = requestAccount(req);
  return !!a && a.kind !== "claude" && mayConnectClaude(a.role);
};
/** The manager asking, or null for anyone who sees everything. */
const managerEmail = (req: Request) => {
  const a = requestAccount(req);
  return a?.role === "manager" ? a.name : null;
};
/** Each part loads on its own, so one failing read doesn't blank the tab. */
const part = async <T>(p: Promise<T>) => p.then((data) => ({ data, error: null }), (e: Error) => ({ data: null, error: e.message }));

export async function GET(req: Request) {
  if (!checkConnectAuth(req)) return deny();
  const mine = managerEmail(req);
  const reader = mine ? "manager" : "owner";
  const [connections, keys, vault] = await Promise.all([
    part(listConnections(mine ?? undefined).then((rows) => rows.map((r) => ({ ...r, level: levelFor(r.account_email) })))),
    part(mine ? Promise.resolve([]) : listClaudeKeys().then((rows) => rows.filter((r) => !r.revoked_at).map(({ id, label, created_at, last_used_at }) => ({ id, label, created_at, last_used_at })))),
    part(
      Promise.all([vaultState(), vaultAreas(reader)]).then(([state, areas]) => {
        const sum = (k: "files" | "readable" | "private_files") => areas.reduce((n, a) => n + Number(a[k]), 0);
        return state && { finished_at: state.finished_at, files: sum("files"), readable: sum("readable"), private_files: sum("private_files") };
      }),
    ),
  ]);
  return NextResponse.json(
    { ok: true, url: `${originFromRequest(req)}${DAD_MCP_PATH}`, connections, keys, vault, tools: dadTools(mine ? "manager" : "key").map((t) => t.name), manager: !!mine, owner_set: !!mine || !!process.env.DAD_OWNER_EMAILS?.trim(), can_disconnect: person(req) },
    noStore,
  );
}

export async function DELETE(req: Request) {
  if (!person(req)) return deny();
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  const mine = managerEmail(req);
  if (mine && q.get("kind") === "key") return deny();
  try {
    const done = q.get("kind") === "key" ? !!(await revokeClaudeKey(id)) : await revokeConnection(id, mine ?? undefined);
    return NextResponse.json({ ok: done, ...(done ? {} : { error: "not found" }) }, { status: done ? 200 : 404, ...noStore });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 502 });
  }
}

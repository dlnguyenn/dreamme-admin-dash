/**
 * Hide, unhide or answer one ad comment on Meta, because Dan pressed the button.
 * The only ad-comments file that writes to Meta: /api/ad-comments/act is its one
 * caller, and no cron or script may use it. Server only.
 */
import { suggestedAction, type AdCommentRow, type Platform, type State } from "./ad-comments";
import { getRow, moveState } from "./ad-comments-db";
import { resolveMeta } from "./meta-resolve";

const API = process.env.META_API_VERSION ?? "v22.0";
const PAGE_ID = process.env.META_PAGE_ID ?? "935570636301545";
export const MAX_REPLY = 1000;

export type Act = { action: "hide" } | { action: "unhide" } | { action: "reply"; text: string };
export type ActResult = { ok: true; comment: AdCommentRow } | { ok: false; status: number; error: string };

/** Meta said no: nothing happened. */
class Refused extends Error {}
/** No clear answer: it may have happened. */
class Unsure extends Error {}

/** Errors carry Meta's words only, never a URL or the token. */
async function meta(path: string, token: string, post?: Record<string, string>): Promise<Record<string, unknown>> {
  const params = new URLSearchParams({ ...(post ?? { fields: "access_token" }), access_token: token });
  const url = `https://graph.facebook.com/${API}/${path}`;
  const res = await fetch(post ? url : `${url}?${params}`, {
    ...(post ? { method: "POST", body: params } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  }).catch(() => {
    throw new Unsure("no answer");
  });
  const body = (await res.json().catch(() => null)) as (Record<string, unknown> & { error?: { message?: string } }) | null;
  if (body?.error) throw new Refused(body.error.message ?? `error ${res.status}`);
  if (!res.ok || !body) throw new Unsure(`error ${res.status}`);
  return body;
}

async function send(platform: Platform, id: string, act: Act, token: string): Promise<void> {
  if (act.action === "reply") {
    const r = await meta(`${id}/${platform === "fb" ? "comments" : "replies"}`, token, { message: act.text });
    if (!r.id) throw new Unsure("no id for the reply");
    return;
  }
  const on = String(act.action === "hide");
  const r = await meta(id, token, platform === "fb" ? { is_hidden: on } : { hide: on });
  if (r.success !== true) throw new Unsure("not confirmed");
}

const FROM_TO: Record<Act["action"], [State, State]> = {
  hide: ["open", "hidden"],
  unhide: ["hidden", "open"],
  reply: ["open", "answered"],
};

/**
 * The row moves first, so a second press (or tab) finds nothing to act on and a reply
 * can't go out twice. If Meta says no, the row moves back. If this dies in between,
 * the next daily check reads the comment and puts the row right.
 */
export async function actOnComment(id: string, act: Act): Promise<ActResult> {
  const row = await getRow(id);
  if (!row) return { ok: false, status: 404, error: "That comment isn't on the list anymore." };
  if (act.action === "reply" && suggestedAction(row.category) !== "reply") {
    return { ok: false, status: 400, error: "This kind of comment is hidden, not answered." };
  }
  const where = row.platform === "fb" ? "Facebook" : "Instagram";
  let token: string;
  try {
    const conn = await resolveMeta();
    const page = conn ? await meta(PAGE_ID, conn.token) : null;
    if (typeof page?.access_token !== "string") throw new Refused("no access to the DreamMe Page");
    token = page.access_token;
  } catch {
    return { ok: false, status: 502, error: "Couldn't connect to Meta, so nothing was changed. If it keeps happening, reconnect Meta in Integrations." };
  }

  const [from, to] = FROM_TO[act.action];
  const moved = await moveState(id, from, to);
  if (!moved) return { ok: false, status: 409, error: "That comment changed a moment ago. Reload to see it." };
  try {
    await send(row.platform, id, act, token);
    return { ok: true, comment: moved };
  } catch (e) {
    await moveState(id, to, from).catch(() => null);
    if (e instanceof Refused) return { ok: false, status: 502, error: `${where} said no, so nothing was changed. It said: ${e.message}` };
    return {
      ok: false, status: 504,
      error: act.action === "reply"
        ? `${where} didn't confirm it, so the reply may have gone out. Look there before you send it again.`
        : `${where} didn't confirm it. Try again.`,
    };
  }
}

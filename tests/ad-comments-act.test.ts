import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdCommentRow } from "@/lib/ad-comments";

// No network and no database: Meta is a stand-in fetch, the table is one row in memory.
const db = vi.hoisted(() => ({ row: null as AdCommentRow | null }));
const who = vi.hoisted(() => ({ account: null as { kind: string; role: string; name: string } | null }));
vi.mock("@/lib/ad-comments-db", () => ({
  adCommentsDbConfigured: () => true,
  getRow: async (id: string) => (db.row?.comment_id === id ? { ...db.row } : null),
  moveState: async (_id: string, from: string, to: AdCommentRow["state"]) => {
    if (!db.row || db.row.state !== from) return null;
    db.row = { ...db.row, state: to, done_at: to === "open" ? null : "now" };
    return { ...db.row };
  },
}));
vi.mock("@/lib/meta-resolve", () => ({ resolveMeta: async () => ({ token: "USER-TOKEN", account: "act_1" }) }));
vi.mock("@/lib/auth-ingest", () => ({ requestAccount: () => who.account }));

import { POST } from "@/app/api/ad-comments/act/route";

const calls: Array<{ path: string; body: Record<string, string> }> = [];
let answer: () => Promise<Response>;
const json = (b: unknown, status = 200) => async () => new Response(JSON.stringify(b), { status });

beforeEach(() => {
  calls.length = 0;
  who.account = { kind: "google", role: "admin", name: "x" };
  db.row = { comment_id: "1_2", platform: "fb", category: "question", state: "open", draft: null } as AdCommentRow;
  answer = json({ success: true });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return new Response(JSON.stringify({ access_token: "PAGE-TOKEN" }));
    calls.push({ path: new URL(url).pathname.replace(/^\/v[\d.]+\//, ""), body: Object.fromEntries(init.body as URLSearchParams) });
    return answer();
  });
});

const press = async (b: object) => {
  const res = await POST(new Request("http://x/api/ad-comments/act", { method: "POST", body: JSON.stringify({ comment_id: "1_2", ...b }) }));
  return { status: res.status, body: (await res.json()) as { ok: boolean; error?: string; comment?: AdCommentRow } };
};

describe("hide and unhide", () => {
  it("hides on Facebook with the Page token, and undo shows it again", async () => {
    expect((await press({ action: "hide" })).body).toMatchObject({ ok: true, comment: { state: "hidden" } });
    expect((await press({ action: "unhide" })).body).toMatchObject({ ok: true, comment: { state: "open" } });
    expect(calls).toEqual([
      { path: "1_2", body: { is_hidden: "true", access_token: "PAGE-TOKEN" } },
      { path: "1_2", body: { is_hidden: "false", access_token: "PAGE-TOKEN" } },
    ]);
  });
  it("uses Instagram's own field", async () => {
    db.row!.platform = "ig";
    await press({ action: "hide" });
    expect(calls[0].body.hide).toBe("true");
  });
  it("keeps the comment on the list when Meta refuses or doesn't confirm, and never shows a token", async () => {
    answer = json({ error: { message: "Not allowed" } }, 400);
    const no = await press({ action: "hide" });
    expect(no.body.error).toContain("Not allowed");
    expect(JSON.stringify(no.body)).not.toContain("TOKEN");
    answer = json({});
    expect((await press({ action: "hide" })).status).toBe(504);
    expect(db.row!.state).toBe("open");
  });
});

describe("reply", () => {
  it("posts the edited text once, even when pressed twice", async () => {
    answer = json({ id: "9" });
    const [a, b] = await Promise.all([press({ action: "reply", text: " Hi there " }), press({ action: "reply", text: "Hi there" })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(calls).toEqual([{ path: "1_2/comments", body: { message: "Hi there", access_token: "PAGE-TOKEN" } }]);
    expect(db.row!.state).toBe("answered");
  });
  it("replies on Instagram through /replies", async () => {
    db.row!.platform = "ig";
    answer = json({ id: "9" });
    await press({ action: "reply", text: "Hi" });
    expect(calls[0].path).toBe("1_2/replies");
  });
  it("says it may have gone out when Meta doesn't answer", async () => {
    answer = async () => { throw new Error("timeout"); };
    const r = await press({ action: "reply", text: "Hi" });
    expect(r.body.error).toContain("may have gone out");
    expect(db.row!.state).toBe("open");
  });
  it("refuses an empty or too long reply, and a reply to a claim we only hide", async () => {
    expect((await press({ action: "reply", text: "  " })).status).toBe(400);
    expect((await press({ action: "reply", text: "a".repeat(1001) })).status).toBe(400);
    db.row!.category = "misleading";
    expect((await press({ action: "reply", text: "Hi" })).status).toBe(400);
    expect(calls).toEqual([]);
  });
});

describe("who may press", () => {
  it("only an admin signed in with Google", async () => {
    for (const a of [null, { kind: "claude", role: "admin", name: "x" }, { kind: "dev", role: "admin", name: "x" }, { kind: "google", role: "user", name: "x" }]) {
      who.account = a;
      expect((await press({ action: "hide" })).status).toBe(403);
    }
    expect(calls).toEqual([]);
  });
  it("turns away odd ids and actions", async () => {
    expect((await press({ comment_id: "../me", action: "hide" })).status).toBe(400);
    expect((await press({ action: "delete" })).status).toBe(400);
  });
  it("is used by its own route only, never by the daily check", () => {
    const files = (readdirSync("src", { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
    const users = files.filter((f) => readFileSync(`src/${f}`, "utf8").includes("ad-comments-act\"")).map((f) => f.replace(/\\/g, "/"));
    expect(users).toEqual(["app/api/ad-comments/act/route.ts"]);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ finished: null as string | null }));
vi.mock("@/lib/knowledge", () => ({
  getKnowledgeIndex: async () => ({ pages: [{ path: "wiki/hidden.md", private: true }, { path: "wiki/open.md", private: false }] }),
  searchKnowledge: async () => [
    { source: "wiki", path: "wiki/hidden.md", title: "Hidden", snippet: "no" },
    { source: "wiki", path: "wiki/open.md", title: "Open", snippet: "yes" },
    { source: "linkedin", title: "Post", snippet: "x" },
  ],
  readVaultDoc: async (p: string) => (p === "wiki/open.md" ? new Response("0123456789") : new Response("missing", { status: 404 })),
}));
vi.mock("@/lib/vault-index", () => ({
  vaultState: async () => (state.finished ? { finished_at: state.finished } : null),
  searchVault: async () => [{ path: "raw-sources/a.md", title: "A", snippet: "full", start_at: 5 }],
  readVaultText: async () => ({ ok: true, title: "A", text: "full", next: null }),
  vaultAreas: async () => [],
  listVaultFiles: async () => ({ files: [], next: null }),
}));

const run = async (name: string, input: Record<string, unknown>) => {
  const { dadTools } = await import("@/lib/dad-mcp/tools");
  return (await dadTools("owner").find((t) => t.name === name)!.run(input)) as { hits: { path: string }[]; error?: string; text?: string; next_offset?: number };
};

describe("vault lookups before the first full copy", () => {
  beforeEach(() => {
    vi.resetModules();
    state.finished = null;
  });
  it("finds wiki pages and leaves private ones out", async () => {
    expect((await run("knowledge_search", { query: "word" })).hits.map((h) => h.path)).toEqual(["wiki/open.md"]);
    expect((await run("knowledge_page", { path: "wiki/hidden.md" })).error).toContain("private");
    expect(await run("knowledge_page", { path: "wiki/open.md", offset: 4 })).toMatchObject({ text: "456789" });
    expect((await run("knowledge_page", { path: "wiki/gone.md" })).error).toBeTruthy();
  });
  it("switches to the full copy as soon as it has finished", async () => {
    await run("knowledge_search", { query: "word" });
    state.finished = "2030-01-01T00:00:00Z";
    expect((await run("knowledge_search", { query: "word" })).hits[0].path).toBe("raw-sources/a.md");
  });
});

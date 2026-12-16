import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { dadTools, GROWTH_READ_TOOLS, shapeOf } from "@/lib/dad-mcp/tools";

const DAD_TOOLS = dadTools(false);

describe("DAD MCP tools", () => {
  it("never exposes the analyst's tools that spend money or propose ad changes", () => {
    const names = DAD_TOOLS.map((t) => t.name);
    expect(names).not.toContain("start_deep_research");
    expect(names).not.toContain("propose_action");
    expect(new Set(names).size).toBe(names.length);
  });

  it("reads the vault through knowledge_search and knowledge_page", () => {
    const names = DAD_TOOLS.map((t) => t.name);
    expect(names).toContain("knowledge_search");
    expect(names).toContain("knowledge_page");
  });

  it("keeps creators' private messages from viewer keys", async () => {
    const tool = DAD_TOOLS.find((t) => t.name === "creators_needs_me")!;
    vi.stubEnv("DAD_CLAUDE_ROLE", "user");
    await expect(tool.run({})).rejects.toThrow("admin keys only");
    vi.unstubAllEnvs();
  });

  it("keeps the organic pipeline from viewer keys", async () => {
    const tool = DAD_TOOLS.find((t) => t.name === "organic_pipeline_videos")!;
    vi.stubEnv("DAD_CLAUDE_ROLE", "user");
    await expect(tool.run({})).rejects.toThrow("admin keys only");
    vi.unstubAllEnvs();
  });

  it("still finds every analyst tool it names", () => {
    const names = DAD_TOOLS.map((t) => t.name);
    for (const n of GROWTH_READ_TOOLS) expect(names).toContain(n);
  });

  it("turns the analyst's input schemas into zod", () => {
    const s = z.object(shapeOf({ properties: { q: { type: "string" }, level: { type: "string", enum: ["a", "b"] }, n: { type: "number" } }, required: ["q"] }));
    expect(s.safeParse({ q: "x" }).success).toBe(true);
    expect(s.safeParse({}).success).toBe(false);
    expect(s.safeParse({ q: "x", level: "c" }).success).toBe(false);
  });
});

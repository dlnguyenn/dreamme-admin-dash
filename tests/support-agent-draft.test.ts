import { describe, expect, it } from "vitest";
import { isAgentDraft, planAgentDraft } from "../src/lib/support/agent-draft";

const d = (generation: number, variant: number, status = "proposed", id = `${generation}-${variant}`) =>
  ({ id, generation, variant, status }) as Parameters<typeof planAgentDraft>[0][number];

describe("planAgentDraft", () => {
  it("replaces Draft B of the newest generation and leaves Draft A alone", () => {
    expect(planAgentDraft([d(1, 1), d(1, 2), d(2, 1), d(2, 2)])).toEqual({ kind: "patch", id: "2-2" });
  });
  it("adds a second draft when the newest generation has only Draft A", () => {
    expect(planAgentDraft([d(3, 1)])).toEqual({ kind: "insert", generation: 3 });
  });
  it("starts generation 1 when the thread has no drafts", () => {
    expect(planAgentDraft([])).toEqual({ kind: "insert", generation: 1 });
  });
  it("refuses once a draft of the newest generation was sent", () => {
    expect(planAgentDraft([d(1, 1, "sent"), d(1, 2)]).kind).toBe("refuse");
    expect(planAgentDraft([d(1, 1), d(1, 2, "sent")]).kind).toBe("refuse");
  });
  it("a sent draft in an older generation does not block the newest one", () => {
    expect(planAgentDraft([d(1, 2, "sent"), d(2, 1), d(2, 2)])).toEqual({ kind: "patch", id: "2-2" });
  });
  it("can replace its own earlier draft, or a discarded one", () => {
    expect(planAgentDraft([d(1, 1), d(1, 2, "discarded")])).toEqual({ kind: "patch", id: "1-2" });
  });
});

describe("isAgentDraft", () => {
  it("knows the agent's drafts by their model label", () => {
    expect(isAgentDraft({ model: "agent" })).toBe(true);
    expect(isAgentDraft({ model: "agent:sonnet high" })).toBe(true);
    expect(isAgentDraft({ model: "claude-sonnet-4-5" })).toBe(false);
    expect(isAgentDraft({ model: "agentic-thing" })).toBe(false);
    expect(isAgentDraft({ model: null })).toBe(false);
  });
});

/**
 * The agent's reply draft, shown in the Support Inbox in Draft B's place.
 *
 * The departments runner (Dan's PC, plan login) writes one reply per support
 * case. It lands here as variant 2 of the newest draft generation, so Dan
 * sees it beside the dashboard's Draft A and sends it with the same button.
 * Nothing here sends anything.
 */
import type { SupportDraftRow } from "./types";

export const AGENT_MODEL = "agent";

export function isAgentDraft(d: Pick<SupportDraftRow, "model">): boolean {
  return d.model === AGENT_MODEL || !!d.model?.startsWith(`${AGENT_MODEL}:`);
}

export type AgentDraftPlan =
  | { kind: "insert"; generation: number }
  | { kind: "patch"; id: string }
  | { kind: "refuse"; reason: string };

/**
 * Where the agent's draft goes, given the thread's existing drafts.
 * It never touches Draft A, an older generation, or a generation Dan has
 * already sent from: a sent draft is a record of what went out.
 */
export function planAgentDraft(
  drafts: Pick<SupportDraftRow, "id" | "generation" | "variant" | "status">[],
): AgentDraftPlan {
  const generation = drafts.reduce((m, d) => Math.max(m, d.generation), 0);
  if (generation === 0) return { kind: "insert", generation: 1 };
  const latest = drafts.filter((d) => d.generation === generation);
  if (latest.some((d) => d.status === "sent")) {
    return { kind: "refuse", reason: "a draft for this message was already sent" };
  }
  const b = latest.find((d) => d.variant === 2);
  return b ? { kind: "patch", id: b.id } : { kind: "insert", generation };
}

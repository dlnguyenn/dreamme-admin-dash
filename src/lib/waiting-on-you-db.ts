/**
 * Reads and writes for the "Waiting on you" tab (table waiting_on_you, migration 0176). Service role only.
 * The rules of the list are in ./waiting-on-you.ts.
 */
import { spGet, spPatch, spPost, spDelete, supportDbConfigured } from "./support/db";
import type { ActionInput, WaitingAction, WaitingList } from "./waiting-on-you";

export const waitingDbConfigured = supportDbConfigured;

const T = "waiting_on_you";

interface SnapshotRow {
  id: number;
  built_at: string | null;
  default_go_ahead: boolean | null;
  snapshot: Omit<WaitingList, "built" | "default_go_ahead">;
}

/** The newest list the vault pushed, or null when there is none yet. */
export async function latestList(): Promise<WaitingList | null> {
  const rows = await spGet<SnapshotRow[]>(`${T}?kind=eq.snapshot&select=id,built_at,default_go_ahead,snapshot&order=id.desc&limit=1`);
  const r = rows[0];
  if (!r) return null;
  return { ...r.snapshot, built: r.built_at ?? "", default_go_ahead: r.default_go_ahead ?? true };
}

/** Presses the vault page has not taken in yet, oldest first. */
export async function pendingActions(): Promise<WaitingAction[]> {
  return spGet<WaitingAction[]>(`${T}?kind=eq.action&applied_at=is.null&select=id,item_id,action,value,at&order=id.asc&limit=1000`);
}

export async function addAction(a: ActionInput): Promise<WaitingAction> {
  const [row] = await spPost<WaitingAction>(T, {
    kind: "action",
    action: a.action,
    item_id: "item_id" in a ? a.item_id : null,
    value: "value" in a ? a.value : null,
  });
  return row;
}

/**
 * The vault job's push. Marks the actions it has taken into the page, stores the new list (keeping only the
 * newest), and answers with every press still pending.
 */
export async function sync(snapshot: WaitingList | undefined, applied: number[]): Promise<WaitingAction[]> {
  if (applied.length) {
    await spPatch(`${T}?kind=eq.action&applied_at=is.null&id=in.(${applied.join(",")})`, { applied_at: new Date().toISOString() });
  }
  if (snapshot) {
    const { built, default_go_ahead, ...rest } = snapshot;
    const [row] = await spPost<{ id: number }>(T, { kind: "snapshot", built_at: built, default_go_ahead, snapshot: rest });
    if (row?.id) await spDelete(`${T}?kind=eq.snapshot&id=lt.${row.id}`);
    // The log stays small: presses the page took in more than 60 days ago go.
    await spDelete(`${T}?kind=eq.action&applied_at=lt.${encodeURIComponent(new Date(Date.now() - 60 * 86_400_000).toISOString())}`);
  }
  return pendingActions();
}

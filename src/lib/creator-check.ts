/**
 * "Check now" on To review (sidebar Creators tab). The dashboard can't read Sideshift, Trybe or Kora itself, so a
 * press stores a request (creator_checks, migration 0157) and a helper on Dan's PC does the reading.
 * Everything here is pure, so the page and the API agree on what a check's state means.
 */
export interface CreatorCheck {
  id: number;
  status: "requested" | "running" | "done" | "failed";
  requested_at: string;
  started_at: string | null;
  finished_at: string | null;
  added: number | null;
  result: string | null;
}

/** The helper reports in every minute. Quiet for longer than this means the PC is off, asleep or offline. */
export const HELPER_QUIET_MIN = 3;
/** A request the helper hasn't picked up, or a run that never finished, stops counting as open after this long. */
export const REQUEST_MAX_MIN = 10;
export const RUN_MAX_MIN = 40;

export const PC_OFF = "Your PC is off or asleep, so it can't check right now.";

const mins = (iso: string | null, now: number) => (iso ? (now - Date.parse(iso)) / 60_000 : Infinity);

export const helperOnline = (seenAt: string | null, now: number) => mins(seenAt, now) <= HELPER_QUIET_MIN;

export function isOpen(c: CreatorCheck | null, now: number): boolean {
  if (c?.status === "requested") return mins(c.requested_at, now) <= REQUEST_MAX_MIN;
  if (c?.status === "running") return mins(c.started_at ?? c.requested_at, now) <= RUN_MAX_MIN;
  return false;
}

export interface CheckView { busy: boolean; tone: "quiet" | "problem"; text: string }

/** The line beside the button. `when` formats a time the reader's way. */
export function checkView(c: CreatorCheck | null, seenAt: string | null, now: number, when: (iso: string) => string): CheckView {
  const online = helperOnline(seenAt, now);
  if (c && isOpen(c, now)) {
    if (c.status === "running") return { busy: true, tone: "quiet", text: "Checking SideShift, Trybe and Kora. Usually a minute or two." };
    return online
      ? { busy: true, tone: "quiet", text: "Asking your PC to check." }
      : { busy: true, tone: "problem", text: "Your PC hasn't answered yet. It may be off or asleep." };
  }
  if (!online) return { busy: false, tone: "problem", text: PC_OFF };
  if (c?.status === "requested" || c?.status === "running") return { busy: false, tone: "problem", text: "The last check didn't finish. Try again." };
  if (c?.status === "failed") return { busy: false, tone: "problem", text: `Last check failed ${when(c.finished_at ?? c.requested_at)}. ${c.result ?? ""}`.trim() };
  if (c?.status === "done") return { busy: false, tone: "quiet", text: `Checked ${when(c.finished_at ?? c.requested_at)}. ${c.result ?? ""}`.trim() };
  return { busy: false, tone: "quiet", text: "New videos load every hour. Check now to get them sooner." };
}

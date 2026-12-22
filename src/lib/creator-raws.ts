/**
 * Raw clips in Google Drive, shown on each To review card (sidebar Creators tab).
 * Creators upload raws from the brief page (creator-brief-page/api/upload.js) into one folder per creator under the
 * drop-off folder, named "<name they typed> (Trybe|SideShift|Kora|Test)". The hourly creator-review-queue task reads
 * that folder read-only and stores one row per folder (creator_drive_folders, migration 0155).
 * The match is by name, because the name is all the brief and the platform share. An exact match (case, spacing and
 * accents aside) counts as found. Anything else is shown as "no match", with the closest folder; never a silent guess.
 */
import type { Submission } from "./creator-review";

export interface DriveFolder {
  folder_id: string;
  folder_name: string;
  file_count: number;
  latest_at: string | null;
  checked_at: string;
}

/** After this long without a successful read, a card with no raws says "not checked" rather than claim there are none.
 *  Raws already found stay on the card: an old read is still proof they are there. Reads run every 3 h, 9 AM to 9 PM. */
export const RAWS_STALE_HOURS = 4;

const FOLDER_SOURCE: Record<string, Submission["source"]> = { trybe: "trybe", sideshift: "sideshift", kora: "kora" };

export const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;

export const normName = (s: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** "Gigi Jolie Brown (Trybe)" -> { name: "Gigi Jolie Brown", source: "trybe" }. Test and unknown labels give null. */
export function parseFolder(folderName: string): { name: string; source: Submission["source"] } | null {
  const m = folderName.match(/^(.*\S)\s*\(([^()]+)\)\s*$/);
  if (!m) return null;
  const source = FOLDER_SOURCE[m[2].trim().toLowerCase()];
  return source ? { name: m[1].trim(), source } : null;
}

function similarity(a: string, b: string): number {
  // Shared name words count most (a typed nickname often keeps the surname); edit distance breaks ties.
  const wa = new Set(a.split(" ")), wb = new Set(b.split(" "));
  const shared = [...wa].filter((w) => w.length > 1 && wb.has(w)).length;
  const d = lev(a, b);
  return shared + (1 - d / Math.max(a.length, b.length, 1));
}

function lev(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

export type RawsState =
  | { state: "found"; files: number; latest: string | null; url: string }
  | { state: "none" }
  | { state: "nomatch"; closest: string; url: string; files: number }
  | { state: "unchecked" };

/**
 * What the card says for one video. null: no line at all (UGC creators send raws by message, not the brief).
 * `checkedAt` is the last successful read of the drop-off folder; null or old means "not checked", unless raws were found.
 */
export function rawsFor(s: Pick<Submission, "source" | "team" | "creator_name">, folders: DriveFolder[] | null, checkedAt: string | null, now: number): RawsState | null {
  if (s.team === "ugc") return null;
  if (!folders || !checkedAt) return { state: "unchecked" };
  const want = normName(s.creator_name);
  const mine = folders
    .map((f) => ({ f, p: parseFolder(f.folder_name) }))
    .filter((x): x is { f: DriveFolder; p: NonNullable<ReturnType<typeof parseFolder>> } => !!x.p && x.p.source === s.source);
  const exact = mine.filter((x) => normName(x.p.name) === want).map((x) => x.f);
  if (exact.length) {
    // Two folders for one name (renamed by hand, or typed with different capitals on two uploads): add them up.
    const latest = exact.map((f) => f.latest_at).filter(Boolean).sort().pop() ?? null;
    const biggest = [...exact].sort((a, b) => b.file_count - a.file_count)[0];
    return { state: "found", files: exact.reduce((n, f) => n + f.file_count, 0), latest, url: folderUrl(biggest.folder_id) };
  }
  if (now - Date.parse(checkedAt) > RAWS_STALE_HOURS * 3600e3) return { state: "unchecked" };
  // Closest folder on the same platform, only when it shares a name word or is nearly the same spelling.
  const near = mine
    .map((x) => ({ f: x.f, score: similarity(want, normName(x.p.name)) }))
    .filter((x) => x.score >= 0.75)
    .sort((a, b) => b.score - a.score)[0];
  return near ? { state: "nomatch", closest: near.f.folder_name, url: folderUrl(near.f.folder_id), files: near.f.file_count } : { state: "none" };
}

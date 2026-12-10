/**
 * Name suggestions for the creator brief's raw-video drop-off (creator-brief-page, the "Your name" box).
 * Once a creator has typed 4 letters, the brief asks this for up to 5 names from that platform's team, so they pick
 * the exact platform name and their Drive folder matches their To review card (src/lib/creator-raws.ts).
 */
export const BRIEF_NAME_MIN = 4;
export const BRIEF_NAME_MAX_RESULTS = 5;
export const BRIEF_SOURCES = ["trybe", "sideshift", "kora"] as const;

const norm = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The typed text, cleaned, or null when it is too short or too long to search. */
export function cleanQuery(q: string | null): string | null {
  const n = norm(q ?? "");
  return n.replace(/ /g, "").length >= BRIEF_NAME_MIN && n.length <= 40 ? n : null;
}

/** Names whose start, or the start of any word, matches what was typed. Best first: whole-name start, then word start. */
export function suggestNames(names: string[], query: string): string[] {
  const seen = new Set<string>();
  const scored: { name: string; rank: number }[] = [];
  for (const raw of names) {
    const name = raw.trim();
    const n = norm(name);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    const words = n.split(" ");
    // A later word counts too, and the query may run on into the words after it ("l graham" matches "Jessica L. Graham").
    const rank = n.startsWith(query) ? 0 : words.some((_, i) => i > 0 && words.slice(i).join(" ").startsWith(query)) ? 1 : -1;
    if (rank >= 0) scored.push({ name, rank });
  }
  return scored.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)).slice(0, BRIEF_NAME_MAX_RESULTS).map((x) => x.name);
}

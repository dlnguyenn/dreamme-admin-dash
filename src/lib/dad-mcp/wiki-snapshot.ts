/**
 * The vault lookups before the first full copy (scripts/vault-index.mjs) has finished: the Knowledge
 * tab's snapshot, wiki pages only and never a private one. Delete once the full copy has run.
 */
import { getKnowledgeIndex, readVaultDoc, searchKnowledge } from "@/lib/knowledge";

const NOTE = "The full vault hasn't been copied yet, so this covers the wiki only, without private pages.";

async function privatePaths(): Promise<Set<string>> {
  const idx = await getKnowledgeIndex();
  return new Set(idx.pages.filter((p) => p.private).map((p) => p.path));
}

export async function searchSnapshot(query: string, limit: number) {
  const [hits, hidden] = await Promise.all([searchKnowledge(query, 80), privatePaths()]);
  const rows = hits.filter((h) => h.source === "wiki" && h.path && !hidden.has(h.path)).slice(0, limit);
  return { hits: rows.map((h) => ({ path: h.path, title: h.title, snippet: h.snippet, offset: 0 })), note: NOTE };
}

export async function readSnapshot(path: string, offset: number, max: number) {
  if ((await privatePaths()).has(path)) return { error: "This page is private." };
  const res = await readVaultDoc(path);
  const text = await res.text();
  if (!res.ok) return { error: `Couldn't read ${path}. ${NOTE}` };
  const part = text.slice(offset, offset + max);
  const next = offset + part.length;
  return { path, offset, ...(next < text.length ? { next_offset: next } : {}), text: part };
}

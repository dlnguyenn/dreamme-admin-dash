#!/usr/bin/env node
/**
 * Copies the readable text of Dan's whole vault into the DAD's database (vault_files / vault_chunks,
 * migration 0170), where the DAD MCP's knowledge tools search and read it. Only changed files are sent.
 * Runs after scripts/knowledge-snapshot.mjs in the vault's .github/workflows/knowledge-snapshot.yml.
 * Never writes vault content into this repo, which is public.
 *
 *   node scripts/vault-index.mjs [vault path]     default: C:/Users/Dan/Documents/SUCCESS IN ALL WAYS
 *   node scripts/vault-index.mjs --dry-run        counts only, sends nothing
 *
 * Who may read what follows the team vault's own list (EXCLUDE in <vault>/.claude-setup/team-sync.js)
 * plus `private: true` pages: those are for the owner only, and other wiki pages lose their mentions of
 * them, the same way team-sync does it. If that list can't be read, nothing is sent.
 * A campaign manager gets a separate, cut version of the pages on its own list (scripts/vault-manager.mjs).
 * Anything that looks like a key or token is blanked out. Dot-folders are left out.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MANAGER_LIST, managerText, parseManagerList } from "./vault-manager.mjs";

/** Same number as CHUNK_MAX in src/lib/vault-index.ts. */
export const CHUNK_MAX = 6000;
const TEXT = /\.(md|txt|json|jsonl|csv|tsv|html?|py|m?js|tsx?|css|sh|sql|ya?ml)$/i;
const DATA_URI = /data:[\w.+-]+\/[\w.+-]+(;[\w.+-]+=[\w.+-]+)*;base64,[A-Za-z0-9+/=]+/g;
const SECRET =
  /((?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{20,}|(?<![A-Za-z0-9])sk_live_[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|EAA[A-Za-z0-9]{40,}|eyJhbGciOi[A-Za-z0-9_.-]{20,}|AKIA[0-9A-Z]{16}|sbp_[a-z0-9]{20,}|xox[bp]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|dadck_[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$))/g;

/** The entries of `const EXCLUDE = [...]` in team-sync.js. Throws when it can't find them. */
export function parseExclude(src) {
  const m = /const EXCLUDE = \[([\s\S]*?)\n\];/.exec(src);
  const list = m ? [...m[1].replace(/\/\/.*$/gm, "").matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
  if (!list.includes("wiki/dan.md") || !list.includes("wiki/log.md")) throw new Error("Couldn't read the private list in team-sync.js");
  return list;
}
export const isExcluded = (f, list) => list.some((e) => f === e || (/[/_]$/.test(e) && f.startsWith(e)));

export function hasPrivateFlag(text) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  return !!m && /^private:\s*["']?true["']?\s*$/im.test(m[1]);
}

/** Takes mentions of hidden pages out of a wiki page: their catalog rows go, links become plain text. */
export function cleaner(names) {
  if (!names.length) return (t) => t;
  const alt = names.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const link = new RegExp(`\\[\\[(${alt})(#[^\\]|]*)?(\\\\?\\|([^\\]]+))?\\]\\]`, "g");
  const row = new RegExp(`^\\|\\s*\\[\\[(${alt})(\\\\?\\|[^\\]]+)?\\]\\].*(\\r?\\n|$)`, "gm");
  return (t) => t.replace(row, "").replace(link, (_, name, __, ___, label) => label || name);
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
/** A web page's words, then what its scripts hold (many of our pages keep their data there). */
export function htmlToText(html) {
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim()).filter(Boolean);
  const words = html
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ENTITIES[e])
    .replace(/[ \t\r]+/g, " ")
    .replace(/ ?\n[ \n]*/g, "\n")
    .trim();
  return scripts.length ? `${words}\n\n[Page scripts]\n${scripts.join("\n\n")}` : words;
}

/** Plain, storable text with keys blanked out. */
export function readable(rel, raw) {
  let t = raw.replace(DATA_URI, "[embedded file]");
  if (/\.html?$/i.test(rel)) t = htmlToText(t);
  let redacted = false;
  t = t.replace(SECRET, () => ((redacted = true), "[key removed]"));
  return { text: t.replace(/\u0000/g, "").toWellFormed(), redacted };
}

/** Cuts at a line end where one is near, never inside an emoji. */
export function chunk(text) {
  const out = [];
  for (let at = 0; at < text.length; ) {
    let end = Math.min(at + CHUNK_MAX, text.length);
    if (end < text.length) {
      const nl = text.lastIndexOf("\n", end - 1);
      if (nl > at + CHUNK_MAX * 0.7) end = nl + 1;
      else if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    }
    out.push({ start_at: at, body: text.slice(at, end) });
    at = end;
  }
  return out;
}

export function titleOf(rel, raw) {
  const base = path.posix.basename(rel);
  if (/\.md$/i.test(rel)) return (/^title:\s*["']?(.+?)["']?\s*$/m.exec(/^---\r?\n[\s\S]*?\r?\n---/.exec(raw)?.[0] ?? "")?.[1] || /^#\s+(.+)$/m.exec(raw)?.[1]?.trim() || base).slice(0, 200);
  if (/\.html?$/i.test(rel)) return (/<title[^>]*>([^<]+)/i.exec(raw)?.[1].trim() || base).slice(0, 200);
  return base;
}

export function areaOf(rel) {
  const p = rel.split("/");
  if (p[0] !== "raw-sources") return p.length > 1 ? p[0] : "top";
  if (p[1] === "documents") return p.length > 3 ? p.slice(0, 3).join("/") : "raw-sources/documents";
  return p.length > 2 ? p.slice(0, 2).join("/") : "raw-sources";
}

/** Everything to store, from a list of vault paths and a reader. */
export function buildIndex(files, read, size, exclude, manager = { pages: new Map(), cuts: [] }) {
  const raw = new Map();
  const text = (f) => raw.get(f) ?? (raw.set(f, read(f)), raw.get(f));
  const isWiki = (f) => /^wiki\/.*\.md$/.test(f);
  const isPrivate = (f) => isExcluded(f, exclude) || (isWiki(f) && hasPrivateFlag(text(f)));
  const clean = cleaner(files.filter((f) => isWiki(f) && isPrivate(f)).map((f) => path.posix.basename(f, ".md")));
  const redactedFiles = [];
  const forManager = new Set(files.filter((f) => manager.pages.has(f) && isWiki(f) && !isPrivate(f)));
  const allowed = new Set([...forManager].map((f) => path.posix.basename(f, ".md")));
  const heldBack = [...manager.pages.keys()].filter((f) => !forManager.has(f));
  const out = files.map((f) => {
    const priv = isPrivate(f);
    const file = { path: f, area: areaOf(f), bytes: size(f), private: priv, manager: false, readable: TEXT.test(f), title: path.posix.basename(f) };
    const chunks = [];
    if (file.readable) {
      const src = text(f);
      const full = readable(f, src);
      if (full.redacted) redactedFiles.push(f);
      file.title = readable("", titleOf(f, src)).text;
      const add = (audience, t) => chunk(t).forEach((c, n) => chunks.push({ audience, n, ...c }));
      const forOthers = !priv && isWiki(f) ? readable(f, clean(src)).text : full.text;
      if (priv) add("owner", full.text);
      else if (forOthers === full.text) add("all", full.text);
      else {
        add("owner", full.text);
        add("shared", forOthers);
      }
      if (forManager.has(f)) {
        const t = managerText(forOthers, file.title, allowed, manager.cuts, manager.pages.get(f));
        if (t === null) heldBack.push(f);
        else {
          file.manager = true;
          add("manager", t);
        }
      }
      raw.delete(f);
    }
    file.sha = createHash("sha256").update(JSON.stringify([file, chunks])).digest("hex");
    return { file, chunks };
  });
  return { out, redacted: redactedFiles, heldBack };
}

async function main() {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const args = process.argv.slice(2);
  const VAULT = path.resolve(args.find((a) => !a.startsWith("--")) || "C:/Users/Dan/Documents/SUCCESS IN ALL WAYS");
  if (fs.existsSync(path.join(ROOT, ".env.local"))) process.loadEnvFile(path.join(ROOT, ".env.local"));
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  const exclude = parseExclude(fs.readFileSync(path.join(VAULT, ".claude-setup", "team-sync.js"), "utf8"));
  const git = (...a) => execFileSync("git", ["-C", VAULT, ...a], { encoding: "utf8", maxBuffer: 1 << 28 });
  const files = git("ls-files", "-z").split("\0").filter((f) => f && !/(^|\/)\./.test(f) && fs.existsSync(path.join(VAULT, f)));
  if (!files.includes("wiki/index.md")) throw new Error(`Not a vault: ${VAULT}`);
  // No list, or one with a mistake in it, means no pages for managers. The rest is still copied: a page that
  // just turned private can't wait for a typo to be fixed.
  const listFile = path.join(VAULT, MANAGER_LIST);
  let manager = parseManagerList("");
  try {
    if (fs.existsSync(listFile)) manager = parseManagerList(fs.readFileSync(listFile, "utf8"));
  } catch (e) {
    console.error(`${e.message}. Campaign managers get no pages until it's fixed.`);
    process.exitCode = 1;
  }
  const { out, redacted, heldBack } = buildIndex(files, (f) => fs.readFileSync(path.join(VAULT, f), "utf8"), (f) => fs.statSync(path.join(VAULT, f)).size, exclude, manager);
  const chars = out.reduce((n, o) => n + o.chunks.reduce((m, c) => m + c.body.length, 0), 0);
  console.log(`${out.length} files: ${out.filter((o) => o.file.readable).length} readable, ${out.filter((o) => o.file.private).length} private, ${(chars / 1e6).toFixed(1)} M characters; keys blanked out in ${redacted.length}.`);
  console.log(`Campaign managers: ${out.filter((o) => o.file.manager).length} pages.${heldBack.length ? ` On the list but held back: ${heldBack.join(", ")}.` : ""}`);
  if (args.includes("--dry-run")) return;
  if (!base || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or the service role key (env or .env.local).");

  const api = async (p, init = {}) => {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${base}/rest/v1/${p}`, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...init.headers } }).catch((e) => e);
      if (res.ok) return res.status === 204 ? null : JSON.parse((await res.text()) || "null");
      const why = res instanceof Error ? res.message : `${res.status} ${(await res.text()).slice(0, 200)}`;
      if (attempt >= 4) throw new Error(`${p.split("?")[0]}: ${why}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  };
  const have = new Map();
  for (let at = 0; ; at += 1000) {
    const rows = await api(`vault_files?select=path,sha&order=path&limit=1000&offset=${at}`);
    rows.forEach((r) => have.set(r.path, r.sha));
    if (rows.length < 1000) break;
  }
  // Removed files first, then newly private ones, so nothing stays readable longer than it must.
  const now = new Set(files);
  const gone = [...have.keys()].filter((p) => !now.has(p));
  for (const p of gone) await api(`vault_files?path=eq.${encodeURIComponent(p)}`, { method: "DELETE" });
  const changed = out.filter((o) => have.get(o.file.path) !== o.file.sha).sort((a, b) => Number(b.file.private || !b.file.manager) - Number(a.file.private || !a.file.manager) || Number(b.file.private) - Number(a.file.private));
  const queue = [...changed];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let o; (o = queue.shift()); ) await api("rpc/vault_put_file", { method: "POST", body: JSON.stringify({ p_file: o.file, p_chunks: o.chunks }) });
    }),
  );
  await api("vault_index_state?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ id: 1, commit: git("rev-parse", "HEAD").trim(), finished_at: new Date().toISOString(), redacted }),
  });
  console.log(`Sent ${changed.length} changed files, removed ${gone.length}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}

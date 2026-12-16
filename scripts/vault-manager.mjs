/**
 * The campaign manager's version of a vault page. Pages are refused by default: only those on the list in
 * <vault>/.claude-setup/manager-pages.txt get one, and private pages never do. From a listed page every
 * passage (paragraph, list item, table row, code block) that touches something confidential is cut whole,
 * because figures sit inside ordinary sentences and a sentence with a hole still gives them away.
 *
 * The list, one entry per line ("#" starts a comment):
 *   wiki/some-page.md                         a page a manager may read
 *   wiki/some-page.md only: Rules | Examples  just the sections whose headings start like this
 *   cut: Some Name                            a name or phrase that also counts as confidential (this repo is public)
 */
export const MANAGER_LIST = ".claude-setup/manager-pages.txt";
export const CUT_NOTE = "[Cut: confidential]";

const CONFIDENTIAL = [
  // money and company totals
  /[$€£]\s?\d|\b\d[\d,.]*\s?(usd|dollars?|bucks)\b/i,
  /\b(mrr|arr|ltv|cac|roas|mer|arpu|revenue|profit\w*|margins?|payback|payouts?|invoices?|refunds?|chargebacks?|budgets?|spend|spends|spent(?! (month|week|\w+ (years?|months?|weeks?|days?|hours?))\b)|spending|salary|salaries|expenses?|(?<!hook )bank|ledger|royalt\w+|rev[- ]?share|commission)\b/i,
  /\b(subscribers?|payers?|paying (users?|customers?)|churn\w*|conversion rate|trial[- ]to[- ]paid|unit economics)\b/i,
  /\b\d[\d,.]*\s?[km]?\+?\s(\w+\s){0,2}(trials?|installs?|subscriptions?|customers?|downloads?|sign-?ups?)\b/i,
  /\b(cost per|cpa|cpi|cpt)\b[^.\n]{0,60}\d/i,
  /\b(price|pricing|paywall|offer) (tests?|experiments?|plans?)\b|\bpromo codes?\b|\boffer codes?\b/i,
  /(?<![\w-])\d[\d,.]*\s?[km]?\+?\s(\w+\s){0,2}users\b|\b(we|our|dreamme)\b[^.\n]{0,60}\d[\d,.]*\s?[km]?\+?\sGLP-1 users\b|\bconverts?( \w+)? at \d/i,
  /\b(paywalls?|free mode|unreleased|unshipped|not (yet )?(built|shipped|live(?! on (Dec|Nov)\b)|launched)|may not be in the|no screen routes)\b/i,
  // customers
  /\bsupport (tickets?|threads?|mails?|emails?|inbox|requests?|cases?|messages?)\b|\b(user|customer|account) ids?\b|\bfirst[- ]party\b|\bcommunity feed\b|\bour (own )?(users?|customers?)\b/i,
  /[\w.+-]+@[\w-]+\.[a-z]{2,}/i,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i,
  /\(\d{3}\)\s?\d{3}-\d{4}|\+\d{10,}/,
  // people and deals
  /\b(contracts?|retainers?|hired|fired|hiring|agency|agencies|mentors?|advisors?|co-?founders?|lawyers?)\b/i,
  // security and plumbing
  /\b(api keys?|tokens?|(client|api|webhook|app|our) secrets?|secret keys?|passwords?|credentials?|service role|postgres|sql|select \*|database|supabase|vercel|webhooks?|cron|localhost|\.env|vulnerab\w+|security audit)\b/i,
  /\b[A-Z]{2,}(_[A-Z0-9]+)+\b|\bact_\d+|[A-Z]:[\\/]|\/Users\/|github\.com/,
  /\b(openai|remote flag|feature flag|db columns?|scheduled task|conversation ?id|google drive|mac mini)\b|`[^`\n]*` (table|flag)\b/i,
  /`[^`\n]*\b[a-z0-9]+_[a-z0-9_]+[^`\n]*`|\b[\w-]+\.(py|mjs|tsx?|jsx?|json|sql|swift|sh|ps1|csv)\b/,
  /%[A-Z]+%|\b(dreamme|claude|assets|tools|ugc program|another file)[\\/][\w.-]/i,
  /`[\w-]{20,}`|\b[0-9a-f]{8,}\.\.\.|\b(?=\d*[a-f])[0-9a-f]{16,}\b|\b(PR|merged|handoff)\b[^.\n]{0,20}#\d+/,
  /\b(private|confidential|do not share|don't share|internal only)\b/i,
];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Throws on a line it doesn't understand, so a typo can't quietly widen or narrow the list. */
export function parseManagerList(src) {
  const pages = new Map(); // path -> section headings, or null for the whole page
  const cuts = [];
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)#.*$/, "").trim();
    if (!line) continue;
    const cut = /^cut:\s*(.+)$/i.exec(line);
    if (cut) cuts.push(new RegExp(`(?<![A-Za-z0-9])${esc(cut[1])}(?![A-Za-z0-9])`, "i"));
    else {
      const m = /^(wiki\/[\w./-]+\.md)(?:\s+only:\s*(.+))?$/.exec(line);
      if (!m || m[1].includes("..") || pages.has(m[1])) throw new Error(`Can't read this line in ${MANAGER_LIST}: ${line}`);
      pages.set(m[1], m[2] ? m[2].split("|").map((s) => s.trim()).filter(Boolean) : null);
    }
  }
  return { pages, cuts };
}

export const isConfidential = (text, cuts = []) => [...CONFIDENTIAL, ...cuts].some((r) => r.test(text));

/** Whole passages: a fence, a heading, a table row, a list item with its wrapped lines, or a paragraph. */
function passages(text) {
  const out = [];
  let fence = null;
  for (const line of text.split("\n")) {
    const last = out.at(-1);
    if (fence) {
      last.text += `\n${line}`;
      if (line.trim().startsWith(fence)) fence = null;
      continue;
    }
    const open = /^\s*(```+|~~~+)/.exec(line);
    const kind = open ? "fence" : !line.trim() ? "gap" : /^#{1,6}\s/.test(line) ? "head" : /^\s*\|/.test(line) ? "row" : /^\s*([-*+]|\d+[.)])\s/.test(line) ? "item" : "para";
    if (open) fence = open[1];
    if (kind === "para" && (last?.kind === "para" || last?.kind === "item")) last.text += `\n${line}`;
    else out.push({ kind, text: line });
  }
  return out;
}

/** Keeps the page title and the named sections (with what's under them). Null if a named section is missing. */
function onlySections(text, sections) {
  const out = [];
  const found = new Set();
  let keep = 0; // the level of the kept heading
  for (const p of passages(text)) {
    const h = p.kind === "head" && /^(#+)\s+(.*)$/.exec(p.text);
    if (h) {
      const hit = sections.find((s) => h[2].startsWith(s));
      if (hit) found.add(hit);
      if (hit) keep = keep && h[1].length > keep ? keep : h[1].length;
      else if (h[1].length <= keep) keep = 0;
      if (!keep && h[1] === "#") out.push(p.text, "");
    }
    if (keep) out.push(p.text);
  }
  return found.size === sections.length ? out.join("\n") : null;
}

/**
 * Returns the text a manager may read, or null to hold the page back. `allowed` = names of listed pages.
 * @param {string} source @param {string} title @param {Set<string>} allowed @param {RegExp[]} cuts
 * @param {string[] | null} [sections]
 * @returns {string | null}
 */
export function managerText(source, title, allowed, cuts, sections = null) {
  if (isConfidential(title, cuts)) return null;
  const clean = source
    .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, "")
    .replace(/\r\n/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    // Where a fact was found in the app's code: not the reader's business, and the fact is fine without it.
    .replace(/[ \t]*\bSource:[^\n]*(?:\.(?:tsx?|json|mjs|sql|swift)\b|components\/|lib\/)[^\n]*/g, "")
    .replace(/[ \t]*\((?:PR |merged )[^)\n]*#\d+[^)\n]*\)/g, "")
    // A page's name can say as much as its text, so links to pages that aren't listed lose both name and label.
    .replace(/!?\[\[([^\]|#\\]+)[^\]]*\]\]/g, (m, name) => (allowed.has(name.trim().split("/").at(-1)) ? m : "another page"))
    .replace(/(?<![\w/.-])(?:raw-sources|wiki|dad|tools|scripts|\.claude[\w-]*)\/[^\s)\]`'",|]+/g, (m) => (allowed.has(m.split("/").at(-1).replace(/\.md\W*$/, "")) ? m : "another file"));
  const text = sections ? onlySections(clean, sections) : clean;
  if (text === null) return null;
  const out = [];
  let cutting = 0; // the level of a cut heading: everything under it goes too
  const note = () => {
    if (out.filter((t) => t.trim()).at(-1) !== CUT_NOTE) out.push(CUT_NOTE);
  };
  let table = []; // a table is judged by its header too: cut columns would leave bare figures
  let tableCut = false;
  let itemCut = -1; // indent of a cut list item: what hangs under it goes too
  for (const p of passages(text)) {
    if (p.kind === "head") {
      const level = /^#+/.exec(p.text)[0].length;
      if (cutting && level > cutting) continue;
      cutting = isConfidential(p.text, cuts) ? level : 0;
      if (cutting) note();
      else out.push(p.text);
      table = [];
      tableCut = false;
      continue;
    }
    if (cutting) continue;
    const indent = /^\s*/.exec(p.text)[0].length;
    if (p.kind === "item" && itemCut >= 0 && indent > itemCut) continue;
    if (p.kind !== "gap") itemCut = p.kind === "item" && isConfidential(p.text, cuts) ? indent : -1;
    if (p.kind === "row") {
      if (!table.length) tableCut = isConfidential(p.text, cuts);
      table.push(p.text);
      if (tableCut || isConfidential(p.text, cuts)) note();
      else out.push(p.text);
      continue;
    }
    table = [];
    tableCut = false;
    if (isConfidential(p.text, cuts)) note();
    else out.push(p.text);
  }
  const done = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  // Check the finished page again as a whole. Anything left means the cutting missed it: hold the page back.
  if (isConfidential(done.replaceAll(CUT_NOTE, ""), cuts)) return null;
  return done.replaceAll(CUT_NOTE, "").trim().length < 200 ? null : done;
}

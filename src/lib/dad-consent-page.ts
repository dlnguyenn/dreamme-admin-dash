import type { ConnectionLevel } from "@/lib/dad-mcp-access";

/** The standalone pages behind /api/oauth/dad-consent. Plain HTML: no scripts, no outside files. */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const READS: Record<ConnectionLevel, { dashboard: string; vault: string }> = {
  owner: { dashboard: "Our numbers, ads, competitors and creators", vault: "Everything, your private pages included" },
  admin: { dashboard: "Our numbers, ads, competitors and creators", vault: "Everything except Dan's private pages" },
  manager: { dashboard: "Creators, competitors and our ads one by one. No company totals", vault: "Our guides to hooks, scripts, copy and ad rules" },
};

const shell = (title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { color-scheme: light; --bg: #EEF0F3; --surface: #FFFFFF; --ink: #17202B; --ink-2: #505B69; --line: #C9D0D9; --accent: #2456D6; --accent-2: #1B45B0; --link: #1E4BBE; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 16px; background: var(--bg); color: var(--ink); font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
  main { width: 100%; max-width: 440px; padding: 28px; background: var(--surface); border-radius: 16px; box-shadow: 0 1px 2px rgba(23, 32, 43, 0.06); }
  h1 { margin: 0 0 6px; font-size: 22px; line-height: 1.3; font-weight: 700; }
  p { margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
  dl { margin: 24px 0 28px; display: grid; gap: 16px; }
  dt { color: var(--ink-2); font-size: 14px; }
  dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
  a { color: var(--link); font-weight: 400; }
  .row { display: flex; gap: 8px; }
  button, .main { flex: 1; min-height: 46px; padding: 0 16px; border-radius: 10px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); font: inherit; font-weight: 600; cursor: pointer; }
  .main { background: var(--accent); border-color: var(--accent); color: #fff; }
  .main:hover { background: var(--accent-2); }
  a.main { display: flex; align-items: center; justify-content: center; margin-top: 24px; text-decoration: none; font-weight: 600; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
</head>
<body><main>${body}</main></body>
</html>`;

type ConsentPage = { action: string; id: string; app: string; returnsTo: string; email: string; switchHref: string } & (
  | { server: "dad"; level: ConnectionLevel }
  | { server: "image" }
);

export function consentPage(p: ConsentPage): string {
  const local = !/^claude\.(ai|com)$/.test(p.returnsTo);
  const title = p.server === "dad" ? "Connect Claude to the DAD" : "Connect Claude to DAD Image Studio";
  const does = p.server === "dad" ? "It can read and search. It can't change anything." : "It can make images on our Gemini bill. It can't read the dashboard or the vault.";
  const reads = p.server === "dad" ? `  <div><dt>Dashboard</dt><dd>${READS[p.level].dashboard}</dd></div>
  <div><dt>Vault</dt><dd>${READS[p.level].vault}</dd></div>
` : "";
  return shell(
    title,
    `<h1>${title}?</h1>
<p>${does}</p>
<dl>
  <div><dt>App</dt><dd>${esc(p.app)}, returning to ${local ? `this computer (${esc(p.returnsTo)})` : esc(p.returnsTo)}</dd></div>
  <div><dt>Signed in as</dt><dd>${esc(p.email)}<br><a href="${esc(p.switchHref)}">Use another account</a></dd></div>
${reads}</dl>
<form method="post" action="${esc(p.action)}">
  <input type="hidden" name="id" value="${esc(p.id)}">
  <input type="hidden" name="email" value="${esc(p.email)}">
  <div class="row">
    <button name="answer" value="cancel">Cancel</button>
    <button class="main" name="answer" value="connect">Connect</button>
  </div>
</form>`,
  );
}

export function messagePage(p: { title: string; text: string; link?: { href: string; label: string } }): string {
  return shell(p.title, `<h1>${esc(p.title)}</h1><p>${esc(p.text)}</p>${p.link ? `<a class="main" href="${esc(p.link.href)}">${esc(p.link.label)}</a>` : ""}`);
}

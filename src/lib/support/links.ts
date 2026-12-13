/**
 * Support Inbox — links in plain-text messages. Pure, client-safe,
 * unit-tested. The dashboard shows them clickable; outgoing replies also get
 * an HTML part built from the same plain text.
 */

export type TextPart = { text: string; href?: string };

/** Split text into plain runs and http(s) links. Joined, the parts are the text. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    let url = m[0];
    // Punctuation that ends the sentence isn't part of the link; a ")" is
    // only when the link opened one itself.
    for (;;) {
      const last = url[url.length - 1];
      const unopened = last === ")" && url.split(")").length > url.split("(").length;
      if (!unopened && !/[.,;:!?'’”\]]/.test(last)) break;
      url = url.slice(0, -1);
    }
    if (!/^https?:\/\/./i.test(url)) continue;
    if (m.index > at) parts.push({ text: text.slice(at, m.index) });
    parts.push({ text: url, href: url });
    at = m.index + url.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/** What a customer reads in place of the address. */
export function linkLabel(url: string): string {
  if (/^https:\/\/apps\.apple\.com\/.*[?&]action=write-review\b/.test(url)) return "Leave a review";
  if (/^https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.dreamme\.app\b/.test(url)) return "Leave a review";
  if (/^https:\/\/apps\.apple\.com\/redeem\b/.test(url)) return "Redeem your code";
  return url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The HTML part of a reply: paragraphs at blank lines, line breaks, links. */
export function replyHtml(text: string): string {
  const paragraphs = text.replace(/\r\n?/g, "\n").trim().split(/\n[ \t]*\n\s*/);
  const body = paragraphs
    .map((p) => {
      const inner = splitLinks(p)
        .map((part) =>
          part.href
            ? `<a href="${escapeHtml(part.href)}">${escapeHtml(linkLabel(part.href))}</a>`
            : escapeHtml(part.text).replace(/\n/g, "<br>\n"),
        )
        .join("");
      return `<p style="margin:0 0 16px">${inner}</p>`;
    })
    .join("\n");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5">\n${body}\n</div>`;
}

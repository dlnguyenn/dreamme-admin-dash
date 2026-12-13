import { describe, expect, it } from "vitest";
import { linkLabel, replyHtml, splitLinks } from "@/lib/support/links";
import { REVIEW_LINKS } from "@/lib/support/triage";

const hrefs = (s: string) => splitLinks(s).flatMap((p) => p.href ?? []);

describe("splitLinks", () => {
  it("leaves sentence punctuation out of the link", () => {
    expect(hrefs("Go to https://reportaproblem.apple.com, then sign in.")).toEqual(["https://reportaproblem.apple.com"]);
    expect(hrefs("(see https://a.co/x). Or https://a.co/y_(z)!")).toEqual(["https://a.co/x", "https://a.co/y_(z)"]);
    expect(hrefs("<https://a.co/b?c=1&d=2>")).toEqual(["https://a.co/b?c=1&d=2"]);
  });

  it("never loses or changes text", () => {
    for (const s of ["", "no links", "https://a.co", "a https://a.co/b. c\n\nhttps://d.co", "https://... hm", "javascript:alert(1)"]) {
      expect(splitLinks(s).map((p) => p.text).join("")).toBe(s);
    }
    expect(hrefs("javascript:alert(1) https://...")).toEqual([]);
  });
});

describe("replyHtml", () => {
  it("makes paragraphs, line breaks and worded links", () => {
    const html = replyHtml(`Hi Jo!\n\n1. One\n2. Two\n\niPhone: ${REVIEW_LINKS.ios}\n\nAndroid: ${REVIEW_LINKS.android}`);
    expect(html.match(/<p /g)).toHaveLength(4);
    expect(html).toContain("1. One<br>\n2. Two");
    expect(html).toContain(`iPhone: <a href="${REVIEW_LINKS.ios}">Leave a review</a>`);
    expect(html).toContain(`Android: <a href="${REVIEW_LINKS.android}">Leave a review</a>`);
  });

  it("escapes what was typed", () => {
    const html = replyHtml('<b>5 & 6</b> https://a.co/?x=1&y=2"onclick=');
    expect(html).toContain("&lt;b&gt;5 &amp; 6&lt;/b&gt;");
    expect(html).toContain('href="https://a.co/?x=1&amp;y=2"');
    expect(html).not.toContain('"onclick');
  });

  it("shows other links as their address", () => {
    expect(linkLabel("https://reportaproblem.apple.com/")).toBe("reportaproblem.apple.com");
    expect(linkLabel("https://apps.apple.com/redeem?ctx=offercodes&id=1&code=X")).toBe("Redeem your code");
  });
});

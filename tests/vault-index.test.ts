import { describe, expect, it } from "vitest";
import { CHUNK_MAX, buildIndex, chunk, cleaner, hasPrivateFlag, htmlToText, isExcluded, parseExclude, readable } from "../scripts/vault-index.mjs";
import { CHUNK_MAX as LIB_CHUNK_MAX } from "@/lib/vault-index";

type Chunk = { audience: string; n: number; start_at: number; body: string };
type Entry = { file: { path: string; private: boolean; readable: boolean }; chunks: Chunk[] };

describe("the private list", () => {
  it("reads the list and stops when it can't", () => {
    const src = "const EXCLUDE = [\n  'wiki/dan.md', // why\n  'wiki/log.md',\n  'raw-sources/hidden/',\n];";
    const list = parseExclude(src);
    expect(list).toEqual(["wiki/dan.md", "wiki/log.md", "raw-sources/hidden/"]);
    expect(isExcluded("raw-sources/hidden/a.md", list)).toBe(true);
    expect(isExcluded("wiki/dan.md.bak", list)).toBe(false);
    expect(() => parseExclude("const OTHER = [];")).toThrow();
    expect(() => parseExclude("const EXCLUDE = [\n  'wiki/x.md',\n];")).toThrow();
  });
  it("sees private: true only in the front matter", () => {
    expect(hasPrivateFlag("---\r\ntitle: A\r\nprivate: true\r\n---\r\nhi")).toBe(true);
    expect(hasPrivateFlag("---\ntitle: A\n---\nprivate: true")).toBe(false);
  });
});

describe("what gets stored", () => {
  const files: Record<string, string> = {
    "wiki/index.md": "# Index\n| [[secret-plan]] | hush |\n| [[open-page]] | fine |\nSee [[secret-plan|the plan]].\n",
    "wiki/secret-plan.md": "---\nprivate: true\n---\n# Purple elephants\n",
    "wiki/open-page.md": "# Open\nhello\n",
    "raw-sources/a/pic.png": "",
  };
  const { out } = buildIndex(Object.keys(files), (f: string) => files[f], (f: string) => files[f].length, ["wiki/dan.md", "wiki/log.md"]) as { out: Entry[] };
  const get = (p: string) => out.find((e) => e.file.path === p)!;

  it("keeps a private page for the owner only", () => {
    expect(get("wiki/secret-plan.md").file.private).toBe(true);
    expect(get("wiki/secret-plan.md").chunks.map((c) => c.audience)).toEqual(["owner"]);
  });
  it("gives others a copy of a page without the private rows", () => {
    const index = get("wiki/index.md").chunks;
    expect(index.map((c) => c.audience)).toEqual(["owner", "shared"]);
    expect(index[1].body).not.toMatch(/hush|\[\[secret/);
    expect(index[1].body).toContain("[[open-page]]");
    expect(get("wiki/open-page.md").chunks.map((c) => c.audience)).toEqual(["all"]);
  });
  it("lists a picture without text", () => {
    expect(get("raw-sources/a/pic.png")).toMatchObject({ file: { readable: false }, chunks: [] });
  });
  it("leaves pages alone when nothing is private", () => {
    expect(cleaner([])("[[x]]")).toBe("[[x]]");
  });
  it("blanks out anything that looks like a key", () => {
    const fake = "sk-" + "a1B2".repeat(8);
    expect(readable("a.md", `before ${fake} after`)).toEqual({ text: "before [key removed] after", redacted: true });
    expect(readable("a.md", "a risk-based-approach-to-everything-we-do-here").redacted).toBe(false);
  });
  it("turns a web page into words and keeps its data", () => {
    const t = htmlToText("<style>p{}</style><p>Hi &amp; bye</p><script>const d = 1</script>");
    expect(t).toContain("Hi & bye");
    expect(t).toContain("const d = 1");
    expect(t).not.toContain("p{}");
  });
  it("cuts long text into parts that join back together", () => {
    const text = `${"word ".repeat(1000)}\n`.repeat(4) + "😀".repeat(5000);
    const parts = chunk(text) as Chunk[];
    expect(parts.map((p) => p.body).join("")).toBe(text);
    expect(parts.every((p) => p.body.length <= CHUNK_MAX && p.body.isWellFormed() && text.startsWith(p.body, p.start_at))).toBe(true);
    expect(CHUNK_MAX).toBe(LIB_CHUNK_MAX);
  });
});

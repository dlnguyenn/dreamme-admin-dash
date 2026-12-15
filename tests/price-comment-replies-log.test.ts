/**
 * The repo is public, so the price-comment-replies run log is too. These run
 * the workflow's real shell step against a stand-in curl (no network) and
 * check that only counts come out.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const yml = readFileSync(".github/workflows/price-comment-replies.yml", "utf8").replace(/\r\n/g, "\n");
const script = yml
  .split("        run: |\n")[1]
  .split("\n        env:\n")[0]
  .split("\n")
  .map((l) => l.replace(/^ {10}/, ""))
  .join("\n");

function runStep(body: string, code = "200"): { out: string; exit: number } {
  const stub = `curl() { printf '%s\\n%s' "$FAKE_BODY" "$FAKE_CODE"; }\n`;
  const env = { ...process.env, CRON_SECRET: "test", FAKE_BODY: body, FAKE_CODE: code, HOURS: "", DRY_RUN: "", BACKLOG: "", ANNOUNCE: "", RECLASSIFY: "" };
  try {
    return { out: execFileSync("bash", ["-e", "-c", `${stub}${script} 2>&1`], { env, encoding: "utf8" }), exit: 0 };
  } catch (e) {
    const err = e as { stdout: string; status: number };
    return { out: err.stdout, exit: err.status };
  }
}

const SECRET = "PRIVATE-TEXT";

describe("price-comment-replies run log", () => {
  it("prints the status and counts, and no text from the response", () => {
    const { out, exit } = runStep(
      JSON.stringify({
        ok: true,
        live: true,
        comments_seen: 4,
        statuses: { replied: 1, [SECRET]: 2, hidden: SECRET },
        fetch_errors: [SECRET, SECRET],
        ig_error: SECRET,
        review: [{ ad: SECRET, comment: SECRET, reply: SECRET }],
        some_future_field: SECRET,
      }),
    );
    expect(exit).toBe(0);
    expect(out).not.toContain(SECRET);
    expect(out).toContain("status: 200");
    expect(out).toContain('"comments_seen":4');
    expect(out).toContain('"statuses":{"replied":1}');
    expect(out).toContain('"fetch_errors":2');
  });

  it("still fails on a 500, without printing the error text", () => {
    const { out, exit } = runStep(JSON.stringify({ ok: false, error: SECRET }), "500");
    expect(exit).toBe(1);
    expect(out).toContain("status: 500");
    expect(out).toContain('"has_error":true');
    expect(out).not.toContain(SECRET);
  });

  it("says so when the answer is not JSON, without printing it", () => {
    const { out, exit } = runStep(`<html>${SECRET}</html>`, "502");
    expect(exit).toBe(1);
    expect(out).toContain("response was not JSON");
    expect(out).not.toContain(SECRET);
  });

  it("keeps the waiting_for code but not its detail", () => {
    const { out } = runStep(JSON.stringify({ ok: false, waiting_for: "meta_page_permissions", detail: SECRET }));
    expect(out).toContain('"waiting_for":"meta_page_permissions"');
    expect(out).not.toContain(SECRET);
  });

  it("gets no comment text or ad names from the route in the first place", () => {
    const route = readFileSync("src/app/api/cron/price-comment-replies/route.ts", "utf8");
    const answer = route.slice(route.lastIndexOf("ok: fetchErrors.length"));
    expect(answer).not.toMatch(/review|comment_text|ad_name|reply_text/);
  });
});

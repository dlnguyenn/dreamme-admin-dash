import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { byBestGrade, creatorGrade, gradeOf, partsLine, type AiGrade } from "@/lib/creator-ai-grades";
import { raterFor } from "@/lib/creator-ratings";

const g = (over: Partial<AiGrade>): AiGrade => ({ source: "trybe", submission_id: "a", version: 1, member_id: "m1", score: 8, why: "w", fixes: [], parts: {}, graded_at: "2026-01-01T00:00:00Z", ...over });
const video = { source: "trybe" as const, submission_id: "a", version: 1 as number | null, video_url: "https://x.test/v.mp4" as string | null, trimmed: false };

describe("gradeOf", () => {
  it("shows the grade of the version on screen, and treats no version as the first", () => {
    expect(gradeOf(video, [g({})])).toHaveProperty("grade.score", 8);
    expect(gradeOf({ ...video, version: null }, [g({})])).toHaveProperty("grade.score", 8);
  });
  it("never shows an older version's grade, or another platform's", () => {
    expect(gradeOf({ ...video, version: 2 }, [g({})])).toEqual({ none: "New version, not graded yet." });
    expect(gradeOf(video, [g({ source: "kora" })])).toEqual({ none: "Not graded yet." });
  });
  it("says why a video can't be graded", () => {
    expect(gradeOf({ ...video, video_url: null }, [])).toHaveProperty("none", expect.stringContaining("no copy"));
    expect(gradeOf({ ...video, trimmed: true }, [])).toHaveProperty("none", expect.stringContaining("cut short"));
  });
});

describe("byBestGrade", () => {
  it("puts the best graded first, ungraded last, and keeps the given order for ties", () => {
    const row = (id: string) => ({ ...video, submission_id: id });
    const rows = [row("old"), row("low"), row("top"), row("tie"), row("none")];
    const grades = [g({ submission_id: "old", score: 6 }), g({ submission_id: "low", score: 3 }), g({ submission_id: "top", score: 9 }), g({ submission_id: "tie", score: 6 })];
    expect(byBestGrade(rows, grades).map((r) => r.submission_id)).toEqual(["top", "old", "tie", "low", "none"]);
  });
  it("ignores an older version's grade", () => {
    const rows = [{ ...video, submission_id: "a" }, { ...video, submission_id: "b", version: 2 }];
    expect(byBestGrade(rows, [g({ submission_id: "a", score: 4 }), g({ submission_id: "b", score: 9, version: 1 })]).map((r) => r.submission_id)).toEqual(["a", "b"]);
  });
});

describe("creatorGrade", () => {
  it("averages only that creator's videos on that platform", () => {
    const all = [g({}), g({ submission_id: "b", score: 5, graded_at: "2026-01-02T00:00:00Z" }), g({ submission_id: "c", score: 7 }), g({ submission_id: "d", score: 1, member_id: "m2" }), g({ submission_id: "e", score: 1, source: "kora" })];
    expect(creatorGrade("trybe", "m1", all)).toMatchObject({ average: 6.7, count: 3, latest: { submission_id: "b" } });
    expect(creatorGrade("trybe", "nobody", all)).toBeNull();
  });
});

it("leaves out parts that weren't scored", () => {
  expect(partsLine({ natural: null, voice: null, hook: 7, picture: 8, text: 5 })).toBe("Opening 7, Picture 8, Text 5");
});

describe("whose rating a save changes", () => {
  it("only a campaign manager writes the manager's", () => {
    expect(raterFor("manager")).toBe("manager");
    for (const r of ["admin", "user", undefined, null]) expect(raterFor(r)).toBe("dan");
  });
  it("comes from the session, never from the request body", () => {
    const route = readFileSync("src/app/api/creator-ratings/route.ts", "utf8");
    expect(route).toContain("saveMark(raterFor(requestAccount(req)?.role), b.source");
    expect(route).not.toMatch(/b\.(rater|me|who)\b/);
  });
  it("AI grades stay out of everything that decides or sends", () => {
    for (const f of ["src/lib/creator-review-db.ts", "src/app/api/creator-submissions/route.ts", "src/lib/creator-needs-db.ts"]) expect(readFileSync(f, "utf8")).not.toMatch(/ai_grades|listAiGrades/);
  });
});

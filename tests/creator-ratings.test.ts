import { describe, expect, it } from "vitest";
import { bestFirst, parseMarkPatch } from "@/lib/creator-ratings";

describe("parseMarkPatch", () => {
  it("only changes the keys sent, so a rating never blanks the note", () => {
    expect(parseMarkPatch({ rating: 8 })).toEqual({ patch: { rating: 8 } });
    expect(parseMarkPatch({ note: "  great hooks " })).toEqual({ patch: { note: "great hooks" } });
    expect(parseMarkPatch({ rating: null, note: "" })).toEqual({ patch: { rating: null, note: null } });
  });
  it("refuses ratings outside 1 to 10 and empty bodies", () => {
    expect(parseMarkPatch({ rating: 11 })).toHaveProperty("error");
    expect(parseMarkPatch({ rating: 7.5 })).toHaveProperty("error");
    expect(parseMarkPatch({ rating: "9" })).toHaveProperty("error");
    expect(parseMarkPatch({})).toHaveProperty("error");
  });
});

describe("bestFirst", () => {
  it("puts the best rated first and keeps the rest in their order", () => {
    const rows = [{ n: "a", r: null }, { n: "b", r: 6 }, { n: "c", r: 9 }, { n: "d", r: null }, { n: "e", r: 6 }];
    expect(bestFirst(rows, (x) => x.r).map((x) => x.n)).toEqual(["c", "b", "e", "a", "d"]);
  });
});

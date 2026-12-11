import { describe, expect, it } from "vitest";
import { cleanQuery, suggestNames } from "@/lib/brief-names";

describe("cleanQuery", () => {
  it("needs 4 letters", () => {
    expect(cleanQuery("Jes")).toBeNull();
    expect(cleanQuery(" Jess ")).toBe("jess");
    expect(cleanQuery("Ann L")).toBe("ann l");
  });
});

describe("suggestNames", () => {
  const names = ["Jessica L. Graham", "Jesse Ortiz", "Ann Jessup", "Bea Marsh", "jessica l. graham", "Zoe Jess-Park"];
  it("puts whole-name starts first, then a later word, and drops duplicates", () => {
    expect(suggestNames(names, "jess")).toEqual(["Jesse Ortiz", "Jessica L. Graham", "Ann Jessup", "Zoe Jess-Park"]);
  });
  it("matches across words and ignores accents", () => {
    expect(suggestNames(["Renée Moss"], "renee m")).toEqual(["Renée Moss"]);
    expect(suggestNames(names, "marsh")).toEqual(["Bea Marsh"]);
  });
  it("gives at most 5", () => {
    expect(suggestNames(Array.from({ length: 9 }, (_, i) => `Jessa ${i}`), "jessa")).toHaveLength(5);
  });
});

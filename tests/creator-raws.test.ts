import { describe, expect, it } from "vitest";
import { parseFolder, rawsFor, type DriveFolder } from "@/lib/creator-raws";

const now = Date.parse("2026-12-10T20:00:00Z");
const F = (folder_name: string, file_count = 2, latest_at: string | null = "2026-12-09T10:00:00Z"): DriveFolder =>
  ({ folder_id: "f-" + folder_name.replace(/\W/g, ""), folder_name, file_count, latest_at, checked_at: "2026-12-10T19:30:00Z" });
const S = (creator_name: string, source: "trybe" | "sideshift" | "kora" = "trybe", team: "paid" | "ugc" = "paid") => ({ creator_name, source, team });
const ok = "2026-12-10T19:30:00Z";

describe("parseFolder", () => {
  it("reads the name and platform, and skips test folders", () => {
    expect(parseFolder("Ann Lee (SideShift)")).toEqual({ name: "Ann Lee", source: "sideshift" });
    expect(parseFolder("Ann Lee (Test)")).toBeNull();
    expect(parseFolder("Loose files")).toBeNull();
  });
});

describe("rawsFor", () => {
  const folders = [F("Ann Lee (Trybe)", 3), F("ann  lee (Trybe)", 1, "2026-12-10T08:00:00Z"), F("Bea Marsh (SideShift)"), F("Cara Jo Moss (Trybe)", 6), F("Dee Park (Test)")];
  it("finds a folder whatever the capitals and spacing, and adds up two of them", () => {
    expect(rawsFor(S("Ann Lee"), folders, ok, now)).toMatchObject({ state: "found", files: 4, latest: "2026-12-10T08:00:00Z" });
  });
  it("only matches folders from the same platform", () => {
    expect(rawsFor(S("Bea Marsh", "trybe"), folders, ok, now)).toEqual({ state: "none" });
    expect(rawsFor(S("Bea Marsh", "sideshift"), folders, ok, now)).toMatchObject({ state: "found", files: 2 });
  });
  it("says no match, with the closest folder, when the typed name differs", () => {
    expect(rawsFor(S("Caroline Moss"), folders, ok, now)).toMatchObject({ state: "nomatch", closest: "Cara Jo Moss (Trybe)", files: 6 });
  });
  it("says no raws only when nothing is close, and never for test folders", () => {
    expect(rawsFor(S("Eve Quinn"), folders, ok, now)).toEqual({ state: "none" });
    expect(rawsFor(S("Dee Park"), folders, ok, now)).toEqual({ state: "none" });
  });
  it("keeps showing raws it already found when the read is old", () => {
    expect(rawsFor(S("Ann Lee"), folders, "2026-12-10T10:00:00Z", now)).toMatchObject({ state: "found", files: 4 });
  });
  it("says not checked when the read is missing or old, and shows nothing for UGC", () => {
    expect(rawsFor(S("Ann Lee"), null, null, now)).toEqual({ state: "unchecked" });
    expect(rawsFor(S("Eve Quinn"), folders, "2026-12-10T10:00:00Z", now)).toEqual({ state: "unchecked" });
    expect(rawsFor(S("Caroline Moss"), folders, "2026-12-10T10:00:00Z", now)).toEqual({ state: "unchecked" });
    expect(rawsFor(S("Ann Lee", "trybe", "ugc"), folders, ok, now)).toBeNull();
  });
});

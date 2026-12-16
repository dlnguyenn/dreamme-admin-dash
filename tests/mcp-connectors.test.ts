import { describe, expect, it } from "vitest";
import { dadTools } from "@/lib/dad-mcp/tools";
import { LOOKUP_GROUPS, lookupGroups } from "@/lib/dad-mcp/groups";
import { isOwnerEmail, isTrustedReturn, wantsDadMcp } from "@/lib/dad-mcp-access";
import { DIRECTORY, filterDirectory } from "@/lib/mcp-directory";

describe("lookup groups", () => {
  const names = dadTools("owner").map((t) => t.name);
  it("puts every lookup in exactly one group", () => {
    expect(LOOKUP_GROUPS.flatMap((g) => g.tools).sort()).toEqual([...names].sort());
  });
  it("still shows a lookup nobody has grouped", () => {
    expect(lookupGroups([...names, "brand_new"]).at(-1)).toMatchObject({ title: "Other", covers: "brand new" });
  });
});

describe("connector list", () => {
  it("has one row per name and no emails, links or ids (this repo is public)", () => {
    expect(new Set(DIRECTORY.map((r) => r.name)).size).toBe(DIRECTORY.length);
    expect(JSON.stringify(DIRECTORY)).not.toMatch(/@|https?:|[0-9a-f]{8}-|\\\\/i);
  });
  it("filters by words and by what it can do", () => {
    expect(filterDirectory(DIRECTORY, "email send", "all").map((r) => r.name)).toContain("Gmail");
    expect(filterDirectory(DIRECTORY, "", "read").every((r) => r.access === "read")).toBe(true);
    expect(filterDirectory(DIRECTORY, "zzz", "all")).toEqual([]);
  });
});

describe("who and where a connection may go", () => {
  const env = { DAD_ADMIN_EMAILS: "owner@example.test,mate@example.test", DAD_OWNER_EMAILS: "Owner@example.test,gone@example.test" };
  it("needs both the owner list and the admin list to read private pages", () => {
    expect(isOwnerEmail("OWNER@example.test", env)).toBe(true);
    expect(isOwnerEmail("mate@example.test", env)).toBe(false);
    expect(isOwnerEmail("gone@example.test", env)).toBe(false);
    expect(isOwnerEmail("owner@example.test", { DAD_ADMIN_EMAILS: env.DAD_ADMIN_EMAILS })).toBe(false);
  });
  it("only returns to Claude or this computer", () => {
    for (const ok of ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/x", "http://localhost:3118/callback", "http://127.0.0.1:9/x"]) expect(isTrustedReturn(ok)).toBe(true);
    for (const bad of ["https://claude.ai.evil.test/x", "http://claude.ai/x", "https://claude.ai:8443/x", "https://claude.ai@evil.test/x", "https://localhost/x", "javascript:alert(1)", "nope"]) expect(isTrustedReturn(bad)).toBe(false);
  });
  it("keeps the DAD and the image server apart", () => {
    const o = "https://dad.example.test";
    expect(wantsDadMcp({ resource: `${o}/api/dad-mcp/mcp/` }, o)).toBe(true);
    expect(wantsDadMcp({ resource: `${o}/api/mcp/image`, scope: "dad.read" }, o)).toBe(false);
    expect(wantsDadMcp({ scope: "mcp dad.read" }, o)).toBe(true);
    expect(wantsDadMcp({ scope: "mcp" }, o)).toBe(false);
  });
});

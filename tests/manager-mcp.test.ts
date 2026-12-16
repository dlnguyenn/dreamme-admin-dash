import { afterEach, describe, expect, it, vi } from "vitest";
import { checkConnectAuth } from "@/lib/auth-ingest";
import { levelFor } from "@/lib/dad-mcp-access";
import { lookupGroups } from "@/lib/dad-mcp/groups";
import { MANAGER_TOOLS, managerTools, pickAdFields } from "@/lib/dad-mcp/manager-tools";
import { dadTools, instructionsFor, type DadTool } from "@/lib/dad-mcp/tools";
import { SESSION_COOKIE, newGoogleSession, signToken } from "@/lib/dad-session";
import { buildIndex } from "../scripts/vault-index.mjs";
import { CUT_NOTE, managerText, parseManagerList } from "../scripts/vault-manager.mjs";

afterEach(() => vi.unstubAllEnvs());

const ENV = { DAD_ADMIN_EMAILS: "admin@example.test,owner@example.test", DAD_OWNER_EMAILS: "owner@example.test,manager@example.test", DAD_MANAGER_EMAILS: "manager@example.test", DAD_VIEWER_EMAILS: "viewer@example.test" };

describe("what a campaign manager's Claude gets", () => {
  it("goes by role, and the owner list alone never lifts a manager", () => {
    expect(levelFor("owner@example.test", ENV)).toBe("owner");
    expect(levelFor("admin@example.test", ENV)).toBe("admin");
    expect(levelFor("manager@example.test", ENV)).toBe("manager");
    expect(levelFor("viewer@example.test", ENV)).toBeNull();
    expect(levelFor("stranger@example.test", ENV)).toBeNull();
  });

  it("is exactly the allowed lookups, all of which exist", () => {
    expect(dadTools("manager").map((t) => t.name).sort()).toEqual([...MANAGER_TOOLS].sort());
    for (const n of ["overview_numbers", "rc_snapshot", "blended_efficiency", "payback_ltv", "retention_cohorts", "alerts_digest", "skan_health", "research_reports", "organic_pipeline_videos", "week_over_week", "daily_series"]) expect(MANAGER_TOOLS).not.toContain(n);
  });

  it("names no lookup the connection doesn't have", () => {
    const hidden = dadTools("owner").map((t) => t.name).filter((n) => !MANAGER_TOOLS.includes(n));
    const said = [instructionsFor("manager"), ...dadTools("manager").map((t) => t.description), JSON.stringify(lookupGroups([...MANAGER_TOOLS], true).map((g) => g.covers))].join(" ");
    for (const n of hidden) expect(said).not.toContain(n);
  });

  it("returns ads one by one, with listed fields only", async () => {
    const asked: unknown[] = [];
    const fake = (name: string, rows: string): DadTool => ({
      name, description: "", shape: { days: {}, level: {}, group_by: {} } as never,
      run: async (i: Record<string, unknown>) => (asked.push(i), { [rows]: [{ ad_id: "1", spend: 5, campaign_name: "x", trials: 9, installs: 9 }], account_median: 3, total: 4 }),
    });
    const tools = managerTools([fake("ad_performance", "rows"), fake("creative_attention", "rows"), fake("creative_tags", "ads"), fake("fatigue_check", "fatiguing"), fake("overview_numbers", "rows")]);
    expect(tools).toHaveLength(4);
    for (const t of tools) expect(await t.run({ level: "campaign", group_by: "theme" })).toEqual({ ads: [{ ad_id: "1", spend: 5 }] });
    expect(asked[0]).toMatchObject({ level: "ad" });
    expect(asked[2]).toMatchObject({ group_by: "none" });
    expect(Object.keys(tools[0].shape)).not.toContain("level");
    expect(pickAdFields(undefined)).toEqual([]);
  });

  it("lets admins and managers into the tab's route, nobody else", () => {
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
    vi.stubEnv("DAD_SESSION_SECRET", "test-secret");
    const as = (who: string) => new Request("https://dash.example.test/api/mcp-connections", { headers: { cookie: `${SESSION_COOKIE}=${encodeURIComponent(signToken(newGoogleSession(`${who}@example.test`), "test-secret"))}` } });
    expect(["admin", "manager", "viewer", "stranger"].map((w) => checkConnectAuth(as(w)))).toEqual([true, true, false, false]);
  });
});

const LONG = "Open on the face, say one thing the viewer already feels, then show the phone. ".repeat(4);
const cut = (body: string, cuts: RegExp[] = [], only: string[] | null = null) => managerText(`---\nnote: front matter\n---\n# Page\n\n${LONG}\n\n${body}`, "Page", new Set(["open-page"]), cuts, only) as string | null;

describe("the manager's version of a vault page", () => {
  it("cuts whole passages, not words", () => {
    for (const bad of ["We made $12 that day.", "MRR went up.", "We have 900 paying customers.", "About 40 trials came in.", "Ask support ticket 9.", "Mail a@example.test", "Set MY_SECRET_NAME first.", "She signed a contract.", "Saved in C:\\Users\\x", "About 9k users answered.", "They convert at 9%.", "Read the `some_table` table.", "Run build.py first.", "The widget is not built."]) {
      const t = cut(`Fine line.\n\n- ${bad}\n  and the rest of it\n\nLast line.`)!;
      expect(t).toContain(CUT_NOTE);
      expect(t).not.toContain("and the rest of it");
      expect(t).not.toContain("front matter");
      expect(t).toContain("Last line.");
    }
  });
  it("cuts a whole section when its heading is confidential, and a whole table when its header is", () => {
    const t = cut("## Revenue\n\nUp a lot.\n\n### Detail\n\nMore.\n\n## Hooks\n\nKeep me.\n\n| Ad | Spend |\n|---|---|\n| one | 55 |")!;
    expect(t).not.toMatch(/Up a lot|More\.|55/);
    expect(t).toContain("Keep me.");
  });
  it("hides the names of pages that aren't listed", () => {
    const t = cut("See [[open-page]] and [[secret-plan|the plan]] and wiki/secret-plan.md.")!;
    expect(t).toContain("[[open-page]]");
    expect(t).not.toMatch(/secret-plan|the plan/);
  });
  it("drops where a fact was found in the code but keeps the fact", () => {
    const t = cut("- **Scan** - grades a meal. Free. Source: components/Scan.tsx, lib/a.ts")!;
    expect(t).toContain("grades a meal. Free.");
    expect(t).not.toMatch(/Source|tsx/);
  });
  it("cuts what hangs under a cut point, and leaves ordinary script lines alone", () => {
    const t = cut("- The budget:\n  - it doubled\n    - twice\n- Kept point\n  - kept detail\n\nAn app where GLP-1 users vote. I spent two years guessing. My secret for shot day.")!;
    expect(t).not.toMatch(/doubled|twice/);
    expect(t).toContain("kept detail");
    expect(t).toContain("My secret for shot day.");
    expect(cut("We have 70k GLP-1 users.")).toContain(CUT_NOTE);
  });
  it("cuts the private names on the list", () => {
    expect(cut("Jane Roe said so.", parseManagerList("cut: Jane Roe").cuts)).not.toContain("Jane");
  });
  it("keeps only the named sections, and holds the page back if one is missing", () => {
    const body = `## Rules\n\n${LONG}\n\n### Sub\n\nKept.\n\n## Log\n\nHidden.`;
    const t = cut(body, [], ["Rules"])!;
    expect(t).toContain("Kept.");
    expect(t).not.toContain("Hidden.");
    expect(cut(body, [], ["Rules", "Gone"])).toBeNull();
  });
  it("holds back a page with a confidential title or almost nothing left", () => {
    expect(managerText(LONG, "Our revenue", new Set(), [])).toBeNull();
    expect(managerText("# Page\n\nShort.", "Page", new Set(), [])).toBeNull();
  });
  it("refuses a list line it can't read", () => {
    for (const bad of ["wiki/../x.md", "raw-sources/x.md", "wiki/x", "wiki/a.md\nwiki/a.md"]) expect(() => parseManagerList(bad)).toThrow();
  });
  it("gives nothing without a list, and never a private page even when listed", () => {
    const files = { "wiki/a.md": `# A\n\n${LONG}`, "wiki/b.md": `# B\n\n${LONG}`, "wiki/p.md": `---\nprivate: true\n---\n# P\n\n${LONG}` } as Record<string, string>;
    const run = (list: string) => {
      const { out, heldBack } = buildIndex(Object.keys(files), (f: string) => files[f], (f: string) => files[f].length, [], parseManagerList(list) as never);
      return { pages: out.filter((o: { file: { manager: boolean } }) => o.file.manager).map((o: { file: { path: string } }) => o.file.path), withText: out.filter((o: { chunks: { audience: string }[] }) => o.chunks.some((c) => c.audience === "manager")).length, heldBack };
    };
    expect(run("")).toEqual({ pages: [], withText: 0, heldBack: [] });
    expect(run("wiki/a.md\nwiki/p.md")).toEqual({ pages: ["wiki/a.md"], withText: 1, heldBack: ["wiki/p.md"] });
  });
});

describe("the manager's ad lookups on the real tools", () => {
  it("find their rows, and drop totals and campaign names", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "k");
    vi.stubEnv("DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY", "k");
    const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    // Made-up numbers: hook and CTR halve in the last week, so the ad also counts as tired.
    const ads = Array.from({ length: 14 }, (_, i) => ({ ad_id: "ad1", ad_name: "Fish one", adset_name: "SET-X", campaign_name: "CAMP-X", effective_status: "ACTIVE", video_id: "v", date: day(i), spend: 10, impressions: 1000, clicks: i < 7 ? 5 : 20, installs: 2, trial_starts: 1, purchases: 1, video_3sec_views: i < 7 ? 100 : 400, video_thruplays: 50, headline: "Head", message: "Body" }));
    const tags = [{ ad_id: "ad1", visual_format: "talking head", messaging_theme: "pet", audience: "new", hook_type: "story" }];
    vi.stubGlobal("fetch", async (u: string | URL) => Response.json(String(u).includes("ad_creative_tags") ? tags : String(u).includes("ad_insights_daily") ? ads : []));
    const { dadTools: fresh } = await import("@/lib/dad-mcp/tools");
    for (const name of ["ad_performance", "creative_attention", "creative_tags", "fatigue_check"]) {
      const r = (await fresh("manager").find((t) => t.name === name)!.run({ include_text: true, level: "campaign", group_by: "audience" })) as { ads: Record<string, unknown>[] };
      expect(r.ads, name).toHaveLength(1);
      expect(r.ads[0], name).toMatchObject({ ad_id: "ad1", ad_name: "Fish one" });
      if (name !== "creative_tags") expect(r.ads[0].hook_rate_pct, name).toBeGreaterThan(0);
      expect(JSON.stringify(r), name).not.toMatch(/CAMP-X|SET-X|trial_starts|installs|purchases|impressions|checked_active/);
    }
    vi.unstubAllGlobals();
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CREATOR_TRIAL_OFFERS, REAL_TRIAL_FILTER } from "@/lib/creator-trials";

describe("creator trials", () => {
  it("keeps rows with no environment or offer code", () => {
    expect(decodeURIComponent(REAL_TRIAL_FILTER)).toBe(
      'and=(or(environment.is.null,environment.neq.SANDBOX),or(offer_code.is.null,offer_code.not.in.("Creators 1 month free","UGC Creators")))',
    );
  });

  it("lists the same offers as the rc_trial_starts_daily view", () => {
    const sql = readFileSync("supabase/migrations/0179_trial_starts_skip_creators.sql", "utf8");
    const list = sql.match(/coalesce\(offer_code, ''\) not in \(([^)]*)\)/)?.[1] ?? "";
    expect(list.split(",").map((s) => s.trim().replace(/^'|'$/g, ""))).toEqual([...CREATOR_TRIAL_OFFERS]);
  });

  it("is used by both direct reads behind the Overview", () => {
    for (const f of ["src/lib/overview.ts", "src/lib/trial-insights-data.ts"]) {
      expect(readFileSync(f, "utf8")).toContain("${REAL_TRIAL_FILTER}");
    }
  });
});

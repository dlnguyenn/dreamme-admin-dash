/**
 * The DAD MCP's lookups in plain words, for the MCP connectors tab. Every tool in dadTools() belongs
 * to one group (tests/mcp-connectors.test.ts). Examples are made up: this repo is public.
 */
export interface LookupGroup {
  title: string;
  covers: string;
  ask: string;
  tools: string[];
}

export const LOOKUP_GROUPS: LookupGroup[] = [
  {
    title: "The vault",
    covers: "The wiki, the log and all the research behind it",
    ask: "What have we decided about text on videos?",
    tools: ["knowledge_search", "knowledge_page", "knowledge_list"],
  },
  {
    title: "Our numbers",
    covers: "Trials, revenue, subscribers, payback, retention and alerts",
    ask: "How did trials do yesterday?",
    tools: ["overview_numbers", "rc_snapshot", "blended_efficiency", "payback_ltv", "retention_cohorts", "alerts_digest", "skan_health"],
  },
  {
    title: "Our ads",
    covers: "Results, tired ads, what is in each ad, and the video library",
    ask: "Which ads are getting tired?",
    tools: ["ad_performance", "week_over_week", "daily_series", "creative_attention", "creative_tags", "fatigue_check", "video_database"],
  },
  {
    title: "Competitors",
    covers: "Their live ads, which formats work, and what changed today",
    ask: "What did competitors launch this week?",
    tools: ["competitor_brands", "competitor_search_ads", "competitor_ad_detail", "competitor_format_results", "competitor_daily_notice"],
  },
  {
    title: "Creators and our own posts",
    covers: "Who is waiting on us, and the drafts in the Organic Pipeline",
    ask: "Which creators need me?",
    tools: ["creators_needs_me", "organic_pipeline_videos"],
  },
  {
    title: "Research",
    covers: "Saved research reports and what is going viral for other apps",
    ask: "What app videos are taking off?",
    tools: ["research_reports", "viral_app_inspo"],
  },
];

/** What a group covers for a campaign manager, where that is less than an admin gets. */
const MANAGER_COVERS: Record<string, string> = {
  "The vault": "Our guides to hooks, scripts, copy, text on videos and ad rules",
  "Our ads": "Results ad by ad, tired ads, what is in each ad, and the video library",
  "Creators and our own posts": "Who is waiting on us",
  Research: "What is going viral for other apps",
};

/** The groups this server really offers. A lookup nobody has grouped yet still shows, under Other. */
export function lookupGroups(tools: string[], manager = false): LookupGroup[] {
  const known = new Set(LOOKUP_GROUPS.flatMap((g) => g.tools));
  const other = tools.filter((t) => !known.has(t));
  const live = LOOKUP_GROUPS.filter((g) => g.tools.some((t) => tools.includes(t))).map((g) => (manager && MANAGER_COVERS[g.title] ? { ...g, title: g.title === "Creators and our own posts" ? "Creators" : g.title, covers: MANAGER_COVERS[g.title] } : g));
  return other.length ? [...live, { title: "Other", covers: other.map((t) => t.replace(/_/g, " ")).join(", "), ask: "", tools: other }] : live;
}

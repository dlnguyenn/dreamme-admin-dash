/** Everything "Who needs me" reads. Server only: private messages. */
import { listInboxChecks } from "./creator-inbox-db";
import { listMarks } from "./creator-ratings-db";
import { listSubmissions } from "./creator-review-db";
import { listTeam, listTeamChecks } from "./creator-team-db";
import { creatorNeeds, needsFreshness, NOT_COVERED, type NeedRow, type NeedThread, type PipelineRow, type SourceFreshness } from "./creator-needs";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE_ROLE =
  (process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY) ?? "";

/** Every row. PostgREST stops at 1000 a call, and a cut-off list would hide people without saying so. */
async function all<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}&limit=1000&offset=${out.length}`, {
      headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}` },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Supabase ${res.status} (${path.split("?")[0]}): ${(await res.text()).slice(0, 200)}`);
    const page = (await res.json()) as T[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

const LABEL: Record<string, string> = { sideshift: "SideShift", trybe: "Trybe", kora: "Kora" };

export interface NeedsPayload {
  as_of: string;
  rows: NeedRow[];
  freshness: SourceFreshness[];
  not_covered: string[];
}

export async function loadCreatorNeeds(now = Date.now()): Promise<NeedsPayload> {
  const [threads, subs, members, marks, pipeline, inboxChecks, teamChecks] = await Promise.all([
    all<NeedThread>("creator_inbox_threads?select=*&order=source,thread_id"),
    listSubmissions(now),
    listTeam(),
    listMarks(),
    all<PipelineRow>("creative_creators?select=id,track,stage&source=in.(sideshift,trybe,kora)&order=id"),
    listInboxChecks(),
    listTeamChecks(),
  ]);
  return {
    as_of: new Date(now).toISOString(),
    rows: creatorNeeds({ threads, subs, members, marks, pipeline }, now),
    freshness: needsFreshness(inboxChecks, teamChecks, subs, now, (s) => LABEL[s] ?? s),
    not_covered: NOT_COVERED,
  };
}

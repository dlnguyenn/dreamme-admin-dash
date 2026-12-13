/**
 * Reads for Overview > What changed (src/lib/overview-changes.ts shapes them).
 * Server only: uses the service role. Read-only: three selects, no writes.
 *
 *  - rc_trial_starts_daily (date, trial_starts): the strip's source
 *  - ad_insights_daily (date, spend): one row per ad per day, summed per date
 *  - experiment_log (id, title, kind, status, start_date, end_date)
 *
 * Each read fails on its own; the card shows what it got.
 */
import { sbAll, sbGet } from "@/lib/revenue-plan/db";
import { easternDate } from "@/lib/socialViews";
import {
  AVG_WINDOW,
  CHANGE_DAYS,
  addDays,
  buildChanges,
  type ChangesPayload,
  type ExperimentLogRow,
} from "@/lib/overview-changes";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function trialRows(since: string) {
  const path = `rc_trial_starts_daily?select=date,trial_starts&date=gte.${since}&order=date.asc&limit=200`;
  // Same one retry on a statement timeout as fetchTrialStarts in overview.ts.
  try {
    return await sbGet<{ date: string; trial_starts: number }[]>("internal", path);
  } catch (e) {
    if (!/57014|statement timeout/.test(msg(e))) throw e;
    return sbGet<{ date: string; trial_starts: number }[]>("internal", path);
  }
}

export async function loadOverviewChanges(now = new Date()): Promise<ChangesPayload> {
  const today = easternDate(now);
  const since = addDays(today, -(CHANGE_DAYS + AVG_WINDOW - 1));
  const errors: string[] = [];
  const settle = <T>(name: string, p: Promise<T>) =>
    p.catch((e: unknown) => {
      errors.push(`${name}: ${msg(e)}`);
      return null;
    });

  const [trials, spend, log] = await Promise.all([
    settle("trial starts", trialRows(since)),
    // Paged with a stable order: a short read would look like missing days.
    settle(
      "ad spend",
      sbAll<{ date: string; spend: number | null }>(
        "internal",
        `ad_insights_daily?select=date,spend&date=gte.${since}&date=lt.${today}&order=date.asc,ad_id.asc`,
      ),
    ),
    settle(
      "experiment log",
      sbGet<ExperimentLogRow[]>(
        "internal",
        "experiment_log?select=id,title,kind,status,start_date,end_date&limit=1000",
      ),
    ),
  ]);

  return buildChanges({ now, today, trialRows: trials, spendRows: spend, logRows: log, errors });
}

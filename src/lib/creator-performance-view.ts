/**
 * Creator Performance page: what /api/creator-performance returns and the
 * small pure helpers the page draws with. Pure, so they are tested.
 */
import type { CreatorPerformancePayload } from "@/lib/creator-performance-data";
import type { TrackerWindow } from "@/lib/creator-tracker";
import type { Submission } from "@/lib/creator-review";

/** An ad video waiting in Creators > To review, as much as the page lists. */
export type QueueItem = Pick<Submission, "source" | "submission_id" | "creator_name" | "campaign" | "version" | "submitted_at" | "poster_url">;

export interface CreatorPerformanceView extends CreatorPerformancePayload {
  /** The Overview Creators card's numbers; windows null when they could not be built. */
  tracker: { windows: Record<"d14" | "d30", TrackerWindow> | null; payoutsError: string | null; error: string | null };
  /** Creators > To review, oldest first. */
  queue: { items: QueueItem[]; error: string | null };
}

const DAY = 86_400_000;
const fmtDay = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "Nov 27 – Dec 10": the days a window covers, today included. */
export function windowRange(now: number, days: number): string {
  return `${fmtDay(now - (days - 1) * DAY)} – ${fmtDay(now)}`;
}

/**
 * A round top for a chart axis and the gridlines under it: 1, 2 or 5 times a
 * power of ten, at or above the highest value. Never below `floor`, so a
 * week of single digits does not draw a scale that reads like a spike.
 */
export function axisTicks(max: number, count = 3, floor = 10): number[] {
  const target = Math.max(floor, max);
  const raw = target / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  const top = Math.ceil(target / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v));
  return ticks;
}

/** "2h ago", "3d ago": how long an ad video has waited. */
export function waited(iso: string | null, now: number): string {
  if (!iso) return "";
  const h = Math.max(0, Math.floor((now - Date.parse(iso)) / 3_600_000));
  if (h < 1) return "just now";
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

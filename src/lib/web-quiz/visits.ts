/**
 * Web quiz visits (dreamme.life/start), one row per visit in the consumer table
 * web_quiz_visits. No names, emails, answers or buyer ids are in it. Screens
 * that only some answers show are counted with the screen before them, so a
 * path never shows an answer.
 */
export const STEPS = [
  { id: "start", label: "First question" },
  { id: "hardest", label: "What's hardest" },
  { id: "severity", label: "How much it bothers them" },
  { id: "echo", label: "Sushi answers the worry" },
  { id: "timing", label: "When they start" },
  { id: "ready", label: "Ready screen" },
  { id: "gender", label: "Gender" },
  { id: "birth", label: "Birth year" },
  { id: "height", label: "Height" },
  { id: "weight", label: "Weight" },
  { id: "goal", label: "Goal and pace" },
  { id: "thanks", label: "Thanks for the numbers" },
  { id: "medication", label: "Medication and schedule" },
  { id: "remind", label: "Reminders" },
  { id: "worries", label: "Side effect worries" },
  { id: "pattern", label: "Patterns screen" },
  { id: "fishname", label: "Name the fish" },
  { id: "yourname", label: "Their name" },
  { id: "feat_sushi", label: "Meet Sushi" },
  { id: "activity", label: "Activity" },
  { id: "meals", label: "Meals a day" },
  { id: "protein", label: "Protein goal" },
  { id: "proteinday", label: "Protein day" },
  { id: "waternow", label: "Water now" },
  { id: "water", label: "Water goal" },
  { id: "motivations", label: "Motivations" },
  { id: "yourday", label: "A day with Sushi" },
  { id: "loading", label: "Building the plan" },
  { id: "email", label: "Email" },
  { id: "result", label: "Their plan" },
  { id: "review", label: "Reviews" },
  { id: "gift", label: "Gift" },
  { id: "gift_open", label: "Gift opened" },
  { id: "plans", label: "Price page" },
  { id: "checkout", label: "Payment page" },
  { id: "paid", label: "Paid" },
] as const;

export type StepId = (typeof STEPS)[number]["id"];
const INDEX = new Map<string, number>(STEPS.map((s, i) => [s.id, i]));
export const stepIndex = (id: string) => INDEX.get(id) ?? -1;
export const stepLabel = (id: string) => STEPS[stepIndex(id)]?.label ?? id;

export interface VisitRow {
  no: number;
  started_at: string;
  seen_at: string;
  ad_id: string | null;
  device: string;
  app: string;
  plan: string | null;
  path: [string, number][];
}
export interface Visit extends VisitRow {
  ad_name: string | null;
}

/** Nothing heard for this long means they left. The page reports on each new screen and when it is hidden or closed. */
export const STILL_THERE_MS = 2 * 60_000;

export type Outcome = "paid" | "here" | "left";
export function outcome(v: VisitRow, now: number): Outcome {
  if (v.path.some(([id]) => id === "paid")) return "paid";
  return now - Date.parse(v.seen_at) < STILL_THERE_MS ? "here" : "left";
}

export const lastStep = (v: VisitRow) => v.path[v.path.length - 1]?.[0] ?? "start";
export const furthest = (v: VisitRow) => Math.max(0, ...v.path.map(([id]) => stepIndex(id)));
export const reached = (v: VisitRow, id: StepId) => v.path.some(([s]) => s === id);
export const totalMs = (v: VisitRow) => v.path.reduce((a, [, ms]) => a + ms, 0);

export interface StepStat {
  id: StepId;
  label: string;
  reached: number;
  left: number;
  /** Middle time on this screen, all stays in one visit added up. Null when nobody has finished with it. */
  medianMs: number | null;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function stepStats(visits: VisitRow[], now: number): StepStat[] {
  const by = STEPS.map((s) => ({ id: s.id, label: s.label, reached: 0, left: 0, times: [] as number[] }));
  for (const v of visits) {
    const o = outcome(v, now);
    const sums = new Map<number, number>();
    for (const [id, ms] of v.path) {
      const i = stepIndex(id);
      if (i >= 0) sums.set(i, (sums.get(i) ?? 0) + ms);
    }
    const end = stepIndex(lastStep(v));
    for (const [i, ms] of sums) {
      by[i].reached++;
      if (!(o === "here" && i === end)) by[i].times.push(ms);
    }
    if (o === "left" && end >= 0) by[end].left++;
  }
  return by.map(({ times, ...s }) => ({ ...s, medianMs: median(times) }));
}

/** The screen most people leave from. A tie goes to the earlier one; null when nobody has left. */
export function worstStep(stats: StepStat[]): StepStat | null {
  return stats.reduce<StepStat | null>((w, s) => (s.left > (w?.left ?? 0) ? s : w), null);
}

/** "9 sec", "1 min 5 sec", "12 min". */
export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} sec`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} min ${s % 60} sec` : `${m} min`;
}

/** Slow: three times longer than most people take on that screen, and at least 20 seconds. */
export const isSlow = (ms: number, typicalMs: number | null | undefined) => ms >= 20_000 && !!typicalMs && ms >= 3 * typicalMs;

/** The one-line answer at the top of the page. */
export function finding(visits: VisitRow[], stats: StepStat[], now: number): string {
  const n = visits.length;
  const people = (k: number) => (k === 1 ? "1 visitor" : `${k} visitors`);
  if (!n) return "No visitors match these filters";
  const ranked = stats.filter((s) => s.left > 0).sort((a, b) => b.left - a.left);
  const [a, b] = ranked;
  if (!a) {
    const paid = visits.filter((v) => outcome(v, now) === "paid").length;
    if (paid === n) return n === 1 ? "This visitor paid" : `All ${n} of these visitors paid`;
    return `Nobody has left yet out of ${people(n)}`;
  }
  if (b && b.left === a.left) return `No one screen stands out. The most any screen lost is ${a.left} of ${people(n)}`;
  const part = (s: StepStat) => (s.reached === n ? `${s.left} of ${n} left there` : `${s.left} of the ${s.reached} who got there`);
  return `The biggest drop is at ${a.label} (${part(a)})${b && b.left >= 2 ? `, then ${b.label} (${part(b)})` : ""}`;
}

/** Path entries with "went back" marked: an entry earlier in the quiz than the one before it. */
export function timeline(v: VisitRow): { id: string; label: string; ms: number; back: boolean }[] {
  return v.path.map(([id, ms], i) => ({ id, label: stepLabel(id), ms, back: i > 0 && stepIndex(id) < stepIndex(v.path[i - 1][0]) }));
}

/**
 * The AI's grade (1 to 10) on each video a creator sent, and the creator's grade: the average of their videos.
 * Written by grade_videos.py on the PC (creator_ai_grades, migration 0171) before Dan watches. Advice only:
 * it never decides or sends anything, and it reorders To review only when Dan picks "Best grade first".
 * Pure helpers shared by the page and tests.
 */
import type { Submission } from "./creator-review";

export const GRADE_PARTS = [["hook", "Opening"], ["payoff", "App answers it"], ["natural", "Natural"], ["voice", "Voice"], ["picture", "Picture"], ["text", "Text"]] as const;
export type GradePart = (typeof GRADE_PARTS)[number][0];

export interface AiGrade {
  source: string;
  submission_id: string;
  version: number;
  member_id: string;
  score: number;
  why: string;
  fixes: string[];
  parts: Partial<Record<GradePart, number | null>> & { app_at?: number | null };
  /** Rubric 2 on: what stops it running as it is. Empty when nothing does, or on a rubric 1 grade. */
  blockers?: string[];
  rubric?: number;
  graded_at: string;
}

export const BLOCKER_LABEL: Record<string, string> = {
  bad_picture: "Bad picture", bad_sound: "Bad sound", no_captions: "No captions", text_over_face: "Text over the face",
  no_app: "App never shown", name_wrong: "Name wrong on screen",
};

const mean = (xs: (number | null | undefined)[]) => {
  const n = xs.filter((x): x is number => typeof x === "number");
  return n.length ? Math.round((n.reduce((a, b) => a + b, 0) / n.length) * 10) / 10 : null;
};
/** Will it work as an ad: the opening and whether the app answers it. Null on rubric 1 grades, which had no payoff. */
export const adPotential = (g: AiGrade) => (g.parts.payoff == null ? null : mean([g.parts.hook, g.parts.payoff]));
/** How they come across on camera. Null when nobody talks. */
export const creatorOnCamera = (g: AiGrade) => mean([g.parts.natural, g.parts.voice]);

type Graded = Pick<Submission, "source" | "submission_id" | "version" | "video_url" | "trimmed">;

/** The grade of the version on screen, or why there is none. An older version's grade is never shown as this one's. */
export function gradeOf(s: Graded, grades: AiGrade[]): { grade: AiGrade } | { none: string } {
  const g = grades.find((x) => x.source === s.source && x.submission_id === s.submission_id);
  if (g && g.version === (s.version ?? 1)) return { grade: g };
  if (!s.video_url) return { none: "Can't grade it: there is no copy of the video here." };
  if (s.trimmed) return { none: "Can't grade it: this copy is cut short." };
  return { none: g ? "New version, not graded yet." : "Not graded yet." };
}

/** Average over a creator's graded videos, to one decimal, and the most recently graded one. */
export function creatorGrade(source: string, memberId: string, grades: AiGrade[]): { average: number; count: number; latest: AiGrade } | null {
  const own = grades.filter((g) => g.source === source && g.member_id === memberId);
  if (!own.length) return null;
  const average = Math.round((own.reduce((n, g) => n + g.score, 0) / own.length) * 10) / 10;
  return { average, count: own.length, latest: own.reduce((a, b) => (b.graded_at > a.graded_at ? b : a)) };
}

export function partsLine(parts: AiGrade["parts"]): string {
  return GRADE_PARTS.filter(([k]) => parts[k] != null).map(([k, name]) => `${name} ${parts[k]}`).join(", ");
}

/** Best grade first, for clearing the strongest videos first. Ungraded videos go last; the given order breaks ties. */
export function byBestGrade<T extends Graded>(rows: T[], grades: AiGrade[]): T[] {
  const score = (s: T) => {
    const g = gradeOf(s, grades);
    return "grade" in g ? g.grade.score : -1;
  };
  return rows.map((s, i) => ({ s, i, n: score(s) })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => x.s);
}

"use client";

/**
 * Sidebar Creators tab (since Dec 10, 2026): the people making videos for us right now.
 *   To review: every video creators sent on Sideshift, Trybe and Kora, with Approve / Request changes / Reject.
 *   Needs edit: videos Dan marked "Needs edit", with his notes on what to change. They leave To review.
 *   Needs you: everyone waiting on us, for any reason, with their last message (CreatorNeeds).
 *   Team: who signed for paid ads or UGC, what they sent and who is waiting (moved here from the Creator Pipeline).
 * The Instagram + TikTok database that used to live here is now a view of the Creator Pipeline tab.
 */

import * as React from "react";
import { PageHeader } from "./Shell";
import { useToast } from "./ui";
import { Segmented } from "./porcelain";
import { CreatorCheckNow } from "./CreatorCheckNow";
import { CreatorNeeds, type ClearFn } from "./CreatorNeeds";
import { CreatorEdits, CreatorReview, type DecideFn, type TableFn } from "./CreatorReview";
import { CreatorTeam } from "./CreatorTeam";
import { Viewer } from "./CreatorViewer";
import { editQueue, reviewQueue, withDecisions, type Submission } from "@/lib/creator-review";
import type { AiGrade } from "@/lib/creator-ai-grades";
import { markKey, type CreatorMark, type Rater } from "@/lib/creator-ratings";
import { rawsFor, type DriveFolder } from "@/lib/creator-raws";
import type { MarkFor, Marks, SaveMark } from "./CreatorMark";
import { afterClear } from "@/lib/creator-needs";
import type { NeedsPayload } from "@/lib/creator-needs-db";
import type { CreatorsView } from "@/lib/creator-tabs";
import type { PipelineCreator } from "@/lib/creative-pipeline";
import type { TeamCheck, TeamMember } from "@/lib/creator-team";

async function getJson<T>(url: string, pick: (j: Record<string, unknown>) => T): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!j.ok) throw new Error(String(j.error ?? `HTTP ${res.status}`));
  return pick(j);
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function CreatorsTab({ initialView, onReviewCount }: { initialView?: CreatorsView | null; onReviewCount?: (n: number) => void }) {
  const [view, setView] = React.useState<string>(initialView ?? "review");
  const [now, setNow] = React.useState(() => Date.now());
  const [subs, setSubs] = React.useState<Submission[] | null>(null);
  const [subsError, setSubsError] = React.useState<string | null>(null);
  const [team, setTeam] = React.useState<{ members: TeamMember[]; checks: TeamCheck[] } | null>(null);
  const [teamError, setTeamError] = React.useState<string | null>(null);
  const [cards, setCards] = React.useState<PipelineCreator[] | null>(null);
  // Ratings, notes and AI grades, shared by both views so one change shows everywhere at once.
  const [marks, setMarks] = React.useState<Marks>(() => ({ dan: new Map(), manager: new Map(), grades: [], me: null, managerName: "Campaign manager" }));
  // Raw-clip folders in Drive. null until loaded, or when the load fails: the cards then say "not checked".
  const [raws, setRaws] = React.useState<{ folders: DriveFolder[]; checked_at: string | null } | null>(null);
  const [needs, setNeeds] = React.useState<NeedsPayload | null>(null);
  const [needsError, setNeedsError] = React.useState<string | null>(null);
  const [viewer, setViewer] = React.useState<{ id: string; index: number; applicant?: boolean } | null>(null);
  const toast = useToast();

  const loadSubs = React.useCallback(async () => {
    try {
      setSubs(await getJson("/api/creator-submissions", (j) => j.submissions as Submission[]));
      setSubsError(null);
    } catch (e) {
      setSubsError(message(e));
    }
  }, []);

  // Saves and loads can overlap. Only the newest load counts, and none while a save is on its way.
  const needsRun = React.useRef(0);
  const saving = React.useRef(0);
  const loadNeeds = React.useCallback(async () => {
    const run = ++needsRun.current;
    try {
      const j = await getJson("/api/creators-needs-me", (x) => x as unknown as NeedsPayload);
      if (run !== needsRun.current || saving.current) return;
      setNeeds(j);
      setNeedsError(null);
    } catch (e) {
      if (run === needsRun.current) setNeedsError(message(e));
    }
  }, []);
  // On opening the tab (for the count), each time the view opens, and every minute while it is open (a chat read can land after Check now ends).
  const onNeeds = view === "needs";
  React.useEffect(() => {
    loadNeeds();
    if (!onNeeds) return;
    const t = setInterval(() => { if (!document.hidden) loadNeeds(); }, 60_000);
    return () => clearInterval(t);
  }, [onNeeds, loadNeeds]);

  const clearNeed: ClearFn = async (r, how) => {
    const next = afterClear(r, how);
    if (next) setNeeds((n) => n && { ...n, rows: n.rows.map((x) => (x.key === r.key ? next : x)) });
    saving.current++;
    let saved = true;
    try {
      const body = "done" in how ? { done_at: how.done ? r.last_message?.at : null } : { snoozed_until: how.snooze };
      const res = await fetch("/api/creator-inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: r.source, thread_id: r.thread_id, ...body }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!j.ok) throw new Error(String(j.error ?? res.status));
    } catch (e) {
      saved = false;
      console.error("creator needs save failed", e);
      setNeeds((n) => n && { ...n, rows: n.rows.map((x) => (x.key === r.key ? r : x)) });
      toast(`Couldn't save that for ${r.name}. Try again.`);
    }
    if (--saving.current === 0) loadNeeds();
    return saved;
  };
  const loadMarks = React.useCallback(async () => {
    const map = (rows: CreatorMark[]) => new Map(rows.map((r) => [markKey(r.source, r.member_id), r]));
    try {
      setMarks(await getJson("/api/creator-ratings", (j) => ({
        dan: map(j.marks as CreatorMark[]), manager: map(j.managerMarks as CreatorMark[]), grades: j.grades as AiGrade[], me: j.me as Rater, managerName: j.managerName as string,
      })));
    } catch (e) {
      console.error("creator-ratings load failed", e);
    }
  }, []);
  const loadBoth = React.useCallback(() => { loadSubs(); loadNeeds(); loadMarks(); }, [loadSubs, loadNeeds, loadMarks]);

  React.useEffect(() => {
    loadSubs();
    getJson("/api/creator-team", (j) => ({ members: j.members as TeamMember[], checks: j.checks as TeamCheck[] }))
      .then((t) => { setTeam(t); setTeamError(null); })
      .catch((e) => setTeamError(message(e)));
    // Team rows take their two clips from the creator's pipeline card.
    getJson("/api/creative-pipeline", (j) => j.creators as PipelineCreator[]).then(setCards).catch(() => setCards([]));
    // Fails soft: without it the views still work, just with no ratings showing.
    getJson("/api/creator-raws", (j) => ({ folders: j.folders as DriveFolder[], checked_at: (j.checked_at as string | null) ?? null }))
      .then(setRaws)
      .catch((e) => console.error("creator-raws load failed", e));
    loadMarks();
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [loadSubs, loadMarks]);

  const waiting = needs ? needs.rows.filter((r) => r.status !== "their_turn").length : null;
  const toReview = subs ? reviewQueue(subs, now).to_review.length : null;
  const toEdit = subs ? editQueue(subs).length : null;
  React.useEffect(() => { if (toReview != null) onReviewCount?.(toReview); }, [toReview, onReviewCount]);

  // `only`: take just these fields from the reply. Clicking Needs edit right after typing sends two saves at once,
  // and the slower reply must not undo the other on screen.
  const save = async (s: Submission, body: Record<string, unknown>, only?: (keyof Submission)[]): Promise<string | null> => {
    const same = (x: Submission) => x.source === s.source && x.submission_id === s.submission_id;
    try {
      const res = await fetch("/api/creator-submissions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: s.source, submission_id: s.submission_id, ...body }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; submission?: Submission };
      if (!j.ok || !j.submission) return j.error ?? `Couldn't save (HTTP ${res.status}). Try again.`;
      const got = j.submission;
      const next = (x: Submission) => (only ? { ...x, ...Object.fromEntries(only.map((k) => [k, got[k]])) } : got);
      setSubs((all) => all && all.map((x) => (same(x) ? next(x) : x)));
      return null;
    } catch (e) {
      console.error("creator-submissions save failed", e);
      toast(`Couldn't save that for ${s.creator_name}. Try again.`);
      return "Couldn't reach the dashboard. Try again.";
    }
  };
  const decide: DecideFn = (s, decision, note) => save(s, { decision, note });
  const tableIt: TableFn = (s, on) => save(s, { tabled: on });

  const markFor: MarkFor = (rater, source, memberId) => marks[rater].get(markKey(source, memberId));
  const saveMark: SaveMark = async (source, memberId, patch) => {
    const { me } = marks;
    if (!me) return;
    const k = markKey(source, memberId);
    const before = marks[me].get(k);
    const put = (m: CreatorMark | undefined) => setMarks((all) => { const next = new Map(all[me]); if (m) next.set(k, m); else next.delete(k); return { ...all, [me]: next }; });
    put({ source: source as CreatorMark["source"], member_id: memberId, rating: null, note: null, updated_at: new Date().toISOString(), ...before, ...patch });
    try {
      const res = await fetch("/api/creator-ratings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, member_id: memberId, ...patch }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; mark?: CreatorMark };
      if (!j.ok || !j.mark) throw new Error(String(j.error ?? res.status));
      put(j.mark);
    } catch (e) {
      put(before);
      console.error("creator-ratings save failed", e);
      toast("Couldn't save that rating or note. Try again.");
    }
  };

  const saveEdit = async (s: Submission, body: Record<string, unknown>, only: (keyof Submission)[]) => {
    const err = await save(s, body, only);
    if (err && !err.startsWith("Couldn't reach")) toast(err); // save() already said it couldn't reach the dashboard
    return !err;
  };
  const scores = { marks, markFor, onMark: saveMark, 
    onNeedsEdit: async (s: Submission, on: boolean) => {
      // The card can leave the list on screen, so say where it went.
      if (await saveEdit(s, { needs_edit: on }, ["needs_edit_at", "needs_edit_version"])) {
        toast(on ? `${s.creator_name}'s video is in Needs edit.` : `${s.creator_name}'s video is off the Needs edit list.`);
      }
    },
    onEditNote: (s: Submission, note: string | null) => saveEdit(s, { edit_note: note }, ["edit_note"]),
  };
  const byId = new Map((cards ?? []).map((c) => [c.id, c]));
  // Decisions made here move videos out of "to review" on the Team list too, before the next refresh.
  const members = team ? withDecisions(team.members, subs ?? []) : null;
  const reviewProps = { submissions: subs, error: subsError, now, onDecide: decide, onTable: tableIt, scores, rawsOf: (s: Submission) => rawsFor(s, raws?.folders ?? null, raws?.checked_at ?? null, now) };
  const openRow = viewer ? byId.get(viewer.id) : null;
  const open = openRow && viewer?.applicant && openRow.review ? { ...openRow, videos: openRow.review.videos } : openRow;

  return (
    <div>
      <PageHeader title="Creators" subtitle="Videos creators sent you, who is waiting on you, and your paid ads and UGC team" />
      <div style={{ margin: "0 0 18px", display: "flex", alignItems: "center", gap: "12px 20px", flexWrap: "wrap" }}>
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: "review", label: `To review${toReview == null ? "" : ` (${toReview})`}` },
            { value: "edit", label: `Needs edit${toEdit == null ? "" : ` (${toEdit})`}` },
            { value: "needs", label: `Needs you${waiting == null ? "" : ` (${waiting})`}` },
            { value: "team", label: "Team" },
          ]}
        />
        {view !== "team" && <CreatorCheckNow onLoaded={loadBoth} />}
      </div>
      {view === "edit" ? (
        <CreatorEdits {...reviewProps} />
      ) : view === "needs" ? (
        <CreatorNeeds data={needs} error={needsError} now={now} onClear={clearNeed} onReview={() => setView("review")} />
      ) : view === "team" ? (
        <CreatorTeam
          members={members}
          checks={team?.checks ?? []}
          error={teamError}
          now={now}
          act={{
            card: (m) => (m.pipeline_id ? byId.get(m.pipeline_id) : undefined),
            onOpenVideo: (c, index, applicant) => setViewer({ id: c.id, index, applicant }),
            scores,
          }}
        />
      ) : (
        <CreatorReview {...reviewProps} />
      )}
      {open && viewer && (
        <Viewer creator={open} index={viewer.index} onClose={() => setViewer(null)} onIndex={(i) => setViewer({ ...viewer, index: i })} />
      )}
    </div>
  );
}

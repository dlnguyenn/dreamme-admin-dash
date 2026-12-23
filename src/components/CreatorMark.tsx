"use client";

/**
 * Everyone's view of a creator, the same block in To review and Team: the AI's grade, then Dan's and the campaign
 * manager's own rating out of 10 and private note. Both people see all three; each can only change their own.
 * Nothing here reaches the creator. See src/lib/creator-ratings.ts.
 */

import * as React from "react";
import { BLOCKER_LABEL, adPotential, creatorGrade, creatorOnCamera, gradeOf, partsLine, type AiGrade } from "@/lib/creator-ai-grades";
import { MARK_NOTE_MAX, RATINGS, type CreatorMark, type Rater } from "@/lib/creator-ratings";
import { NOTE_MAX, needsEdit, type Submission } from "@/lib/creator-review";

export type SaveMark = (source: string, memberId: string, patch: { rating?: number | null; note?: string | null }) => void;

/** The same look as the pre-call score on Creator Pipeline cards: tinted once a rating is set. */
export function RatingSelect({ name, rating, onRate }: { name: string; rating: number | null; onRate: (r: number | null) => void }) {
  return (
    <select
      value={rating ?? ""}
      onChange={(e) => onRate(e.target.value ? Number(e.target.value) : null)}
      aria-label={`Your rating out of 10 for ${name}`}
      title="Your rating. Creators never see it."
      style={{
        font: "650 13px var(--font-ui)", fontVariantNumeric: "tabular-nums", borderRadius: 10, padding: "4px 8px", cursor: "pointer", flex: "none",
        background: rating ? "var(--accent-soft)" : "var(--surface)", color: rating ? "var(--accent-text)" : "var(--ink-3)",
        border: `1px solid ${rating ? "var(--accent)" : "var(--line)"}`,
      }}
    >
      <option value="">{rating ? "No rating" : "Rate"}</option>
      {RATINGS.map((n) => <option key={n} value={n}>{n}/10</option>)}
    </select>
  );
}

/** Dan's private mark on this one video, beside his rating. Not "Request changes", which messages the creator. */
function NeedsEditToggle({ name, on, onSet }: { name: string; on: boolean; onSet: (on: boolean) => Promise<unknown> }) {
  const [busy, setBusy] = React.useState(false);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`Needs edit, ${name}'s video`}
      disabled={busy}
      onClick={async () => { setBusy(true); await onSet(!on); setBusy(false); }}
      title={on ? "Marked as needs edit. Click to take it off." : "Mark this video as needs edit. The creator isn't told."}
      style={{
        font: "650 13px var(--font-ui)", borderRadius: 10, padding: "4px 10px", cursor: busy ? "default" : "pointer", whiteSpace: "nowrap",
        background: on ? "var(--warning-soft)" : "var(--surface)", color: on ? "var(--warning-text)" : "var(--ink-3)",
        border: `1px solid ${on ? "var(--warning-text)" : "var(--line)"}`, opacity: busy ? 0.6 : 1,
      }}
    >
      Needs edit
    </button>
  );
}

/** One line, saved when it loses focus or on Enter. */
export function PrivateNote({ name, note, onNote, placeholder, label }: { name: string; note: string | null; onNote: (n: string | null) => void; placeholder?: string; label?: string }) {
  const [text, setText] = React.useState(note ?? "");
  React.useEffect(() => setText(note ?? ""), [note]);
  const id = React.useId();
  const input = (
    <input
      id={id}
      value={text}
      maxLength={MARK_NOTE_MAX}
      placeholder={placeholder ?? "Your notes"}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text.trim() !== (note ?? "") && onNote(text.trim() || null)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      aria-label={label ? undefined : `Your private notes on ${name}`}
      style={{ width: "100%", boxSizing: "border-box", font: "400 13px var(--font-ui)", color: "var(--ink)", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 10, padding: "7px 10px" }}
    />
  );
  if (!label) return input;
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <label htmlFor={id} style={{ font: "500 12px var(--font-ui)", color: "var(--ink-3)" }}>{label}</label>
      {input}
    </div>
  );
}

/** What Dan wants changed in this one video. Saved when he clicks away. */
function EditNote({ name, note, onNote }: { name: string; note: string | null; onNote: (n: string | null) => Promise<unknown> }) {
  const [text, setText] = React.useState(note ?? "");
  React.useEffect(() => setText(note ?? ""), [note]);
  const id = React.useId();
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <label htmlFor={id} style={noteLabel}>Edits for this video</label>
      <textarea
        id={id}
        value={text}
        maxLength={NOTE_MAX}
        rows={3}
        placeholder="What to change in this video"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text.trim() !== (note ?? "") && onNote(text.trim() || null)}
        aria-label={`Edits for this video from ${name}`}
        style={{ width: "100%", boxSizing: "border-box", resize: "vertical", font: "400 13px/1.5 var(--font-ui)", color: "var(--ink)", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 10, padding: "7px 10px" }}
      />
    </div>
  );
}

export interface Marks {
  dan: Map<string, CreatorMark>;
  manager: Map<string, CreatorMark>;
  grades: AiGrade[];
  /** Whose rating this account may change. null until loaded: then nothing can be changed. */
  me: Rater | null;
  managerName: string;
}
export type MarkFor = (rater: Rater, source: string, memberId: string) => CreatorMark | undefined;
export interface Scores { marks: Marks; markFor: MarkFor; onMark: SaveMark; onNeedsEdit: (s: Submission, on: boolean) => Promise<unknown>; onEditNote: (s: Submission, note: string | null) => Promise<unknown> }

/** "9/10" that can't be changed, the same size as the select. */
function Score({ value, strong, title }: { value: string; strong?: boolean; title?: string }) {
  return (
    <span title={title} style={{ font: "650 13px var(--font-ui)", fontVariantNumeric: "tabular-nums", borderRadius: 10, padding: "5px 9px", whiteSpace: "nowrap", background: strong ? "var(--accent-soft)" : "var(--bg-2)", color: strong ? "var(--accent-text)" : "var(--ink-3)" }}>
      {value}
    </span>
  );
}

function ScoreRow({ who, score, first, children }: { who: string; score: React.ReactNode; first?: boolean; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={who} style={{ display: "grid", gap: 6, padding: "10px 0", borderTop: first ? "none" : "1px solid var(--line)" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <span style={{ font: "600 13px var(--font-ui)", color: "var(--ink)", overflowWrap: "anywhere" }}>{who}</span>
        {score}
      </div>
      {children}
    </div>
  );
}

const noteLabel = { font: "500 12px var(--font-ui)", color: "var(--ink-3)" };
const quiet = { font: "400 12.5px/1.5 var(--font-ui)", color: "var(--ink-3)", fontVariantNumeric: "tabular-nums" as const };
const bodyText = { font: "400 13px/1.5 var(--font-ui)", color: "var(--ink-2)", overflowWrap: "anywhere" as const };
const times = (n: number) => `${n} graded video${n === 1 ? "" : "s"}`;

const chip = (bg: string, fg: string) => ({ display: "inline-block", padding: "2px 8px", borderRadius: 999, background: bg, color: fg, font: "600 12px/1.5 var(--font-ui)" });

/** The grade at a glance: will it work as an ad, how they come across, and what stops it running. */
function GradeSummary({ g }: { g: AiGrade }) {
  const ad = adPotential(g);
  if (ad == null) return null; // a rubric 1 grade: no payoff part, no blockers
  const cam = creatorOnCamera(g);
  const blockers = g.blockers ?? [];
  const num = { font: "650 13px var(--font-ui)", color: "var(--ink)", fontVariantNumeric: "tabular-nums" as const };
  return (
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
      <span style={quiet}>Ad potential <span style={num}>{ad}</span></span>
      <span style={quiet}>Creator <span style={num}>{cam ?? "silent"}</span></span>
      {blockers.length
        ? blockers.map((b) => <span key={b} style={chip("var(--danger-soft)", "var(--danger-text)")}>{BLOCKER_LABEL[b] ?? b}</span>)
        : <span style={chip("var(--success-soft)", "var(--success-text)")}>No blockers</span>}
      {g.parts.app_at != null && <span style={quiet}>App at {Math.round(g.parts.app_at)} s</span>}
    </div>
  );
}

/** In To review the grade is this video's; in Team (no `video`) it is the creator's average. */
function AiRow({ source, memberId, video, grades }: { source: string; memberId: string; video?: Submission; grades: AiGrade[] }) {
  const all = creatorGrade(source, memberId, grades);
  const avg = all && `${all.average}/10`;
  if (!video) {
    return (
      <ScoreRow who="AI grade" first score={<Score value={avg ?? "No grade"} strong={!!all} />}>
        {all ? <><div style={quiet}>Average of {times(all.count)}. Latest one, {all.latest.score}/10:</div><div style={bodyText}>{all.latest.why}</div></> : <div style={quiet}>No video graded yet.</div>}
      </ScoreRow>
    );
  }
  const g = gradeOf(video, grades);
  if ("none" in g) return <ScoreRow who="AI grade" first score={<Score value="No grade" />}><div style={quiet}>{g.none}</div></ScoreRow>;
  return (
    <ScoreRow who="AI grade for this video" first score={<Score value={`${g.grade.score}/10`} strong title="A guess to help you, made from frames, the words and voice measurements. It decides nothing." />}>
      <GradeSummary g={g.grade} />
      <div style={bodyText}>{g.grade.why}</div>
      {g.grade.fixes.length > 0 && (
        <div style={bodyText}>
          <div style={{ fontWeight: 600, color: "var(--ink)" }}>Fix first</div>
          <ul style={{ margin: "2px 0 0", paddingLeft: 18 }}>{g.grade.fixes.map((f) => <li key={f}>{f}</li>)}</ul>
        </div>
      )}
      <div style={quiet}>{partsLine(g.grade.parts)}</div>
      {all && all.count > 1 && <div style={quiet}>All their videos: {avg} on average, from {times(all.count)}.</div>}
    </ScoreRow>
  );
}

export function CreatorScores({ name, source, memberId, video, oldNote, scores }: { name: string; source: string; memberId: string; video?: Submission; oldNote?: string | null; scores: Scores }) {
  const { marks, markFor, onMark, onNeedsEdit, onEditNote } = scores;
  const first = name.trim().split(/\s+/)[0] || name;
  const person = (rater: Rater, who: string) => {
    const mark = markFor(rater, source, memberId);
    const note = mark ? mark.note : rater === "dan" ? oldNote ?? null : null;
    const mine = marks.me === rater;
    const rating = mine
      ? <RatingSelect name={name} rating={mark?.rating ?? null} onRate={(r) => onMark(source, memberId, { rating: r })} />
      : <Score value={mark?.rating ? `${mark.rating}/10` : "Not rated"} strong={!!mark?.rating} />;
    // About this video, so only on review cards, and only in Dan's row.
    const edit = !video || rater !== "dan" ? null
      : mine ? <NeedsEditToggle name={name} on={needsEdit(video)} onSet={(on) => onNeedsEdit(video, on)} />
      : needsEdit(video) ? <span style={chip("var(--warning-soft)", "var(--warning-text)")}>Needs edit</span> : null;
    return (
      <ScoreRow
        key={rater}
        who={mine ? `${who} (you)` : who}
        score={edit ? <span style={{ display: "flex", alignItems: "center", gap: 8, flex: "none" }}>{edit}{rating}</span> : rating}
      >
        {video && rater === "dan" && (mine
          ? <EditNote name={name} note={video.edit_note ?? null} onNote={(n) => onEditNote(video, n)} />
          : video.edit_note && <div style={bodyText}><span style={noteLabel}>Edits for this video: </span>{video.edit_note}</div>)}
        {mine ? <PrivateNote name={name} note={note} onNote={(n) => onMark(source, memberId, { note: n })} label={video ? `About ${first} (shows on all their videos)` : undefined} placeholder="Add a note" /> : <div style={note ? bodyText : quiet}>{note ?? "No notes yet."}</div>}
      </ScoreRow>
    );
  };
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "2px 14px", minWidth: 0 }}>
      <AiRow source={source} memberId={memberId} video={video} grades={marks.grades} />
      {person("dan", "Dan")}
      {person("manager", marks.managerName)}
    </div>
  );
}

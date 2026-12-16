"use client";

/**
 * Dan's rating out of 10 and private note on a creator, the same controls in To review and Team.
 * Nothing here reaches the creator. See src/lib/creator-ratings.ts.
 */

import * as React from "react";
import { MARK_NOTE_MAX, RATINGS, type CreatorMark } from "@/lib/creator-ratings";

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

export type MarkFor = (source: string, memberId: string) => CreatorMark | undefined;

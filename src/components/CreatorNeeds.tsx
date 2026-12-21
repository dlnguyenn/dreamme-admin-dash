"use client";

/**
 * Needs you view of the Creators tab: who is waiting on us across Sideshift, Trybe and Kora, one row per creator,
 * grouped by what they need (src/lib/creator-needs.ts). Nothing here sends anything: you answer on the platform,
 * Done clears a message that needs no answer, Snooze hides someone for a while.
 */

import * as React from "react";
import { Button } from "./ui";
import { ErrorBanner, InfoWell, InitialsAvatar, Segmented, hueFromName } from "./porcelain";
import { SOURCE_LABEL } from "./creator-parts";
import { useIsMobile } from "@/lib/useIsMobile";
import { NEED_LABEL, NEED_ORDER, inProgram, type ContractState, type NeedRow, type NeedStatus } from "@/lib/creator-needs";
import type { NeedsPayload } from "@/lib/creator-needs-db";
import type { Team } from "@/lib/creator-team";

/** Saves it and says whether that worked. */
export type ClearFn = (r: NeedRow, how: { done: boolean } | { snooze: string | null }) => Promise<boolean>;

const DAY = 86_400_000;
const label = (s: string) => SOURCE_LABEL[s] ?? s;
const programText = (p: Team[]) => (p.length === 2 ? "paid ads and UGC" : p[0] === "paid" ? "paid ads" : p[0] === "ugc" ? "UGC" : "program not set");
const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
/** Rounded down, like the ages inside the reasons, so the two never disagree. */
const ago = (iso: string, now: number) => {
  const m = Math.max(1, Math.floor((now - Date.parse(iso)) / 60_000));
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} hr ago`;
  const d = Math.floor(m / 1440);
  return `${d} day${d === 1 ? "" : "s"} ago`;
};

const HINT: Record<NeedStatus, string> = {
  review: "Videos waiting for your call. Decide them in To review.",
  reply: "They wrote last. Newest first.",
  do: "Something only you can unblock.",
  nudge: "They owe you something and it has been a while.",
  their_turn: "The next move is theirs. Most recent first.",
};
const CONTRACT: Partial<Record<ContractState, string>> = {
  waiting_on_us: "Contract waits on you",
  they_sign: "Contract not signed",
  they_connect: "Signed, accounts not connected",
};
const canClear = (r: NeedRow) => !!r.thread_id && (r.status === "reply" || r.status === "nudge");
const canSnooze = (r: NeedRow) => !!r.thread_id && (canClear(r) || r.status === "do");

const small = "400 12.5px/1.5 var(--font-ui)";
const list: React.CSSProperties = { listStyle: "none", margin: 0, padding: 0, background: "var(--surface)", borderRadius: 16, boxShadow: "var(--shadow-card)" };

function Message({ r, now, dense }: { r: NeedRow; now: number; dense: boolean }) {
  const [open, setOpen] = React.useState(false);
  const phone = useIsMobile();
  const m = r.last_message;
  if (!m) return null;
  const long = !dense && !open && (m.text?.length ?? 0) > 260;
  const oneLine = dense && !phone;
  return (
    <>
      <p
        style={{
          margin: 0, font: "400 14px/1.5 var(--font-ui)", color: "var(--ink)", overflowWrap: "anywhere", whiteSpace: oneLine ? "nowrap" : "pre-wrap",
          ...(oneLine ? { overflow: "hidden", textOverflow: "ellipsis" } : {}),
          ...(long ? { display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical" as const, overflow: "hidden" } : {}),
        }}
      >
        <span style={{ font: "500 12.5px var(--font-ui)", color: "var(--ink-3)", marginRight: 8, whiteSpace: "nowrap" }}>
          {m.from === "us" ? "You" : r.name.split(" ")[0]}, {ago(m.at, now)}
        </span>
        {m.text ?? <span style={{ color: "var(--ink-3)" }}>{m.from === "us" ? "Message text not kept" : "Sent a photo or a file"}</span>}
      </p>
      {long && (
        <button type="button" onClick={() => setOpen(true)} style={{ border: "none", background: "none", padding: "4px 0", font: "500 12.5px var(--font-ui)", color: "var(--accent-text)", cursor: "pointer" }}>
          Show the whole message
        </button>
      )}
    </>
  );
}

function SnoozeMenu({ onPick }: { onPick: (iso: string) => void }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => ref.current?.querySelector("button")?.focus(), []);
  return (
    <div
      ref={ref}
      style={{ position: "absolute", right: 0, top: "calc(100% + 4px)", zIndex: 5, width: 210, padding: 5, background: "var(--surface)", border: "1px solid var(--line-2)", borderRadius: 12, boxShadow: "var(--shadow-pop)" }}
    >
      {([["Until tomorrow", 1], ["For 3 days", 3], ["For a week", 7]] as const).map(([text, n]) => (
        <Button
          key={n}
          variant="ghost"
          style={{ width: "100%", justifyContent: "flex-start" }}
          onClick={() => {
            const at = new Date(Date.now() + n * DAY);
            if (n === 1) at.setHours(7, 0, 0, 0);
            onPick(at.toISOString());
          }}
        >
          {text}
        </Button>
      ))}
      <p style={{ margin: "4px 10px 6px", font: "400 12px/1.4 var(--font-ui)", color: "var(--ink-3)" }}>Comes back early if they write. A video to review still shows.</p>
    </div>
  );
}

interface RowProps {
  r: NeedRow; now: number; first: boolean; current: boolean; dense: boolean; stale: string | null;
  menu: boolean; onMenu: (open: boolean) => void; onClear: (...a: Parameters<ClearFn>) => void; onReview: () => void;
}

function Row({ r, now, first, current, dense, stale, menu, onMenu, onClear, onReview }: RowProps) {
  const phone = useIsMobile();
  const tight = useIsMobile(1100);
  const ref = React.useRef<HTMLLIElement>(null);
  React.useEffect(() => { if (current) ref.current?.scrollIntoView({ block: "nearest" }); }, [current]);
  // "They wrote 2 days ago" is already said by the message line.
  const reasons = r.last_message?.from === "creator" ? r.reasons.filter((x) => x.status !== "reply") : r.reasons;
  const contract = r.contract && !reasons.some((x) => /contract|signed/i.test(x.text)) ? CONTRACT[r.contract] : undefined;
  const titles = r.pending_videos.map((v) => v.title).filter(Boolean).join(", ");
  const big: React.CSSProperties = phone ? { minHeight: 44, width: "100%" } : {};
  const cell: React.CSSProperties = phone ? { flex: 1 } : {};
  const acts = (
    <div style={{ position: "relative", display: "flex", gap: 6, justifyContent: "flex-end", alignItems: "center", ...(phone ? { gridColumn: "1 / -1" } : {}) }}>
      {r.chat_url
        ? <span style={cell}><Button style={big} onClick={() => window.open(r.chat_url!, "_blank", "noopener")}>Open chat</Button></span>
        : <span style={{ font: small, color: "var(--ink-3)", padding: "0 6px", ...cell }}>No chat on record</span>}
      {r.status === "review" && r.pending_videos.length > 0 && <span style={cell}><Button style={big} onClick={onReview}>Go to To review</Button></span>}
      {canClear(r) && <span style={cell}><Button style={big} onClick={() => onClear(r, { done: true })}>Done</Button></span>}
      {canSnooze(r) && (
        <span data-snooze style={cell}>
          <Button variant="ghost" style={big} onClick={() => onMenu(!menu)}>Snooze</Button>
          {menu && <SnoozeMenu onPick={(iso) => { onMenu(false); onClear(r, { snooze: iso }); }} />}
        </span>
      )}
      {r.status === "their_turn" && r.thread_id && (r.snoozed_until
        ? <span style={cell}><Button style={big} onClick={() => onClear(r, { snooze: null })}>Wake</Button></span>
        : r.done && <span style={cell}><Button style={big} onClick={() => onClear(r, { done: false })}>Put back</Button></span>)}
    </div>
  );
  const meta = (
    <span style={{ font: "500 12.5px/1.45 var(--font-ui)", color: "var(--ink-3)" }}>
      {label(r.source)}, {programText(r.programs)}
      {dense && contract && `, ${contract[0].toLowerCase()}${contract.slice(1)}`}
      {dense && (r.snoozed_until ? `, snoozed until ${day(r.snoozed_until)}` : r.status === "their_turn" && r.done ? ", marked done" : "")}
    </span>
  );
  const frame: React.CSSProperties = {
    position: "relative", display: "grid", borderTop: first ? "none" : "1px solid var(--line)",
    ...(current ? { background: "var(--surface-2)", boxShadow: "inset 0 0 0 2px var(--accent)", borderRadius: 10 } : {}),
  };
  if (dense) {
    return (
      <li ref={ref} aria-current={current || undefined} style={{ ...frame, gridTemplateColumns: phone ? "minmax(0, 1fr)" : tight ? "minmax(0, 1fr) auto" : "320px minmax(0, 1fr) auto", gap: phone ? 8 : "4px 16px", alignItems: "center", padding: phone ? "12px 14px" : "8px 20px" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: "0 8px", flexWrap: "wrap", minWidth: 0 }}>
          <h3 style={{ margin: 0, font: "650 14px/1.4 var(--font-ui)", overflowWrap: "anywhere" }}>{r.name}</h3>
          {meta}
        </div>
        <div style={{ minWidth: 0, ...(tight && !phone ? { gridColumn: "1 / -1", gridRow: 2 } : {}) }}><Message r={r} now={now} dense /></div>
        {acts}
      </li>
    );
  }
  return (
    <li ref={ref} aria-current={current || undefined} style={{ ...frame, gridTemplateColumns: phone ? "32px minmax(0, 1fr)" : tight ? "32px minmax(0, 1fr) auto" : "32px 196px minmax(0, 1fr) auto", gap: phone ? "8px 12px" : "8px 16px", alignItems: "start", padding: phone ? "14px 14px 12px" : "11px 20px" }}>
      <InitialsAvatar name={r.name} hue={hueFromName(r.name)} size={32} />
      <div style={{ minWidth: 0 }}>
        <h3 style={{ margin: 0, font: "650 15px/1.3 var(--font-ui)", overflowWrap: "anywhere" }}>{r.name}</h3>
        {meta}
        {stale && <div style={{ font: "650 12.5px/1.45 var(--font-ui)", color: "var(--warning-text)" }}>{stale}</div>}
        {contract && <div style={{ font: "650 12.5px/1.45 var(--font-ui)", color: "var(--ink-2)" }}>{contract}</div>}
      </div>
      <div style={{ minWidth: 0, maxWidth: "74ch", ...(phone ? { gridColumn: "1 / -1" } : tight ? { gridColumn: "2 / -1", gridRow: 2 } : {}) }}>
        {reasons.map((x, i) => <p key={x.text} style={{ margin: 0, font: `${i ? 500 : 650} 14px/1.45 var(--font-ui)`, overflowWrap: "anywhere" }}>{x.text}</p>)}
        {titles && <p style={{ margin: "1px 0 0", font: "400 13px/1.45 var(--font-ui)", color: "var(--ink-3)", overflowWrap: "anywhere" }}>{titles}</p>}
        <div style={{ marginTop: reasons.length ? 5 : 0 }}><Message r={r} now={now} dense={false} /></div>
      </div>
      {acts}
    </li>
  );
}

function Count({ status, n, hint, on, onClick }: { status: NeedStatus; n: number; hint: string; on: boolean; onClick: () => void }) {
  const tight = useIsMobile(1100);
  const phone = useIsMobile();
  const quiet = status === "their_turn";
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      style={{
        display: "grid", gridTemplateColumns: tight ? "1fr" : "auto 1fr", columnGap: 10, rowGap: tight ? 5 : 0, alignItems: "baseline", alignContent: "start", textAlign: "left",
        minWidth: 0, border: "none", borderRadius: 12, padding: phone ? "9px 4px 8px 8px" : "9px 16px 10px", cursor: "pointer",
        background: on ? "var(--ink)" : "transparent", color: on ? "var(--bg)" : "var(--ink)",
      }}
    >
      <span style={{ gridRow: tight ? undefined : "span 2", alignSelf: "center", minWidth: "1.3ch", font: `${quiet ? 500 : 700} ${phone ? 24 : 30}px/1 var(--font-display)`, color: on ? "inherit" : n && !quiet ? "var(--ink)" : "var(--ink-3)" }}>{n}</span>
      <span style={{ font: phone ? "600 12px/1.2 var(--font-ui)" : "650 14px var(--font-ui)" }}>{NEED_LABEL[status]}</span>
      {!tight && <span style={{ font: "400 12.5px var(--font-ui)", color: on ? "inherit" : "var(--ink-3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{hint}</span>}
    </button>
  );
}

export function CreatorNeeds({ data, error, now, onClear, onReview }: { data: NeedsPayload | null; error: string | null; now: number; onClear: ClearFn; onReview: () => void }) {
  const phone = useIsMobile();
  const tight = useIsMobile(1100);
  const [status, setStatus] = React.useState<NeedStatus | null>(null);
  const [program, setProgram] = React.useState<"all" | Team>("all");
  const [current, setCurrent] = React.useState<string | null>(null);
  const [menu, setMenu] = React.useState<string | null>(null);
  const [undo, setUndo] = React.useState<{ text: string; back: () => void } | null>(null);
  const [quietOpen, setQuietOpen] = React.useState(false);

  const all = data?.rows ?? [];
  const mine = all.filter((r) => inProgram(r, program));
  // They wrote last, but only a thanks or a sign-off, and nothing else is open: folded away under Reply, not hidden.
  // Display only: they are their_turn in the data, but listed and counted here once, in their own group.
  const quiet = mine.filter((r) => r.no_reply_needed && r.status === "their_turn");
  const of = (s: NeedStatus) => mine.filter((r) => r.status === s && !(s === "their_turn" && r.no_reply_needed));
  const groups = (status ? [status] : NEED_ORDER.filter((s) => s !== "their_turn"))
    .flatMap((s): { s: NeedStatus; rows: NeedRow[]; dense: boolean; quiet: boolean }[] => {
      const g = { s, rows: of(s), dense: s === "their_turn", quiet: false };
      return s === "reply" || s === "their_turn" ? [g, { s, rows: quiet, dense: true, quiet: true }] : [g];
    })
    .filter((g) => g.rows.length);
  const flat = groups.flatMap((g) => (g.quiet && !quietOpen ? [] : g.rows));

  const clear = async (r: NeedRow, how: Parameters<ClearFn>[1]) => {
    // The keyboard stays where it was: on the row that moves up into this one's place.
    if (current === r.key) setCurrent(flat[flat.indexOf(r) + 1]?.key ?? flat[flat.indexOf(r) - 1]?.key ?? null);
    const saved = onClear(r, how);
    if ("done" in how) setUndo(how.done ? { text: `${r.name} marked done`, back: () => onClear(r, { done: false }) } : null);
    else setUndo(how.snooze ? { text: `${r.name} snoozed until ${day(how.snooze)}`, back: () => onClear(r, { snooze: null }) } : null);
    if (!(await saved)) setUndo(null);
  };
  React.useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);

  const onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey || el?.closest?.("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
    const at = flat.findIndex((r) => r.key === current);
    const r = flat[at];
    const k = e.key.toLowerCase();
    if (k === "escape") { setMenu(null); setCurrent(null); }
    else if (k === "j") setCurrent(flat[Math.min(flat.length - 1, at + 1)]?.key ?? null);
    else if (k === "k") setCurrent(flat[Math.max(0, at - 1)]?.key ?? null);
    else if (k === "u" && undo) { undo.back(); setUndo(null); }
    else if (r && k === "d" && canClear(r)) clear(r, { done: true });
    else if (r && k === "s" && canSnooze(r)) setMenu(menu === r.key ? null : r.key);
    else if (r && k === "o" && r.chat_url) window.open(r.chat_url, "_blank", "noopener");
  };
  const keyRef = React.useRef(onKey);
  React.useEffect(() => { keyRef.current = onKey; });
  React.useEffect(() => {
    const key = (e: KeyboardEvent) => keyRef.current(e);
    const click = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.("[data-snooze]")) setMenu(null); };
    window.addEventListener("keydown", key);
    window.addEventListener("click", click);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("click", click); };
  }, []);

  if (!data) {
    return error ? <ErrorBanner>Couldn&apos;t load who needs you. {error}</ErrorBanner> : <div aria-busy="true" style={{ height: 320, borderRadius: 16, background: "var(--bg-2)" }} />;
  }

  const problems = data.freshness.flatMap((f) => f.problems);
  const bad = new Set(data.freshness.filter((f) => f.problems.length).map((f) => f.source));
  const staleText = (r: NeedRow) => {
    const f = data.freshness.find((x) => x.source === r.source);
    return f && bad.has(r.source) && f.chats_read_at ? `${label(r.source)} read ${ago(f.chats_read_at, now)}` : null;
  };
  const oldest = (s: NeedStatus) => {
    const since = of(s).flatMap((r) => (r.since ? [Date.parse(r.since)] : []));
    return since.length ? `oldest ${ago(new Date(Math.min(...since)).toISOString(), now).replace(" ago", "")}` : "none";
  };
  const videos = of("review").reduce((n, r) => n + r.pending_videos.length, 0);
  const hint: Record<NeedStatus, string> = {
    review: videos ? `${videos} video${videos === 1 ? "" : "s"} in To review` : "none",
    reply: quiet.length ? `${quiet.length} more need${quiet.length === 1 ? "s" : ""} no reply` : of("reply").length ? "newest first" : "none",
    do: oldest("do"),
    nudge: oldest("nudge"),
    their_turn: "their move",
  };
  const count = (v: "all" | Team, text: string) => ({
    value: v,
    label: <>{text} <span style={{ color: "var(--ink-3)", fontWeight: 500 }}>{all.filter((r) => r.status !== "their_turn" && inProgram(r, v)).length}</span></>,
  });

  return (
    <div style={{ fontVariantNumeric: "tabular-nums" }}>
      {error && <ErrorBanner>Couldn&apos;t refresh this list, so it may be out of date. {error}</ErrorBanner>}
      {problems.map((p) => <ErrorBanner key={p}>{p}</ErrorBanner>)}
      <div role="group" aria-label="Filter by status" style={{ display: "grid", gridTemplateColumns: phone ? "repeat(5, minmax(0, 1fr))" : "repeat(4, minmax(0, 1fr)) minmax(0, .8fr)", gap: phone ? 2 : 4, padding: phone ? 4 : 5, background: "var(--surface)", borderRadius: 16, boxShadow: "var(--shadow-card)", marginBottom: 12 }}>
        {NEED_ORDER.map((s) => <Count key={s} status={s} n={of(s).length} hint={hint[s]} on={status === s} onClick={() => { setStatus(status === s ? null : s); setCurrent(null); }} />)}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "8px 16px", flexWrap: "wrap" }}>
        <Segmented size="sm" value={program} onChange={(v) => { setProgram(v as "all" | Team); setCurrent(null); }} options={[count("all", "All"), count("paid", "Paid ads"), count("ugc", "UGC")]} />
        <p style={{ margin: 0, font: small, color: "var(--ink-3)" }}>
          Chats last read:{" "}
          {data.freshness.map((f, i) => (
            <React.Fragment key={f.source}>
              {i > 0 && ", "}
              <span style={bad.has(f.source) ? { fontWeight: 650, color: "var(--danger-text)" } : undefined}>{label(f.source)} {f.chats_read_at ? ago(f.chats_read_at, now) : "never"}</span>
            </React.Fragment>
          ))}
        </p>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 16, marginTop: 8, font: small, color: "var(--ink-3)" }}>
        <p style={{ margin: 0 }}>Not covered here: {data.not_covered.join(", ")}.</p>
        {!tight && flat.length > 0 && <p style={{ margin: 0, whiteSpace: "nowrap" }}>Keys: J and K move, D done, S snooze, O open chat</p>}
      </div>

      {!flat.length && (
        <InfoWell style={{ marginTop: 18 }}>
          {status ? `Nobody under ${NEED_LABEL[status]}${program === "all" ? "" : " in this program"}.`
            : problems.length ? "Nobody is waiting in what was read so far. Check the problems above before trusting this."
            : `Nobody needs you right now${program === "all" ? "" : " in this program"}.`}
        </InfoWell>
      )}
      {groups.map((g) => (
        <section key={`${g.s}${g.quiet}`} style={{ marginTop: g.quiet ? 18 : 22 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: "4px 12px", flexWrap: "wrap", marginBottom: g.quiet && !quietOpen ? 0 : 10 }}>
            <h2 style={{ margin: 0, font: `650 ${g.quiet ? 14 : 16}px var(--font-ui)` }}>
              {g.quiet ? (
                <button
                  type="button"
                  aria-expanded={quietOpen}
                  onClick={() => setQuietOpen(!quietOpen)}
                  style={{ display: "inline-flex", alignItems: "baseline", gap: 6, border: "none", background: "none", padding: 0, font: "inherit", color: "inherit", cursor: "pointer" }}
                >
                  <span aria-hidden style={{ display: "inline-block", width: "1ch", color: "var(--ink-3)" }}>{quietOpen ? "\u25BE" : "\u25B8"}</span>
                  No reply needed <span style={{ color: "var(--ink-3)" }}>({g.rows.length})</span>
                </button>
              ) : (
                <>{NEED_LABEL[g.s]} <span style={{ color: "var(--ink-3)" }}>{g.rows.length}</span></>
              )}
            </h2>
            <p style={{ margin: 0, font: "400 13px var(--font-ui)", color: "var(--ink-3)" }}>{g.quiet ? "They wrote last, but only a thanks or a sign-off. Not counted under Reply." : HINT[g.s]}</p>
          </div>
          {(!g.quiet || quietOpen) && <ul style={list}>
            {g.rows.map((r, i) => (
              <Row key={r.key} r={r} now={now} first={i === 0} current={r.key === current} dense={g.dense} stale={staleText(r)} menu={menu === r.key} onMenu={(open) => setMenu(open ? r.key : null)} onClear={clear} onReview={onReview} />
            ))}
          </ul>}
        </section>
      ))}
      {!status && (
        <button
          type="button"
          onClick={() => { setStatus("their_turn"); window.scrollTo(0, 0); }}
          style={{ marginTop: 26, display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", width: "100%", minHeight: 44, textAlign: "left", padding: "13px 20px", border: "none", borderRadius: 16, background: "var(--surface)", boxShadow: "var(--shadow-card)", font: "650 15px var(--font-ui)", color: "var(--ink)", cursor: "pointer" }}
        >
          Their turn <span style={{ font: "400 13px var(--font-ui)", color: "var(--ink-3)" }}>{of("their_turn").length} creators, nothing for you to do</span>
        </button>
      )}
      {undo && (
        <div role="status" style={{ position: "fixed", left: "50%", bottom: phone ? 76 : 28, transform: "translateX(-50%)", zIndex: 20, display: "flex", alignItems: "center", gap: 14, maxWidth: "calc(100vw - 24px)", padding: "10px 10px 10px 16px", borderRadius: 12, background: "var(--ink)", color: "var(--bg)", boxShadow: "var(--shadow-pop)", font: "500 13.5px var(--font-ui)" }}>
          <span>{undo.text}</span>
          <button type="button" onClick={() => { undo.back(); setUndo(null); }} style={{ border: "none", background: "transparent", color: "inherit", font: "650 13.5px var(--font-ui)", padding: "8px 10px", textDecoration: "underline", textUnderlineOffset: 3, cursor: "pointer" }}>Undo</button>
        </div>
      )}
    </div>
  );
}

"use client";

/** "Check now" on To review: asks the helper on Dan's PC to load new videos, then says how it went. See src/lib/creator-check.ts. */

import * as React from "react";
import { Button } from "./ui";
import { checkView, type CreatorCheck } from "@/lib/creator-check";

interface State { check: CreatorCheck | null; seen_at: string | null }

const when = (iso: string) => {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `at ${time}` : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} at ${time}`;
};

async function call(method: "GET" | "POST"): Promise<State> {
  const res = await fetch("/api/creator-check", { method, cache: "no-store" });
  const j = (await res.json().catch(() => ({}))) as Partial<State> & { ok?: boolean; error?: string };
  if (!j.ok) throw Object.assign(new Error(j.error ?? `HTTP ${res.status}`), { status: res.status });
  return { check: j.check ?? null, seen_at: j.seen_at ?? null };
}

export function CreatorCheckNow({ onLoaded }: { onLoaded: () => void }) {
  const [state, setState] = React.useState<State | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState(false);
  const finished = React.useRef<number | null | undefined>(undefined); // undefined until the first answer

  const take = React.useCallback((s: State) => {
    setState(s);
    const done = s.check && (s.check.status === "done" || s.check.status === "failed") ? s.check.id : null;
    if (done != null && finished.current !== undefined && finished.current !== done) onLoaded();
    if (done != null || finished.current === undefined) finished.current = done;
  }, [onLoaded]);

  const view = state ? checkView(state.check, state.seen_at, Date.now(), when) : null;
  const busy = asking || !!view?.busy;

  React.useEffect(() => {
    let live = true;
    const look = () => { if (!document.hidden) call("GET").then((s) => { if (live) take(s); }).catch((e) => console.error("creator-check load failed", e)); };
    look();
    const t = setInterval(look, busy ? 4_000 : 60_000);
    document.addEventListener("visibilitychange", look);
    return () => { live = false; clearInterval(t); document.removeEventListener("visibilitychange", look); };
  }, [busy, take]);

  const ask = async () => {
    setAsking(true);
    setProblem(null);
    try {
      take(await call("POST"));
    } catch (e) {
      const refused = (e as { status?: number }).status === 409;
      if (!refused) console.error("creator-check request failed", e);
      setProblem(refused ? (e as Error).message : "Couldn't ask for a check. Try again.");
    }
    setAsking(false);
  };

  const text = problem ?? view?.text ?? "";
  const bad = problem != null || view?.tone === "problem";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "8px 12px", flexWrap: "wrap", minWidth: 0 }}>
      <Button size="sm" onClick={ask} disabled={busy}>{busy ? "Checking…" : "Check now"}</Button>
      <span role="status" style={{ flex: "1 1 220px", maxWidth: "62ch", font: "400 12.5px/1.5 var(--font-ui)", fontVariantNumeric: "tabular-nums", color: bad ? "var(--warning-text)" : "var(--ink-3)", overflowWrap: "anywhere" }}>{text}</span>
    </div>
  );
}

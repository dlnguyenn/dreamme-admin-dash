"use client";

/**
 * "Waiting on you": the owner's one list of everything that waits for their answer, oldest first, pushed daily
 * from the vault (src/lib/waiting-on-you.ts). One line per item; a tap opens its context, the recommended answer
 * and the buttons. The oldest is open to start with, and after Done or Snooze the new first row opens.
 *
 * The count strip, section headings, list card, dense rows, Snooze menu and Undo toast are copied from the
 * Creators "Needs you" page (CreatorNeeds.tsx); the switch from GrowthInspo.tsx. Nothing here sends anything:
 * Done, Snooze, Undo and the switch are kept as actions that the vault job takes into the page on its next push.
 */

import * as React from "react";
import { PageHeader } from "./Shell";
import { Button, useToast } from "./ui";
import { ErrorBanner, InfoWell } from "./porcelain";
import { Icons } from "./Icons";
import { useIsMobile } from "@/lib/useIsMobile";
import {
  DESIGN_BUILD_LIMIT,
  SNOOZE_CHOICES,
  dayAgo,
  itemMeta,
  linkFor,
  localDay,
  mergeActions,
  snoozeUntil,
  splitLine,
  wentAheadLink,
  type ActionInput,
  type WaitingAction,
  type WaitingItem,
  type WaitingPayload,
  type WaitingView,
  type WentAhead,
} from "@/lib/waiting-on-you";

const small = "400 12.5px/1.5 var(--font-ui)";
const list: React.CSSProperties = { listStyle: "none", margin: 0, padding: 0, background: "var(--surface)", borderRadius: 16, boxShadow: "var(--shadow-card)" };

const open = (href: string) => window.open(href, "_blank", "noopener");

function builtText(iso: string, today: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const day = localDay(d);
  if (day === today) return `today, ${time}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

/** The Creators "Needs you" Snooze menu, opening upward when there is no room under the button. */
function SnoozeMenu({ onPick }: { onPick: (days: number, text: string) => void }) {
  const phone = useIsMobile();
  const ref = React.useRef<HTMLDivElement>(null);
  const [up, setUp] = React.useState(false);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // On a phone the tab bar covers the last 52px.
    if (el.getBoundingClientRect().bottom > window.innerHeight - (phone ? 60 : 8)) setUp(true);
    el.querySelector("button")?.focus({ preventScroll: true });
  }, [phone]);
  return (
    <div
      ref={ref}
      style={{
        position: "absolute", right: 0, ...(up ? { bottom: "calc(100% + 4px)" } : { top: "calc(100% + 4px)" }), zIndex: 5, width: 210, padding: 5,
        background: "var(--surface)", border: "1px solid var(--line-2)", borderRadius: 12, boxShadow: "var(--shadow-pop)",
      }}
    >
      {SNOOZE_CHOICES.map((c) => (
        <Button key={c.days} variant="ghost" style={{ width: "100%", justifyContent: "flex-start" }} onClick={() => onPick(c.days, c.text)}>
          {c.label}
        </Button>
      ))}
      <p style={{ margin: "4px 10px 6px", font: "400 12px/1.4 var(--font-ui)", color: "var(--ink-3)" }}>It comes back on that day. The days keep counting.</p>
    </div>
  );
}

interface RowProps {
  first: boolean;
  it: WaitingItem;
  today: string;
  isOpen: boolean;
  onToggle: () => void;
  menu: boolean;
  onMenu: (open: boolean) => void;
  onDone: () => void;
  onSnooze: (days: number, text: string) => void;
}

function Row({ first, it, today, isOpen, onToggle, menu, onMenu, onDone, onSnooze }: RowProps) {
  const phone = useIsMobile();
  const tight = useIsMobile(1100);
  const bodyId = `wy-body-${React.useId().replace(/:/g, "")}`;
  const link = linkFor(it.link);
  const big: React.CSSProperties = phone ? { minHeight: 44, width: "100%" } : {};
  const cell: React.CSSProperties = phone ? { flex: 1 } : {};
  return (
    <li style={{ position: "relative", borderTop: first ? "none" : "1px solid var(--line)" }}>
      <h3 style={{ margin: 0, font: "650 14px/1.4 var(--font-ui)" }}>
        <button
          type="button"
          className="wy-head"
          aria-expanded={isOpen}
          aria-controls={bodyId}
          onClick={onToggle}
          style={{
            display: "grid", gridTemplateColumns: "14px minmax(0, 1fr)", columnGap: 6, alignItems: "start", alignContent: "center", width: "100%", margin: 0,
            padding: phone ? "12px 14px" : "8px 20px", minHeight: phone ? 44 : undefined, border: "none", background: "none", font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer",
          }}
        >
          <span className="wy-mark" aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", width: 14, height: "1.4em" }}>
            <Icons.ChevronDown size={14} stroke="var(--ink-3)" style={{ transform: isOpen ? "none" : "rotate(-90deg)" }} />
          </span>
          <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
            <span style={{ marginRight: 4 }}>{it.title}</span>{" "}
            <span style={{ font: "500 12.5px/1.45 var(--font-ui)", color: "var(--ink-3)", whiteSpace: "nowrap" }}>{itemMeta(it, today)}</span>
          </span>
        </button>
      </h3>
      <div
        id={bodyId}
        hidden={!isOpen}
        style={{
          display: isOpen ? "grid" : "none", gridTemplateColumns: tight ? "minmax(0, 1fr)" : "minmax(0, 1fr) auto", gap: "8px 16px", alignItems: "start",
          padding: phone ? "0 14px 12px" : "0 20px 11px calc(20px + 14px + 6px)",
        }}
      >
        <div style={{ minWidth: 0, maxWidth: "74ch", font: "400 1rem var(--font-ui)" }}>
          {it.context && <p style={{ margin: 0, font: "400 13px/1.45 var(--font-ui)", color: "var(--ink-3)", overflowWrap: "anywhere" }}>{it.context}</p>}
          <p style={{ margin: it.context ? "5px 0 0" : 0, font: "400 14px/1.5 var(--font-ui)", color: "var(--ink)", overflowWrap: "anywhere" }}>
            <span style={{ font: "500 12.5px var(--font-ui)", color: "var(--ink-3)", marginRight: 8, whiteSpace: "nowrap" }}>Recommended</span>
            {it.recommend || "No recommendation yet."}
          </p>
        </div>
        <div style={{ position: "relative", display: "flex", gap: 6, justifyContent: "flex-end", alignItems: "center" }}>
          {link && <span style={cell}><Button style={big} onClick={() => open(link.href)}>{link.label}</Button></span>}
          <span style={cell}><Button style={big} onClick={onDone}>Done</Button></span>
          <span data-snooze style={{ position: "relative", ...cell }}>
            <Button variant="ghost" style={big} onClick={() => onMenu(!menu)}>Snooze</Button>
            {menu && <SnoozeMenu onPick={(days, text) => { onMenu(false); onSnooze(days, text); }} />}
          </span>
        </div>
      </div>
    </li>
  );
}

function WentAheadRow({ first, w, today }: { first: boolean; w: WentAhead; today: string }) {
  const phone = useIsMobile();
  const tight = useIsMobile(1100);
  const { title, rest } = splitLine(w.text);
  const link = wentAheadLink(w.text);
  return (
    <li style={{ borderTop: first ? "none" : "1px solid var(--line)", display: "grid", gridTemplateColumns: phone ? "minmax(0, 1fr)" : tight ? "minmax(0, 1fr) auto" : "320px minmax(0, 1fr) auto", gap: phone ? 8 : "4px 16px", alignItems: "center", padding: phone ? "12px 14px" : "8px 20px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: "0 8px", flexWrap: "wrap", minWidth: 0 }}>
        <h3 style={{ margin: 0, font: "650 14px/1.4 var(--font-ui)", overflowWrap: "anywhere" }}>{title}</h3>
        <span style={{ font: "500 12.5px/1.45 var(--font-ui)", color: "var(--ink-3)" }}>{dayAgo(w.date, today)}{w.kind ? ` \u00b7 ${w.kind}` : ""}</span>
      </div>
      <p style={{ margin: 0, minWidth: 0, font: "400 14px/1.5 var(--font-ui)", color: "var(--ink)", ...(phone ? { whiteSpace: "pre-wrap" } : { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }), ...(tight && !phone ? { gridColumn: "1 / -1", gridRow: 2 } : {}) }}>{rest}</p>
      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", alignItems: "center" }}>
        {link && <span style={phone ? { flex: 1 } : undefined}><Button style={phone ? { minHeight: 44, width: "100%" } : undefined} onClick={() => open(link.href)}>{link.label}</Button></span>}
      </div>
    </li>
  );
}

function Count({ n, label, hint }: { n: number; label: string; hint: string }) {
  const tight = useIsMobile(1100);
  const phone = useIsMobile();
  return (
    <div style={{ display: "grid", gridTemplateColumns: tight ? "1fr" : "auto 1fr", columnGap: 10, rowGap: tight ? 5 : 0, alignItems: "baseline", alignContent: "start", textAlign: "left", minWidth: 0, borderRadius: 12, padding: phone ? "9px 4px 8px 8px" : "9px 16px 10px", color: "var(--ink)" }}>
      <span style={{ gridRow: tight ? undefined : "span 2", alignSelf: "center", minWidth: "1.3ch", font: `700 ${phone ? 24 : 30}px/1 var(--font-display)`, color: "var(--ink)" }}>{n}</span>
      <span style={{ font: phone ? "600 12px/1.2 var(--font-ui)" : "650 14px var(--font-ui)" }}>{label}</span>
      {!tight && <span style={{ font: "400 12.5px var(--font-ui)", color: "var(--ink-3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{hint}</span>}
    </div>
  );
}

type Local = WaitingAction & { tempId: number };

export function WaitingOnYou({ onCounts }: { onCounts?: (c: { open: number; oldest: number } | null) => void }) {
  const phone = useIsMobile();
  const toast = useToast();
  const [today, setToday] = React.useState(() => localDay());
  const [data, setData] = React.useState<WaitingPayload | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  // Presses not yet saved, laid over what the server last said.
  const [local, setLocal] = React.useState<Local[]>([]);
  // Items brought back by Undo before the server has answered again.
  const [restored, setRestored] = React.useState<WaitingItem[]>([]);
  const [opened, setOpened] = React.useState<Set<string>>(() => new Set());
  const [shut, setShut] = React.useState<Set<string>>(() => new Set());
  const [menu, setMenu] = React.useState<string | null>(null);
  const [undo, setUndo] = React.useState<{ text: string; title: string; back: () => void } | null>(null);
  const run = React.useRef(0);
  const saving = React.useRef(0);
  const nextTemp = React.useRef(-1);

  /** True when what the server said is now on screen. */
  const load = React.useCallback(async (): Promise<boolean> => {
    const mine = ++run.current;
    const day = localDay();
    try {
      const res = await fetch(`/api/waiting-on-you?today=${day}`, { cache: "no-store" });
      const j = (await res.json().catch(() => ({}))) as WaitingPayload & { ok?: boolean; error?: string };
      if (!res.ok || !j.ok) throw new Error(j.error ?? `status ${res.status}`);
      if (mine !== run.current || saving.current) return false;
      setToday(day);
      setData({ view: j.view, old: j.old, today: j.today });
      // Nothing is on its way, so every press so far is in what the server just said.
      setLocal([]);
      setRestored([]);
      setError(null);
      return true;
    } catch (e) {
      if (mine === run.current) setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }, []);
  React.useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 120_000);
    return () => clearInterval(t);
  }, [load]);

  const view: WaitingView | null = React.useMemo(() => {
    const v = data?.view;
    if (!v) return null;
    const base = restored.length ? { ...v, items: [...v.items, ...restored.filter((r) => !v.items.some((x) => x.id === r.id))] } : v;
    return mergeActions(base, local, today);
  }, [data, local, restored, today]);
  const old = !data || data.old;

  React.useEffect(() => {
    if (!onCounts || !data) return;
    onCounts(view && !old ? { open: view.counts.open, oldest: view.counts.oldest_days } : null);
  }, [onCounts, view, old, data]);

  const save = async (a: ActionInput): Promise<boolean> => {
    const tempId = nextTemp.current--;
    const row: Local = { id: Number.MAX_SAFE_INTEGER + tempId, tempId, item_id: "item_id" in a ? a.item_id : null, action: a.action, value: "value" in a ? a.value : null, at: new Date().toISOString() };
    setLocal((l) => [...l, row]);
    saving.current++;
    let ok = true;
    try {
      const res = await fetch("/api/waiting-on-you", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(a) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !j.ok) throw new Error(j.error ?? `status ${res.status}`);
    } catch (e) {
      ok = false;
      console.error("waiting-on-you save failed", e);
      toast("Couldn't save that. Try again.");
    }
    if (!ok) setLocal((l) => l.filter((x) => x.tempId !== tempId));
    if (--saving.current === 0) await load();
    return ok;
  };

  const items = view?.items ?? [];
  const first = items[0]?.id;
  const isOpen = (id: string) => opened.has(id) || (id === first && !shut.has(id));
  const toggle = (id: string) => {
    const now = !isOpen(id);
    setOpened((s) => { const n = new Set(s); if (now) n.add(id); else n.delete(id); return n; });
    setShut((s) => { const n = new Set(s); if (now) n.delete(id); else if (id === first) n.add(id); return n; });
  };

  const back = (it: WaitingItem) => {
    setRestored((r) => (r.some((x) => x.id === it.id) ? r : [...r, it]));
    void save({ action: "undo", item_id: it.id });
  };
  const clear = (it: WaitingItem, a: ActionInput, text: string) => {
    setMenu(null);
    setRestored((r) => r.filter((x) => x.id !== it.id));
    setUndo({ text, title: it.title, back: () => back(it) });
    void save(a).then((ok) => { if (!ok) setUndo(null); });
  };

  React.useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);
  React.useEffect(() => {
    const click = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.("[data-snooze]")) setMenu(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("click", click);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("click", click); window.removeEventListener("keydown", key); };
  }, []);

  const header = <PageHeader title="Waiting on you" subtitle="Everything that waits for your answer, in one list" />;
  if (!data) {
    return (
      <div>
        {header}
        {error ? <ErrorBanner>Couldn&apos;t load the list. {error}</ErrorBanner> : <div aria-busy="true" style={{ height: 320, borderRadius: 16, background: "var(--bg-2)" }} />}
      </div>
    );
  }

  const c = view?.counts;
  const goAhead = view?.default_go_ahead ?? true;
  const went = view?.went_ahead ?? [];
  const builtDay = view?.built ? new Date(view.built).toLocaleDateString([], { month: "short", day: "numeric" }) : null;

  return (
    <div style={{ fontVariantNumeric: "tabular-nums" }}>
      {header}
      {error && <ErrorBanner>Couldn&apos;t refresh this list, so it may be out of date. {error}</ErrorBanner>}
      {(view?.problems ?? []).map((p) => <ErrorBanner key={p}>{p}</ErrorBanner>)}
      {old || !c ? (
        <InfoWell style={{ marginBottom: 12 }}>{builtDay ? `List not built since ${builtDay}.` : "List not built yet."} The vault job pushes it once a day; until it runs again, the numbers are left out.</InfoWell>
      ) : (
        <div role="group" aria-label="The list in three numbers" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: phone ? 2 : 4, padding: phone ? 4 : 5, background: "var(--surface)", borderRadius: 16, boxShadow: "var(--shadow-card)", marginBottom: 12 }}>
          <Count n={c.open} label="Open" hint={c.snoozed ? `${c.snoozed} snoozed` : "none snoozed"} />
          <Count n={c.design_build} label="Design or build" hint={c.design_build > DESIGN_BUILD_LIMIT ? `over ${DESIGN_BUILD_LIMIT}, so no new mock-ups start` : `${DESIGN_BUILD_LIMIT} or under, so mock-ups can start`} />
          <Count n={c.oldest_days} label={c.oldest_days === 1 ? "Day, the oldest" : "Days, the oldest"} hint={c.oldest_title ?? "nothing waiting"} />
        </div>
      )}
      {view && (
        <div style={{ display: "flex", alignItems: "center", gap: "8px 16px", flexWrap: "wrap", ...(phone ? { justifyContent: "space-between" } : {}) }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 10, font: "650 13px var(--font-ui)", color: "var(--ink)", minHeight: phone ? 44 : undefined, cursor: "pointer" }}>
            <button
              type="button"
              role="switch"
              className="wy-switch"
              aria-checked={goAhead}
              aria-label="Default go-ahead"
              onClick={() => void save({ action: "switch", value: goAhead ? "off" : "on" })}
              style={{
                flexShrink: 0, width: 46, height: 26, minHeight: 0, padding: 0, borderRadius: 999, border: "1px solid var(--line)",
                background: goAhead ? "var(--accent-2)" : "var(--bg-2)", position: "relative", cursor: "pointer", transition: "background 160ms ease",
              }}
            >
              <span style={{ position: "absolute", top: 2, left: goAhead ? 22 : 2, width: 20, height: 20, borderRadius: "50%", background: "#fff", boxShadow: "var(--shadow-sm)", transition: "left 160ms ease" }} />
            </button>
            <span>Default go-ahead <span style={{ fontWeight: 500, color: "var(--ink-3)" }}>{goAhead ? "on" : "off"}</span></span>
          </label>
          <p style={{ margin: 0, font: small, color: "var(--ink-3)" }}>Built {builtText(view.built, today)}</p>
        </div>
      )}

      {view && (
        <section style={{ marginTop: 22 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: "4px 12px", flexWrap: "wrap", marginBottom: 10 }}>
            <h2 style={{ margin: 0, font: "650 16px var(--font-ui)" }}>Waiting {!old && <span style={{ color: "var(--ink-3)" }}>{items.length}</span>}</h2>
            <p style={{ margin: 0, font: "400 13px var(--font-ui)", color: "var(--ink-3)" }}>Oldest first.</p>
          </div>
          {items.length ? (
            <ul style={list}>
              {items.map((it, i) => (
                  <Row
                    key={it.id}
                    first={i === 0}
                    it={it}
                    today={today}
                    isOpen={isOpen(it.id)}
                    onToggle={() => toggle(it.id)}
                    menu={menu === it.id}
                    onMenu={(o) => setMenu(o ? it.id : null)}
                    onDone={() => clear(it, { action: "done", item_id: it.id }, "Done")}
                    onSnooze={(days, text) => clear(it, { action: "snooze", item_id: it.id, value: snoozeUntil(today, days) }, `Snoozed ${text}`)}
                  />
              ))}
            </ul>
          ) : (
            <InfoWell>Nothing is waiting on you right now.</InfoWell>
          )}
        </section>
      )}

      {view && (
        <section style={{ marginTop: 26 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: "4px 12px", flexWrap: "wrap", marginBottom: 10 }}>
            <h2 style={{ margin: 0, font: "650 16px var(--font-ui)" }}>Went ahead by default <span style={{ color: "var(--ink-3)" }}>{went.length}</span></h2>
            <p style={{ margin: 0, font: "400 13px var(--font-ui)", color: "var(--ink-3)" }}>
              {goAhead ? "Last 7 days. Not counted as waiting." : "Default go-ahead is off, so nothing new goes ahead without your pick. These are from the last 7 days."}
            </p>
          </div>
          {went.length > 0 && (
            <ul style={list}>
              {went.map((w, i) => (
                <WentAheadRow key={`${w.date}${w.text}`} first={i === 0} w={w} today={today} />
              ))}
            </ul>
          )}
          <p style={{ margin: "10px 0 0", maxWidth: "74ch", font: small, color: "var(--ink-3)" }}>
            Default go-ahead covers small UI and art, and copy that passed its checks, after a review. Merging, sending, launching ads and money always wait for you.
          </p>
        </section>
      )}

      {undo && (
        <div role="status" style={{ position: "fixed", left: "50%", bottom: phone ? 76 : 28, transform: "translateX(-50%)", zIndex: 20, display: "flex", alignItems: "center", gap: 14, maxWidth: "calc(100vw - 24px)", padding: "10px 10px 10px 16px", borderRadius: 12, background: "var(--ink)", color: "var(--bg)", boxShadow: "var(--shadow-pop)", font: "500 13.5px var(--font-ui)" }}>
          <span style={{ display: "flex", gap: 8, minWidth: 0 }}>
            <b style={{ fontWeight: 500, whiteSpace: "nowrap" }}>{undo.text}</b>
            <span style={{ minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{undo.title}</span>
          </span>
          <button type="button" onClick={() => { undo.back(); setUndo(null); }} style={{ border: "none", background: "transparent", color: "inherit", font: "650 13.5px var(--font-ui)", padding: "8px 10px", textDecoration: "underline", textUnderlineOffset: 3, cursor: "pointer" }}>Undo</button>
        </div>
      )}
    </div>
  );
}

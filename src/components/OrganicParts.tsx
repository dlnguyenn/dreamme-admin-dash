"use client";

/** Pieces the Organic Pipeline page and its post window share: formats, the line chart, the stage badge. */

import * as React from "react";
import { stageOf, toolOf, type OrganicPost } from "@/lib/organic-pipeline";

export const num = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 100_000 ? `${Math.round(n / 1000)}K` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n);
export const pct = (n: number | null) => (n == null ? "—" : `${n >= 10 || n === 0 ? Math.round(n) : n.toFixed(1)}%`);
export const orDash = (n: number | null | undefined) => (n == null ? "—" : num(n));
export const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
/** A YYYY-MM-DD day, without the time zone moving it. */
export const dayOf = (d: string) => day(`${d}T12:00:00`);
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const PLATFORM_LABEL: Record<string, string> = { tiktok: "TikTok", instagram: "Instagram", facebook: "Facebook", youtube: "YouTube" };
export const platformName = (p: string) => PLATFORM_LABEL[p] ?? p;
/** "Facebook · HumanPost" */
export const where = (p: OrganicPost) => [platformName(p.platform), toolOf(p)].filter(Boolean).join(" · ");

export const small: React.CSSProperties = { font: "400 12.5px/1.45 var(--font-ui)", color: "var(--ink-3)", fontVariantNumeric: "tabular-nums" };
export const label: React.CSSProperties = { font: "500 13px/1.3 var(--font-ui)", color: "var(--ink-3)" };
export const ellipsis: React.CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };

/** What a post that isn't simply live is doing. Null for a live post. */
export function badgeOf(p: OrganicPost): { text: string; bg: string; fg: string } | null {
  if (p.hold_reason) return { text: "Don't post", bg: "var(--danger-soft)", fg: "var(--danger-text)" };
  const stage = stageOf(p.status);
  if (stage === "live") return null;
  if (stage === "scheduled") return { text: p.status === "posting" ? "Going out" : "Scheduled", bg: "var(--attention-soft)", fg: "var(--attention-text)" };
  return { text: "Draft", bg: "var(--neutral-soft)", fg: "var(--neutral-text)" };
}

export function Badge({ text, bg, fg, wrap }: { text: string; bg: string; fg: string; wrap?: boolean }) {
  return <span style={{ display: "inline-block", padding: "4px 8px", borderRadius: 7, background: bg, color: fg, font: "650 11.5px/1.2 var(--font-ui)", whiteSpace: wrap ? "normal" : "nowrap" }}>{text}</span>;
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = React.useRef<T>(null);
  const [width, setWidth] = React.useState(0);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

export interface Point { label: string; value: number | null }

/**
 * A small filled line. The line breaks where a value is null. Point at it (or
 * drag on a phone) to read a value; the caller shows the text through onActive.
 */
export function LineChart({ points, height, name, max, onActive }: { points: Point[]; height: number; name: string; max?: number; onActive?: (p: Point | null) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = React.useState<number | null>(null);
  const n = points.length;
  const top = Math.max(1, max ?? 0, ...points.map((p) => p.value ?? 0));
  const pad = 5;
  const plotH = height - 20;
  const x = (i: number) => (n <= 1 ? width / 2 : pad + (i / (n - 1)) * (width - pad * 2));
  const y = (v: number) => pad + (1 - v / top) * (plotH - pad);
  const runs: number[][] = [];
  points.forEach((p, i) => {
    if (p.value == null) return;
    const last = runs[runs.length - 1];
    if (last && last[last.length - 1] === i - 1) last.push(i);
    else runs.push([i]);
  });
  const move = (i: number | null) => {
    setAt(i);
    onActive?.(i == null ? null : points[i]);
  };
  const line = (r: number[]) => r.map((i) => `${x(i)},${y(points[i].value ?? 0)}`).join(" L");
  const shown = at != null && points[at] ? points[at] : null;
  return (
    <div ref={ref} style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${name}: ${points.filter((p) => p.value != null).map((p) => `${p.label} ${p.value}`).join(", ") || "no readings"}`}
          style={{ display: "block", touchAction: "pan-y" }}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            move(Math.min(n - 1, Math.max(0, Math.round(((e.clientX - r.left - pad) / Math.max(1, r.width - pad * 2)) * (n - 1)))));
          }}
          onPointerLeave={() => move(null)}
        >
          <line x1={0} x2={width} y1={plotH} y2={plotH} stroke="var(--line)" />
          {runs.map((r) => (
            <g key={r[0]}>
              {r.length > 1 && <path d={`M${x(r[0])},${plotH} L${line(r)} L${x(r[r.length - 1])},${plotH} Z`} fill="var(--accent-soft)" opacity={0.75} />}
              {r.length > 1
                ? <path d={`M${line(r)}`} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                : <circle cx={x(r[0])} cy={y(points[r[0]].value ?? 0)} r={3} fill="var(--accent)" />}
            </g>
          ))}
          {at != null && <line x1={x(at)} x2={x(at)} y1={pad} y2={plotH} stroke="var(--line-2)" />}
          {at != null && shown?.value != null && <circle cx={x(at)} cy={y(shown.value)} r={4.5} fill="var(--surface)" stroke="var(--accent)" strokeWidth={2} />}
          {n > 1 && [0, n - 1].map((i) => (
            <text key={i} x={i ? width : 0} y={height - 3} textAnchor={i ? "end" : "start"} style={{ font: "400 11.5px var(--font-ui)", fill: "var(--ink-3)" }}>{points[i].label}</text>
          ))}
        </svg>
      )}
    </div>
  );
}

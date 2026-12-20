"use client";

/**
 * Where people leave a video ad: the tiny line in the Ad performance row and
 * the detail that opens under it. The sentence and the campaign comparison are
 * worked out in src/lib/ad-watch.ts.
 *
 * The line is a share of PLAYS and Hook is a share of everyone shown the ad,
 * so never print the line's value at 3 seconds: it would look like a second,
 * different hook rate.
 */

import * as React from "react";
import { CURVE_SECONDS, WATCH_MIN_PLAYS } from "@/lib/ad-watch";
import type { AdRow } from "@/lib/overview-ads";
import { pct, plural, ui } from "./AdPatterns";

type Dropoff = NonNullable<AdRow["dropoff"]>;
const LAST = CURVE_SECONDS - 1;
export const secs = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}s`);
export const fewPlays = (d: Dropoff) => d.plays < WATCH_MIN_PLAYS;
const path = (ys: number[], X: (s: number) => number, Y: (p: number) => number, from = 0) =>
  ys.map((y, i) => `${i ? "L" : "M"}${X(i + from).toFixed(1)} ${Y(y).toFixed(1)}`).join("");

/** Every row on the same 0 to 14s, 0 to 100% scale, so a short video stops short. */
export function Spark({ curve, end, color = "var(--ink-2)" }: { curve: number[]; end: number; color?: string }) {
  const W = 44, H = 14;
  return (
    <svg aria-hidden width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ display: "block", flex: "none" }}>
      <line x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} stroke="var(--line-2)" />
      <path d={path(curve.slice(0, end + 1), (s) => 1 + (s / LAST) * (W - 2), (p) => 1 + (1 - p / 100) * (H - 2))} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function Chart({ d, width: W }: { d: Dropoff; width: number }) {
  const c = d.curve;
  const r = d.read;
  if (!c || !r) return null;
  const { end, ends, half, drop, typical } = r;
  // Room on the right only when "typical here" needs it.
  const H = 150, L = 34, R = typical && !ends ? 78 : 8, T = 12, B = 22;
  // Past the middle, the end labels go left of their line so they always fit.
  const endLabel = end > 8 ? { x: -6, textAnchor: "end" as const } : { x: 6, textAnchor: "start" as const };
  const X = (s: number) => L + (s / LAST) * (W - L - R);
  const Y = (p: number) => T + (1 - p / 100) * (H - T - B);
  const text: React.CSSProperties = { font: ui("400 11px"), fill: "var(--ink-3)" };
  // The label sits at the dashed line's end, nudged off the video's own line.
  let typicalY = 0;
  if (typical) {
    const t = Y(typical[end]);
    const v = Y(c[end]);
    typicalY = Math.abs(t - v) >= 12 ? t : t <= v ? v - 12 : v + 12;
  }
  return (
    <svg role="img" aria-label="Share of people still watching, second by second, for the first 14 seconds" viewBox={`0 0 ${W} ${H}`} style={{ display: "block", width: "100%", height: H, overflow: "visible" }}>
      <line x1={L} x2={W - R} y1={Y(100)} y2={Y(100)} stroke="var(--line)" />
      <line x1={L} x2={W - R} y1={Y(50)} y2={Y(50)} stroke="var(--line-2)" strokeDasharray="3 3" />
      <line x1={L} x2={W - R} y1={Y(0)} y2={Y(0)} stroke="var(--line-2)" />
      <text x={0} y={Y(100) + 4} style={text}>100%</text>
      <text x={0} y={Y(50) + 4} style={text}>half</text>
      <text x={0} y={Y(0) + 4} style={text}>0</text>
      {[0, 5, 10, LAST].map((s) => (
        <text key={s} x={X(s)} y={H - 4} textAnchor={s === 0 ? "start" : s === LAST ? "end" : "middle"} style={text}>{s}s</text>
      ))}
      {W >= 400 && <text x={X(7.5)} y={H - 4} textAnchor="middle" style={text}>seconds in →</text>}
      {typical && <path d={path(typical, X, Y)} fill="none" stroke="var(--ink-4)" strokeWidth={1.5} strokeDasharray="3 3" />}
      <path d={path(c.slice(0, end + 1), X, Y)} fill="none" stroke={fewPlays(d) ? "var(--ink-4)" : "var(--ink)"} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {drop && (
        <>
          <path d={path(c.slice(drop.from, drop.to + 1), X, Y, drop.from)} fill="none" stroke="var(--accent)" strokeWidth={3.5} strokeLinejoin="round" strokeLinecap="round" />
          <text x={X(drop.to) + 8} y={Y((c[drop.from] + c[drop.to]) / 2) + 1} style={{ font: ui("650 11px"), fill: "var(--accent-text)" }}>
            {drop.from}s to {drop.to}s
          </text>
        </>
      )}
      {half != null && <circle cx={X(half)} cy={Y(50)} r={3.5} fill="var(--surface)" stroke="var(--ink)" strokeWidth={1.5} />}
      {ends && (
        <>
          <line x1={X(end)} x2={X(end)} y1={Y(100)} y2={Y(0)} stroke="var(--ink-4)" strokeDasharray="2 3" />
          <text x={X(end) + endLabel.x} y={Y(100) + 12} textAnchor={endLabel.textAnchor} style={text}>video ends</text>
          {typical && <text x={X(end) + endLabel.x} y={Y(100) + 26} textAnchor={endLabel.textAnchor} style={text}>dashed: typical here</text>}
        </>
      )}
      {typical && !ends && <text x={X(end) + 6} y={typicalY + 4} style={text}>typical here</text>}
    </svg>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div>
    <span style={{ display: "block", font: ui("400 12px"), color: "var(--ink-3)", whiteSpace: "nowrap" }}>{label}</span>
    <span style={{ display: "block", marginTop: 1, font: ui("650 15px"), color: "var(--ink)", fontVariantNumeric: "tabular-nums" }}>{value}</span>
  </div>
);

/** `width` is the room it has; text and chart sit side by side when that is enough. */
export function DropoffDetail({ d, width, phone }: { d: Dropoff; width: number; phone: boolean }) {
  const r = d.read;
  if (!r) return null;
  const left = 300, gap = 28;
  return (
    <div style={{ textAlign: "left", whiteSpace: "normal" }}>
      <div style={{ display: "grid", gridTemplateColumns: phone ? "minmax(0, 1fr)" : `${left}px minmax(0, 1fr)`, gap: phone ? 12 : gap }}>
        <div>
          <div style={{ font: ui("600 12px"), color: "var(--ink-3)" }}>
            {phone ? "" : "Where people leave · "}
            {plural(d.plays, "play")}
          </div>
          <p style={{ margin: "6px 0 10px", font: ui("400 13.5px/1.45"), color: "var(--ink-2)" }}>
            <b style={{ fontWeight: 650, color: "var(--ink)" }}>{r.lead}</b> {r.rest}
          </p>
          <div style={{ display: "flex", gap: 22 }}>
            <Fact label="Average watch" value={secs(d.avg)} />
            <Fact label="Half gone by" value={secs(r.half)} />
            <Fact label="Watched to the end" value={pct(d.finished)} />
          </div>
        </div>
        <Chart d={d} width={Math.max(240, phone ? width : width - left - gap)} />
      </div>
      <p style={{ margin: "8px 0 0", font: ui("400 12px/1.5"), color: "var(--ink-3)" }}>
        The line is the share of people who started the video and are still watching. Hook counts everyone shown the ad, so the two numbers differ.
        {r.typical ? ` Dashed: the typical video in this campaign (${plural(r.typicalVideos, "other")}).` : ""}
      </p>
    </div>
  );
}

"use client";

/**
 * "What tracks with trials", the second half of the Ad performance card: one
 * dot plot per creative stat and a plain sentence on whether it goes with more
 * trials for the money yet. How a pattern is called: src/lib/overview-ads.ts.
 */

import * as React from "react";
import { PATTERN_STAT_LABEL, type AdPattern, type PatternState } from "@/lib/overview-ads";
import { fmtMoney, fmtNum } from "./shared";

export const ui = (s: string) => `${s} var(--font-ui)`;
/** 0..1 in, "52%" out. */
export const pct = (n: number | null, dp = 0) => (n == null || !Number.isFinite(n) ? "—" : `${(n * 100).toFixed(dp)}%`);
export const plural = (n: number, w: string) => `${fmtNum(n)} ${w}${n === 1 ? "" : "s"}`;
const times = (n: number) => `${n.toFixed(2)}x`;
const cap1 = (s: string) => s[0].toUpperCase() + s.slice(1);
const more = (p: AdPattern) => (p.direction === "up" ? "more" : "fewer");

const STATE: Record<PatternState, { word: string; color: string }> = {
  clear: { word: "Tracks with trials", color: "var(--accent-text)" },
  hint: { word: "Early sign", color: "var(--ink)" },
  none: { word: "No link yet", color: "var(--ink-3)" },
  waiting: { word: "Waiting for videos", color: "var(--ink-3)" },
};

/** Filled, half, ring, dashed ring: the state without relying on colour. */
function StateGlyph({ state }: { state: PatternState }) {
  return (
    <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" style={{ flex: "none" }}>
      {state === "clear" ? (
        <circle cx="5" cy="5" r="5" fill="currentColor" />
      ) : (
        <circle cx="5" cy="5" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={state === "waiting" ? "2 2" : undefined} />
      )}
      {state === "hint" && <path d="M5 0a5 5 0 0 1 0 10z" fill="currentColor" />}
    </svg>
  );
}

/** One dot per video. The step line joins the lower half's result to the higher half's. */
function Plot({ p, width: W }: { p: AdPattern; width: number }) {
  const pts = p.points;
  if (pts.length === 0) return null;
  const H = 96, L = 22, R = 6, T = 8, B = 20;
  const x0 = pts[0].x;
  const x1 = pts[pts.length - 1].x;
  const yMax = Math.max(2, ...pts.map((d) => d.y)) * 1.05;
  const X = (v: number) => L + 8 + (x1 > x0 ? (v - x0) / (x1 - x0) : 0.5) * (W - L - R - 16);
  const Y = (v: number) => T + (1 - v / yMax) * (H - T - B);
  const maxSpend = Math.max(...pts.map((d) => d.spend));
  const stat = PATTERN_STAT_LABEL[p.stat];
  const dp = p.stat === "ctr" ? 1 : 0;
  const clear = p.state === "clear";
  const mid = Math.floor(pts.length / 2);
  const text: React.CSSProperties = { font: ui("400 11px"), fill: "var(--ink-3)" };
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Each dot is one video. Left to right: ${stat}. Bottom to top: trials against the usual.`}
      style={{ display: "block", width: "100%", height: H, marginTop: 10, overflow: "visible" }}
    >
      <line x1={L} x2={W - R} y1={Y(2)} y2={Y(2)} stroke="var(--line)" />
      <line x1={L} x2={W - R} y1={Y(1)} y2={Y(1)} stroke="var(--line-2)" strokeDasharray="3 3" />
      <text x={0} y={Y(2) + 4} style={text}>2x</text>
      <text x={0} y={Y(1) + 4} style={text}>1x</text>
      {p.low && p.high && (
        <path
          d={`M${L} ${Y(p.low.vsUsual)}H${X((pts[mid - 1].x + pts[mid].x) / 2)}V${Y(p.high.vsUsual)}H${W - R}`}
          fill="none"
          stroke={clear ? "var(--accent)" : p.state === "hint" ? "var(--ink)" : "var(--ink-4)"}
          strokeWidth={clear ? 2.5 : p.state === "hint" ? 2 : 1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
      {pts.map((d, i) => (
        <circle
          key={i}
          cx={X(d.x)}
          cy={Y(d.y)}
          r={2.5 + 4.5 * Math.sqrt(d.spend / maxSpend)}
          fill={clear ? "var(--accent)" : "var(--ink-3)"}
          fillOpacity={0.45}
          stroke="var(--surface)"
        >
          <title>{`${d.name}: ${stat} ${pct(d.x, dp)}, ${plural(d.trials, "trial")} for ${fmtMoney(d.spend)}, ${times(d.y)} the usual`}</title>
        </circle>
      ))}
      <text x={L} y={H - 4} style={text}>{pct(x0, dp)}</text>
      <text x={W / 2} y={H - 4} textAnchor="middle" style={text}>{stat} →</text>
      <text x={W - R} y={H - 4} textAnchor="end" style={text}>{pct(x1, dp)}</text>
    </svg>
  );
}

function Half({ label, n, v, right, win }: { label: string; n: number; v: number; right?: boolean; win: boolean }) {
  return (
    <div style={{ textAlign: right ? "right" : "left" }}>
      <span style={{ display: "block", font: ui("400 12px"), color: "var(--ink-3)" }}>
        {label} {n} videos
      </span>
      <span style={{ display: "block", marginTop: 1, font: ui("650 17px/1.2"), fontVariantNumeric: "tabular-nums", letterSpacing: "-.01em", color: win ? "var(--accent-text)" : "var(--ink-2)" }}>
        {times(v)} <span style={{ font: ui("400 12px"), color: "var(--ink-3)", letterSpacing: 0 }}>usual trials</span>
      </span>
    </div>
  );
}

function PatternCell({ p, plotWidth, style }: { p: AdPattern; plotWidth: number; style: React.CSSProperties }) {
  const stat = PATTERN_STAT_LABEL[p.stat];
  const say =
    p.state === "waiting"
      ? `${p.videos} of ${p.needed} videos so far. A video counts once it has $100 of spend.`
      : p.state === "clear"
        ? `Videos with a higher ${stat} got ${more(p)} trials for the money.`
        : p.state === "hint"
          ? `Higher ${stat} is leaning towards ${more(p)} trials for the money. It could still be luck.`
          : null;
  return (
    <div style={{ minWidth: 0, ...style }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}>
        <span style={{ font: ui("650 13.5px"), color: "var(--ink)" }}>{cap1(stat)}</span>
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, font: ui("600 12.5px"), color: STATE[p.state].color }}>
          <StateGlyph state={p.state} />
          {STATE[p.state].word}
        </span>
      </div>
      <Plot p={p} width={plotWidth} />
      {p.low && p.high ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 6 }}>
          <Half label="Lower" n={p.low.videos} v={p.low.vsUsual} win={p.state === "clear" && p.direction === "down"} />
          <Half label="Higher" n={p.high.videos} v={p.high.vsUsual} win={p.state === "clear" && p.direction === "up"} right />
        </div>
      ) : (
        <div aria-hidden style={{ height: 4, borderRadius: 2, background: "var(--line-2)", marginTop: 12, overflow: "hidden" }}>
          <div style={{ width: `${Math.round((p.videos / p.needed) * 100)}%`, height: "100%", background: "var(--ink-3)" }} />
        </div>
      )}
      {say && <p style={{ margin: "8px 0 0", font: ui("400 12.5px/1.45"), color: p.state === "waiting" ? "var(--ink-3)" : "var(--ink-2)" }}>{say}</p>}
    </div>
  );
}

const names = (list: AdPattern[]) =>
  list.map((p, i) => (i === 0 ? cap1(PATTERN_STAT_LABEL[p.stat]) : PATTERN_STAT_LABEL[p.stat])).join(" and ");

/** The one-line answer: [bold part, the rest]. */
function verdict(list: AdPattern[], videos: number): [string, string] {
  const clear = list.filter((p) => p.state === "clear");
  const hint = list.filter((p) => p.state === "hint");
  if (clear.length === 1) {
    return [`${names(clear)} tracks with trials.`, `Videos with a higher ${PATTERN_STAT_LABEL[clear[0].stat]} got ${more(clear[0])} trials for the money.`];
  }
  if (clear.length > 1) return [`${names(clear)} track with trials.`, "Each one below says which way."];
  if (hint.length > 0) return ["Nothing clear yet.", `${names(hint)} ${hint.length > 1 ? "show" : "shows"} an early sign.`];
  if (list.every((p) => p.state === "waiting")) return ["Not enough videos yet.", `${videos} of ${list[0]?.needed ?? 0} so far.`];
  return [
    "Nothing tracks with trials yet.",
    `Across ${videos} videos, hook rate, hold rate and CTR show no clear link to trials for the money. You'll get a "Needs you" note when one does.`,
  ];
}

/** `width` is the card's, 0 until measured. Three plots across, or one column when tight. */
export function AdPatterns({ list, width }: { list: AdPattern[]; width: number }) {
  const videos = Math.max(0, ...list.map((p) => p.videos));
  const [head, rest] = verdict(list, videos);
  const row = width === 0 || width >= 760;
  // The plot is drawn at its real width, so its labels are 11px at any size.
  const inner = (width || 950) - 40;
  const plotWidth = Math.round(row ? (inner - 72) / 3 : Math.min(460, inner));
  return (
    <section
      id="ad-patterns"
      aria-label="What tracks with trials"
      style={{ minWidth: 0, borderTop: "1px solid var(--line)", marginTop: 14, padding: "16px 14px 0" }}
    >
      <div style={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", gap: "2px 8px" }}>
        <h4 style={{ margin: 0, font: ui("650 14px"), color: "var(--ink)" }}>What tracks with trials</h4>
        <span style={{ font: ui("400 12.5px"), color: "var(--ink-3)" }}>{plural(videos, "video")} · last 56 days</span>
      </div>
      <p style={{ margin: "8px 0 0", maxWidth: "90ch", font: ui("400 13.5px/1.45"), color: "var(--ink-2)" }}>
        <b style={{ fontWeight: 650, color: list.some((p) => p.state === "clear") ? "var(--accent-text)" : "var(--ink)" }}>{head}</b> {rest}
      </p>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: row ? "repeat(3, minmax(0, 1fr))" : "minmax(0, 1fr)",
          marginTop: 6,
          maxWidth: row ? undefined : 460,
        }}
      >
        {list.map((p, i) => (
          <PatternCell
            key={p.stat}
            p={p}
            plotWidth={plotWidth}
            style={
              row
                ? { padding: `12px ${i === list.length - 1 ? 0 : 18}px 0 ${i === 0 ? 0 : 18}px`, borderLeft: i ? "1px solid var(--line)" : "none" }
                : { padding: "12px 0 0", marginTop: 12, borderTop: "1px solid var(--line)" }
            }
          />
        ))}
      </div>
      <p style={{ margin: "14px 0 0", maxWidth: "110ch", font: ui("400 12px/1.5"), color: "var(--ink-3)" }}>
        Each dot is one video, bigger with more spend. 1x is the trials that spend usually buys in the same campaign. &quot;Tracks with&quot; is not &quot;causes&quot;: Meta chooses who sees each ad. Always the last 56 days, install campaigns left out.
      </p>
    </section>
  );
}

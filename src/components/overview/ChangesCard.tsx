"use client";

/**
 * Overview > What changed: daily trial starts (bars) with their 7-day average
 * (line), daily ad spend as a strip underneath on the same days, and numbered
 * pins for dated events with the events listed under the chart. Data from
 * GET /api/overview/changes (src/lib/overview-changes.ts).
 *
 * Drawn in real pixels from the measured width, like MrrPanel.
 */

import * as React from "react";
import { useElementWidth } from "@/lib/useElementWidth";
import { addDays, pickPins, staggerRows, type ChangeDay, type ChangesPayload, type PinDate } from "@/lib/overview-changes";
import { Card, Segmented } from "../porcelain";
import { fmtMoney, fmtNum, shortDay } from "./shared";

type Range = "8w" | "4w";

const PIN_ROW = 20; // one row of pins; rows are added when labels would touch
const PIN_GAP = 20; // pin centres closer than this go on another row (pins are 18px)
const PIN_H = 2 * PIN_ROW;
const PLOT_H = 150;
const GAP_H = 12;
const SPEND_H = 34;
const AXIS_H = 22;
const PAD_L = 34;
const PAD_R = 6;
const HEIGHT = PIN_H + PLOT_H + GAP_H + SPEND_H + AXIS_H;

/** 1, 2 or 5 times a power of ten, at or above `v`. */
function niceMax(v: number): number {
  if (v <= 0) return 10;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function shortMoney(n: number): string {
  return n >= 1000 ? `$${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : fmtMoney(n);
}

function longDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

const label12: React.CSSProperties = { font: "400 12px var(--font-ui)", fill: "var(--ink-3)" } as React.CSSProperties;

export function ChangesCard({
  data,
  error,
  loading,
  tiles,
  style,
}: {
  data: ChangesPayload | null;
  error: string | null;
  loading: boolean;
  /**
   * The strip's trial numbers and the day they are for, so yesterday's and
   * today's bars match the tiles exactly. Matched by date, never position.
   */
  tiles: { yesterdayDate: string; yesterday: number; today: number | null } | null;
  style?: React.CSSProperties;
}) {
  const [range, setRange] = React.useState<Range>("8w");
  const [showAll, setShowAll] = React.useState(false);
  const [ref, width] = useElementWidth<HTMLDivElement>();

  const days: ChangeDay[] = React.useMemo(() => {
    if (!data) return [];
    const all = data.days.map((d) => {
      // The tiles and this card are cached separately; the tiles win.
      if (!tiles) return d;
      if (!d.partial && d.date === tiles.yesterdayDate) return { ...d, trials: tiles.yesterday };
      if (d.partial && tiles.today != null && d.date === addDays(tiles.yesterdayDate, 1)) return { ...d, trials: tiles.today };
      return d;
    });
    return range === "4w" ? all.slice(-29) : all;
  }, [data, range, tiles]);

  const from = days[0]?.date ?? "";
  const picked = data ? pickPins(data.events, from) : { pins: [], dates: [], total: 0 };
  const more = picked.total - picked.pins.length;

  return (
    <Card pad="16px 18px 14px" style={{ minWidth: 0, ...style }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 6 }}>
        <h3 style={{ font: "650 16px var(--font-ui)", margin: 0, color: "var(--ink)" }}>What changed</h3>
        <Legend />
        <span style={{ marginLeft: "auto" }}>
          <Segmented
            size="sm"
            value={range}
            onChange={(v) => setRange(v as Range)}
            options={[
              { value: "8w", label: "8 weeks" },
              { value: "4w", label: "4 weeks" },
            ]}
          />
        </span>
      </div>

      <div ref={ref} style={{ position: "relative", minWidth: 0 }}>
        {!data ? (
          <div
            style={{
              height: HEIGHT,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              font: "400 13px var(--font-ui)",
              color: "var(--ink-3)",
            }}
          >
            {loading ? "Loading…" : `Couldn't load this chart${error ? `: ${error}` : "."}`}
          </div>
        ) : (
          width > 0 && <Chart days={days} pins={picked.pins} width={width} />
        )}
      </div>

      {data && picked.pins.length > 0 && (
        <EventList dates={showAll ? picked.dates : picked.pins} expanded={showAll} wide={width >= 520} />
      )}
      {data && picked.total === 0 && (
        <div style={{ font: "400 13px var(--font-ui)", color: "var(--ink-3)", padding: "8px 0 2px" }}>
          No dated changes in this window. Tests and shipped changes come from the Experiments log.
        </div>
      )}
      {data && more > 0 && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll((s) => !s)}
          style={{
            background: "none",
            border: "none",
            padding: "6px 0 0",
            minHeight: 0,
            font: "500 12.5px var(--font-ui)",
            color: "var(--ink-3)",
            textDecoration: "underline",
            cursor: "pointer",
          }}
        >
          {showAll ? "Show fewer" : `Show all ${picked.total}`}
        </button>
      )}

      {data && (
        <div style={{ font: "400 12px/1.5 var(--font-ui)", color: "var(--ink-3)", marginTop: 8 }}>
          Trial starts by Eastern day. Ad spend is Meta&apos;s, from the daily sync
          {data.spendThrough ? ` (through ${shortDay(data.spendThrough)})` : ""}, so a day can differ a little from the
          Paid card&apos;s live figure; blank days have no synced spend.
          {data.errors.length > 0 && ` Couldn't load: ${data.errors.map((e) => e.split(":")[0]).join(", ")}.`}
        </div>
      )}
    </Card>
  );
}

function Legend() {
  const item = (swatch: React.ReactNode, text: string) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
      {swatch}
      {text}
    </span>
  );
  const box = (bg: string, extra?: React.CSSProperties) => (
    <span style={{ width: 10, height: 10, borderRadius: 2, background: bg, display: "inline-block", ...extra }} />
  );
  return (
    <span style={{ display: "inline-flex", gap: 12, flexWrap: "wrap", font: "400 12px var(--font-ui)", color: "var(--ink-3)" }}>
      {item(box("var(--chart-bar)", { opacity: 0.55 }), "Trial starts")}
      {item(<span style={{ width: 14, height: 2, background: "var(--chart-line)", display: "inline-block" }} />, "7-day average")}
      {item(box("var(--ink-4)", { opacity: 0.6 }), "Ad spend")}
      {item(box("transparent", { border: "1px dashed var(--ink-3)" }), "Today so far")}
    </span>
  );
}

function Chart({ days, pins: pinDates, width }: { days: ChangeDay[]; pins: PinDate[]; width: number }) {
  const [hover, setHover] = React.useState<number | null>(null);
  const n = days.length;
  const step = (width - PAD_L - PAD_R) / Math.max(n, 1);
  const barW = Math.max(1, Math.min(14, step * 0.72));
  const cx = (i: number) => PAD_L + step * i + step / 2;

  const tMax = niceMax(Math.max(0, ...days.map((d) => Math.max(d.trials ?? 0, d.avg7 ?? 0))));
  // Pins, one per date; any that would touch go on another row.
  const idx = new Map(days.map((d, i) => [d.date, i]));
  const placed = pinDates
    .map((p) => ({ p, i: idx.get(p.date) }))
    .filter((q): q is { p: PinDate; i: number } => q.i != null);
  const rows = staggerRows(
    placed.map((q) => cx(q.i)),
    PIN_GAP,
  );
  const pinH = Math.max(PIN_H, (Math.max(0, ...rows) + 1) * PIN_ROW);
  const height = HEIGHT - PIN_H + pinH;
  const pins = placed.map((q, k) => ({ id: q.p.date, n: q.p.n, x: cx(q.i), y: pinH - PIN_ROW / 2 - rows[k] * PIN_ROW }));

  const plotTop = pinH;
  const plotBottom = pinH + PLOT_H;
  const yT = (v: number) => plotBottom - (v / tMax) * PLOT_H;

  const sMax = Math.max(0, ...days.map((d) => d.spend ?? 0));
  const spendTop = plotBottom + GAP_H;
  const spendBottom = spendTop + SPEND_H;
  const hS = (v: number) => (sMax > 0 ? (v / sMax) * SPEND_H : 0);

  // 7-day average as line segments, broken where it is missing.
  const segments: string[] = [];
  let cur: string[] = [];
  days.forEach((d, i) => {
    if (d.avg7 == null || d.partial) {
      if (cur.length > 1) segments.push(cur.join(" "));
      cur = [];
    } else cur.push(`${cx(i).toFixed(1)},${yT(d.avg7).toFixed(1)}`);
  });
  if (cur.length > 1) segments.push(cur.join(" "));

  // About five date labels, counted back from the newest complete day.
  const every = n > 35 ? 14 : 7;
  const ticks: number[] = [];
  for (let i = n - 2; i >= 0; i -= every) ticks.push(i);

  const active = hover != null ? days[hover] : null;
  const pick = (clientX: number, el: Element) => {
    const x = clientX - el.getBoundingClientRect().left;
    const i = Math.floor((x - PAD_L) / step);
    setHover(i >= 0 && i < n ? i : null);
  };

  return (
    <div style={{ position: "relative" }}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="Daily trial starts and ad spend. Use the arrow keys to read each day."
        tabIndex={0}
        style={{ display: "block", overflow: "visible", outline: "none" }}
        onMouseMove={(e) => pick(e.clientX, e.currentTarget)}
        onMouseLeave={() => setHover(null)}
        onFocus={() => setHover((h) => h ?? n - 2)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? n - 1) - 1));
          else if (e.key === "ArrowRight") setHover((h) => Math.min(n - 1, (h ?? n - 2) + 1));
          else return;
          e.preventDefault();
        }}
      >
        {/* grid + y labels */}
        {[0, tMax / 2, tMax].map((t) => (
          <g key={t}>
            <line x1={PAD_L} x2={width - PAD_R} y1={yT(t)} y2={yT(t)} stroke="var(--chart-grid)" strokeWidth={1} />
            <text x={PAD_L - 6} y={yT(t) + 4} textAnchor="end" style={label12}>
              {fmtNum(t)}
            </text>
          </g>
        ))}
        <line x1={PAD_L} x2={width - PAD_R} y1={spendBottom} y2={spendBottom} stroke="var(--chart-grid)" strokeWidth={1} />
        {sMax > 0 && (
          <text x={PAD_L - 6} y={spendTop + 10} textAnchor="end" style={label12}>
            {shortMoney(sMax)}
          </text>
        )}

        {hover != null && (
          <rect x={cx(hover) - step / 2} y={plotTop} width={step} height={spendBottom - plotTop} rx={3} fill="var(--surface-2)" />
        )}

        {/* event lines under the bars' tops */}
        {pins.map((p) => (
          <line
            key={`l${p.id}`}
            x1={p.x}
            x2={p.x}
            y1={p.y + 9}
            y2={spendBottom}
            stroke="var(--ink-3)"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        ))}

        {days.map((d, i) => {
          const x = cx(i) - barW / 2;
          return (
            <g key={d.date}>
              {d.trials != null && (
                <rect
                  x={x}
                  y={yT(d.trials)}
                  width={barW}
                  height={Math.max(0, plotBottom - yT(d.trials))}
                  rx={1.5}
                  fill="var(--chart-bar)"
                  fillOpacity={d.partial ? 0.18 : hover === i ? 0.9 : 0.55}
                  stroke={d.partial ? "var(--ink-3)" : "none"}
                  strokeDasharray={d.partial ? "2 2" : undefined}
                />
              )}
              {d.spend != null && d.spend > 0 && (
                <rect
                  x={x}
                  y={spendBottom - hS(d.spend)}
                  width={barW}
                  height={hS(d.spend)}
                  rx={1}
                  fill="var(--ink-4)"
                  fillOpacity={hover === i ? 0.95 : 0.6}
                />
              )}
            </g>
          );
        })}

        {segments.map((pts, k) => (
          <polyline key={k} points={pts} fill="none" stroke="var(--chart-line)" strokeWidth={2} strokeLinejoin="round" />
        ))}

        {pins.map((p) => (
          <g key={`p${p.id}`}>
            <circle cx={p.x} cy={p.y} r={9} fill="var(--ink)" />
            <text
              x={p.x}
              y={p.y + 4}
              textAnchor="middle"
              style={{ font: "700 12px var(--font-ui)", fill: "var(--surface)" } as React.CSSProperties}
            >
              {p.n}
            </text>
          </g>
        ))}

        {ticks.map((i) => (
          <text
            key={i}
            x={Math.min(Math.max(cx(i), PAD_L + 18), width - PAD_R - 18)}
            y={height - 4}
            textAnchor="middle"
            style={label12}
          >
            {shortDay(days[i].date)}
          </text>
        ))}
      </svg>

      {active && hover != null && (
        <div
          role="status"
          style={{
            position: "absolute",
            top: 0,
            left: Math.min(Math.max(cx(hover) - 90, 0), Math.max(width - 180, 0)),
            width: 180,
            padding: "6px 9px",
            borderRadius: 8,
            background: "var(--surface)",
            boxShadow: "var(--shadow-md)",
            border: "1px solid var(--line)",
            font: "400 12px/1.45 var(--font-ui)",
            color: "var(--ink-2)",
            pointerEvents: "none",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          <div style={{ fontWeight: 650, color: "var(--ink)" }}>
            {longDay(active.date)}
            {active.partial ? ", so far" : ""}
          </div>
          <div>{active.trials != null ? `${fmtNum(active.trials)} trial starts` : "No trial data"}</div>
          {!active.partial && (
            <div>{active.spend != null ? `${fmtMoney(active.spend)} ad spend` : "No synced spend"}</div>
          )}
          {active.avg7 != null && <div>7-day average {(Math.round(active.avg7 * 10) / 10).toLocaleString("en-US")}</div>}
        </div>
      )}
    </div>
  );
}

/**
 * The pinned dates, or every date when expanded. A pinned date shows its
 * lead event and "+N more"; expanded, every event that day is listed.
 */
function EventList({ dates, expanded, wide }: { dates: PinDate[]; expanded: boolean; wide: boolean }) {
  return (
    <ol
      style={{
        listStyle: "none",
        margin: "6px 0 0",
        padding: 0,
        display: "grid",
        gridTemplateColumns: wide ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)",
        gap: "6px 18px",
      }}
    >
      {dates.map((d) => {
        const extra = d.events.length - 1;
        return (
          <li key={d.date} style={{ display: "flex", gap: 8, alignItems: "flex-start", minWidth: 0 }}>
            <span
              aria-label={d.n != null ? `Pin ${d.n}` : undefined}
              style={{
                flex: "none",
                width: 18,
                height: 18,
                borderRadius: 999,
                boxSizing: "border-box",
                background: d.n != null ? "var(--ink)" : "transparent",
                border: d.n != null ? "none" : "1.5px solid var(--ink-4)",
                color: "var(--surface)",
                font: "700 12px/18px var(--font-ui)",
                textAlign: "center",
                marginTop: 1,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {d.n ?? ""}
            </span>
            <span
              title={`${d.events.map((e) => e.text).join("; ")}, ${shortDay(d.date)}`}
              style={{
                minWidth: 0,
                font: "400 13px/1.4 var(--font-ui)",
                color: d.n != null ? "var(--ink)" : "var(--ink-2)",
                ...(expanded
                  ? {}
                  : { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" as const, overflow: "hidden" }),
              }}
            >
              {expanded ? (
                // Everything that day, one per line, never clipped.
                <>
                  <span style={{ color: "var(--ink-3)" }}>{shortDay(d.date)}</span>
                  {d.events.map((e) => (
                    <span key={e.id} style={{ display: "block" }}>
                      {e.text}
                    </span>
                  ))}
                </>
              ) : (
                <>
                  {d.lead.text}
                  {extra > 0 && <span style={{ color: "var(--ink-3)" }}> +{extra} more</span>}{" "}
                  <span style={{ color: "var(--ink-3)" }}>{shortDay(d.date)}</span>
                </>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

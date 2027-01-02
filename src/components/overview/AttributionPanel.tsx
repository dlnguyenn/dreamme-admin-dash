"use client";

/**
 * Where signups say they heard about us — today, or any of the last 30 days.
 *
 * The panel compares SHARE OF MIX rather than raw counts, and says which mode
 * it is in. Today is a partial day: at 3pm Eastern every count sits well below
 * a full-day average, so a count-vs-count read would show every source
 * collapsing, every afternoon (the false alarm migration 0060 killed on the
 * trials tile). On 2026-08-07 that distinction was the whole story: TikTok's
 * 35 looked catastrophic next to an 85.7/day average, while its share — 24.8%
 * vs 34.5% — showed a real but much smaller dip, and Facebook, equally "down"
 * on count, was flat. A stepped-back day IS complete, so its counts are
 * honest; the header says so rather than letting the meaning shift silently.
 *
 * Each day is compared against the 7 days immediately before IT, never a
 * trailing week from today. See attributionForDay in src/lib/overview.ts.
 *
 * The table speaks in people, not shares: "usual" is the prior week's mix
 * applied to this day's answers, so it stays a share comparison underneath
 * (src/lib/attribution-reading.ts) without asking anyone to read two
 * percentages and a point change. The sentence on top only names a source when
 * the gap is bigger than chance.
 *
 * History loads from /api/overview/attribution once after first paint —
 * /api/overview is polled on a timer and must not carry ~11,000 raw rows.
 */

import * as React from "react";
import { useIsMobile } from "@/lib/useIsMobile";
import type { AttributionSection, AttributionSeries } from "@/lib/overview";
import { describeStarts, readSource, summarizeAttribution } from "@/lib/attribution-reading";
import { Icons } from "../Icons";
import { Card, SectionHeader } from "../porcelain";
import { EmptyState, fmtNum, fmtPct, referralLabel } from "./shared";

/**
 * The series costs ~11,000 rows server-side, so it is cached per module and
 * shared by every caller for CACHE_TTL_MS.
 *
 * This is not just an optimisation: React StrictMode double-invokes effects
 * in development, and any remount (tab away and back) would otherwise pull
 * the whole window again. Caching the PROMISE — not just the result — also
 * collapses two concurrent mounts into one request.
 *
 * A TTL rather than forever, so the series' own "today" entry keeps up as the
 * day accumulates and rolls over at Eastern midnight.
 */
const CACHE_TTL_MS = 5 * 60_000;
let seriesCache: { at: number; promise: Promise<AttributionSeries | null> } | null = null;

function loadSeries(): Promise<AttributionSeries | null> {
  if (seriesCache && Date.now() - seriesCache.at < CACHE_TTL_MS) {
    return seriesCache.promise;
  }
  const promise = (async () => {
    try {
      const res = await fetch("/api/overview/attribution", { cache: "no-store" });
      const body = (await res.json()) as
        | ({ ok: true } & AttributionSeries)
        | { ok: false; error: string };
      return body.ok ? body : null;
    } catch {
      return null; // history unavailable — today still renders
    }
  })();
  seriesCache = { at: Date.now(), promise };
  return promise;
}

function StepButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      style={{
        width: 28,
        height: 28,
        borderRadius: 8,
        border: "1px solid var(--line)",
        background: "var(--surface)",
        color: disabled ? "var(--ink-4)" : "var(--ink-2)",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.45 : 1,
        font: "600 13px var(--font-ui)",
        lineHeight: 1,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flex: "none",
      }}
    >
      {children}
    </button>
  );
}

const head: React.CSSProperties = {
  textAlign: "left",
  padding: "0 12px 6px 0",
  font: "500 12.5px var(--font-ui)",
  color: "var(--ink-3)",
  whiteSpace: "nowrap",
};

const cell: React.CSSProperties = {
  padding: "6px 12px 6px 0",
  fontFamily: "var(--font-ui)",
  fontSize: 14,
  lineHeight: 1.3,
  color: "var(--ink-2)",
};

function gapWords(gap: number): string {
  if (gap === 0) return "Same";
  return `${Math.abs(gap)} ${gap > 0 ? "more" : "fewer"}`;
}

/** "4 of 14 (29%)". A failed lookup is a dash, never a confident 0. */
function outOf(n: number | null, signups: number, ratePct: number | null, isMobile: boolean): string {
  if (n == null) return "—";
  if (isMobile || signups === 0) return fmtNum(n);
  return `${fmtNum(n)} of ${fmtNum(signups)}${ratePct != null ? ` (${fmtPct(ratePct, 0)})` : ""}`;
}

/** Where a day's trials or direct buys came from, beyond that day's own signups. */
function eventSplit(fromEarlier: number | null, unattributed: number | null): string {
  const earlier = fromEarlier ?? 0;
  const orphans = unattributed ?? 0;
  const parts = [
    earlier > 0 ? `${fmtNum(earlier)} from people who signed up earlier` : null,
    orphans > 0 ? `${fmtNum(orphans)} without an account` : null,
  ].filter(Boolean);
  return parts.length ? `, including ${parts.join(" and ")}` : "";
}

/** "Today" / "Yesterday" / "Wed Aug 5" — parsed as a plain calendar date. */
function dayLabel(day: string, todayIso: string, offset: number): string {
  if (day === todayIso) return "Today";
  if (offset === 1) return "Yesterday";
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function AttributionPanel({
  attribution,
}: {
  attribution: AttributionSection | null;
}) {
  const isMobile = useIsMobile();
  const [series, setSeries] = React.useState<AttributionSeries | null>(null);
  /** 0 = today, 1 = yesterday, … */
  const [offset, setOffset] = React.useState(0);

  // After first paint, not during it. Failure is silent: the panel keeps
  // working on today's data from the main payload, it just can't step back.
  React.useEffect(() => {
    let alive = true;
    loadSeries().then((s) => {
      if (alive && s) setSeries(s);
    });
    return () => {
      alive = false;
    };
  }, []);

  const days = series?.days ?? [];
  const todayIso = days.length ? days[days.length - 1] : null;
  const selectedDay = todayIso ? days[days.length - 1 - offset] : null;
  const isToday = offset === 0;

  // Today comes from the POLLED payload, not the series. The series is
  // fetched once per mount and cached, so preferring its "today" entry would
  // freeze the live day at page-load time while the rest of the page kept
  // refreshing every 120s — stale in the one place that actually moves.
  // Past days are complete and never change, so the series owns those.
  const viewing = isToday
    ? (attribution ?? (selectedDay ? (series?.byDay[selectedDay] ?? null) : null))
    : (selectedDay ? (series?.byDay[selectedDay] ?? null) : null);

  if (!viewing) {
    return (
      <>
        <SectionHeader family="info" icon="Flag" title="Where they heard about us" />
        <Card>
          <EmptyState title="Couldn't load attribution">
            The overview API returned an error for this section.
          </EmptyState>
        </Card>
      </>
    );
  }

  const canStepBack = series != null && offset < days.length - 1;
  const canStepForward = offset > 0;
  const most = Math.max(1, ...viewing.rows.map((r) => r.today));
  const signups = viewing.todayTotal + viewing.unansweredToday;
  const started = describeStarts(viewing, offset <= 1);
  const usualBasis = `Usual is the past 7 days' mix, applied to ${
    isToday ? "today's" : "that day's"
  } ${fmtNum(viewing.todayTotal)} answers`;

  return (
    <>
      <SectionHeader
        family="info"
        icon="Flag"
        title="Where they heard about us"
        right={
          series ? (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                font: "500 12.5px var(--font-ui)",
                color: "var(--ink-2)",
              }}
            >
              <StepButton
                label="Previous day"
                onClick={() => setOffset((o) => o + 1)}
                disabled={!canStepBack}
              >
                <Icons.ChevronLeft size={14} />
              </StepButton>
              <span
                style={{
                  minWidth: 86,
                  textAlign: "center",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {selectedDay && todayIso
                  ? dayLabel(selectedDay, todayIso, offset)
                  : "Today"}
              </span>
              <StepButton
                label="Next day"
                onClick={() => setOffset((o) => Math.max(0, o - 1))}
                disabled={!canStepForward}
              >
                <Icons.ChevronRight size={14} />
              </StepButton>
            </span>
          ) : undefined
        }
      />
      <Card pad={isMobile ? "16px 16px" : "20px 22px"}>
        {viewing.rows.length === 0 ? (
          <EmptyState title={isToday ? "No signups yet today" : "No signups that day"}>
            {isToday
              ? "Nobody has answered the onboarding question since Eastern midnight."
              : "No answered signups were recorded on this day."}
          </EmptyState>
        ) : (
          <>
            <p
              style={{
                font: "600 15px/1.45 var(--font-ui)",
                color: "var(--ink)",
                margin: 0,
                textWrap: "pretty",
              }}
            >
              {summarizeAttribution(viewing, isToday, referralLabel)}
            </p>

            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                marginTop: 12,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <thead>
                <tr>
                  <th scope="col" style={{ ...head, width: isMobile ? undefined : 150 }}>
                    Source
                  </th>
                  <th scope="col" style={head}>
                    Signups
                  </th>
                  <th scope="col" style={{ ...head, width: isMobile ? undefined : 140 }}>
                    {isMobile ? "Trial" : "Started a trial"}
                  </th>
                  <th scope="col" style={{ ...head, width: isMobile ? undefined : 140 }}>
                    {isMobile ? "Bought" : "Bought directly"}
                  </th>
                  <th scope="col" style={{ ...head, width: isMobile ? undefined : 180, paddingRight: 0 }}>
                    {isMobile ? "Vs usual" : "Compared with usual"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {viewing.rows.map((r) => {
                  const reading = readSource(r, viewing);
                  // None came and none were due: nothing to read in the row.
                  if (r.today === 0 && reading.usual === 0) return null;
                  return (
                    <tr key={r.source}>
                      <th
                        scope="row"
                        style={{ ...cell, fontWeight: 500, color: "var(--ink)", textAlign: "left" }}
                      >
                        {referralLabel(r.source)}
                      </th>

                      <td style={cell}>
                        <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                          <span style={{ minWidth: 26, fontWeight: 650, color: "var(--ink)" }}>
                            {fmtNum(r.today)}
                          </span>
                          {!isMobile && (
                            <span aria-hidden="true" style={{ flex: 1, marginRight: 24 }}>
                              <span
                                style={{
                                  display: "block",
                                  width: `${(r.today / most) * 100}%`,
                                  height: 8,
                                  borderRadius: 4,
                                  background: "var(--chart-bar)",
                                }}
                              />
                            </span>
                          )}
                        </span>
                      </td>

                      <td style={cell}>{outOf(r.trials, r.today, r.trialRatePct, isMobile)}</td>
                      <td style={cell}>{outOf(r.direct, r.today, r.directRatePct, isMobile)}</td>

                      <td style={{ ...cell, paddingRight: 0 }}>
                        {reading.gap == null ? (
                          "—"
                        ) : (
                          <>
                            <span
                              style={
                                reading.standsOut
                                  ? {
                                      fontWeight: 650,
                                      color:
                                        reading.gap > 0
                                          ? "var(--success-text)"
                                          : "var(--warning-text)",
                                    }
                                  : undefined
                              }
                            >
                              {gapWords(reading.gap)}
                            </span>
                            {!isMobile && reading.gap !== 0 && (
                              <> (usually {fmtNum(reading.usual)})</>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div
              style={{
                marginTop: 14,
                display: "grid",
                gap: 4,
                font: "400 13px/1.5 var(--font-ui)",
                color: "var(--ink-2)",
              }}
            >
              {/* Cohort-based: trials and direct buys from everyone who signed up that day,
                  including the ~1% who skipped the source question. It will
                  NOT match the "Trials today" tile, which counts trial EVENTS
                  on the date across every cohort. Cohorts keep converting for
                  ~2 days, so the newest ones read low until they mature. */}
              <span>
                {started.lead && (
                  <strong style={{ fontWeight: 650, color: "var(--ink)" }}>{started.lead} </strong>
                )}
                {started.rest}
              </span>

              {/* Reconciliation with the "Trials today" tile. Without this the
                  two numbers read as a bug (2026-08-07: tile said 46, cohort
                  said 37). */}
              {viewing.trialEventsOnDay != null &&
                viewing.trialEventsOnDay !== viewing.trialsTotal && (
                  <span>
                    {isToday ? "The Trials today tile says " : "Trials started that day: "}
                    {fmtNum(viewing.trialEventsOnDay)}
                    {eventSplit(viewing.trialEventsFromEarlierCohorts, viewing.trialEventsUnattributed)}.
                  </span>
                )}

              {/* Same, against the Direct buys row in Paid. */}
              {viewing.directEventsOnDay != null &&
                viewing.directEventsOnDay !== viewing.directTotal && (
                  <span>
                    {isToday ? "Direct buys so far today: " : "Direct buys that day: "}
                    {fmtNum(viewing.directEventsOnDay)}
                    {eventSplit(viewing.directEventsFromEarlierCohorts, viewing.directEventsUnattributed)}.
                  </span>
                )}

              <span>
                {usualBasis}
                {viewing.unansweredToday > 0 && (
                  <>
                    . {fmtNum(viewing.unansweredToday)}{" "}
                    {viewing.unansweredToday === 1 ? "person" : "people"} skipped the question
                  </>
                )}
                .
              </span>
            </div>
          </>
        )}
      </Card>
    </>
  );
}

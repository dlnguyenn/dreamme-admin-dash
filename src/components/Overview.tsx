"use client";

/**
 * Overview — the landing screen. The first screen answers four things
 * without scrolling: what needs you today, trials and revenue, whether ad
 * spend is working, and what changed. The existing panels follow below.
 *
 * Most of it comes from GET /api/overview, because several of the tables
 * behind it (support_threads, social_posts, slideshow_batches) are
 * service-role only and have no anon read policy. Trial insights and the
 * "What changed" chart have their own routes and never block the page.
 */

import * as React from "react";
import type { DashId } from "./Shell";
import { Icons } from "./Icons";
import { useIsMobile } from "@/lib/useIsMobile";
import { useElementWidth } from "@/lib/useElementWidth";
import type { OverviewPayload } from "@/lib/overview";
import type { ChangesPayload } from "@/lib/overview-changes";
import { patternAlerts, type OverviewAdsPayload } from "@/lib/overview-ads";
import {
  overviewLayout,
  STRIP_COLUMNS,
  verdictLine,
  type NeedsYouCounts,
  type OverviewLayout,
} from "@/lib/overview-first-screen";
import { DOUBLESPEED_PAUSED } from "@/lib/doublespeedPause";
import { Card, ErrorBanner, StatStrip, type Family } from "./porcelain";
import { ViewsPanel } from "./overview/ViewsPanel";
import { AttributionPanel } from "./overview/AttributionPanel";
import { MorningPanel } from "./overview/MorningPanel";
import { PaidPanel } from "./overview/PaidPanel";
import { AdsPanel } from "./overview/AdsPanel";
import { MrrPanel } from "./overview/MrrPanel";
import { NeedsAttention } from "./overview/NeedsAttention";
import { ChangesCard } from "./overview/ChangesCard";
import {
  OpsPanel,
  QueuePanel,
  SupportPanel,
  TodayPanel,
  TopPostsPanel,
} from "./overview/panels";
import { fmtMoney, fmtNum, relTime } from "./overview/shared";
import { ExperimentsPanel } from "./overview/ExperimentsPanel";
import { CompetitorsPanel } from "./overview/CompetitorsPanel";
import { CreatorsPanel } from "./overview/CreatorsPanel";
import { TRIAL_PANEL_ID, TrialInsightPanel, type TrialPanel } from "./overview/TrialInsightPanel";
import type { TrialInsights } from "@/lib/trial-insights";

const REFRESH_MS = 120_000;

/**
 * Sections the Overview can hide. Stored per browser; organic views and top
 * posts start hidden because Doublespeed is paused and they read stale.
 */
type SectionId =
  | "changes"
  | "mrr"
  | "attribution"
  | "paid"
  | "ads"
  | "competitors"
  | "experiments"
  | "creators"
  | "views"
  | "morning"
  | "today"
  | "queue"
  | "support"
  | "ops"
  | "topPosts";

const SECTION_LABELS: Record<SectionId, string> = {
  changes: "What changed",
  mrr: "MRR growth",
  attribution: "Where they heard about us",
  paid: "Paid",
  ads: "Ad performance",
  competitors: "Competitor ads",
  experiments: "Experiments",
  creators: "Creators",
  views: "Organic views",
  morning: "This morning’s posts",
  today: "Going out today",
  queue: "Account queue",
  support: "Support",
  ops: "Pipeline health",
  topPosts: "Top posts",
};

const DOUBLESPEED_ONLY = new Set<SectionId>(["morning", "today", "queue"]);
const SECTION_ORDER = (Object.keys(SECTION_LABELS) as SectionId[]).filter(
  (id) => !(DOUBLESPEED_PAUSED && DOUBLESPEED_ONLY.has(id)),
);
const DEFAULT_HIDDEN: SectionId[] = ["views", "topPosts"];
const HIDDEN_KEY = "dad.overview.hidden.v1";

function useHiddenSections() {
  const [hidden, setHidden] = React.useState<Set<SectionId>>(() => new Set(DEFAULT_HIDDEN));
  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(HIDDEN_KEY);
      if (raw) {
        const ids = (JSON.parse(raw) as string[]).filter(
          (x): x is SectionId => x in SECTION_LABELS,
        );
        setHidden(new Set(ids));
      }
    } catch {
      // private window or blocked storage: keep the defaults
    }
  }, []);
  const toggle = React.useCallback((id: SectionId) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
      } catch {
        // not persisted, still applies for this visit
      }
      return next;
    });
  }, []);
  return { hidden, toggle };
}

function SectionsMenu({
  hidden,
  onToggle,
}: {
  hidden: Set<SectionId>;
  onToggle: (id: SectionId) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const hiddenCount = SECTION_ORDER.filter((id) => hidden.has(id)).length;
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 7,
          padding: "8px 14px",
          borderRadius: 999,
          border: "1px solid var(--line-2)",
          background: open ? "var(--neutral-soft)" : "transparent",
          font: "600 13px var(--font-ui)",
          color: "var(--ink-2)",
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        <Icons.Layers size={14} stroke="currentColor" />
        Sections{hiddenCount > 0 ? ` · ${hiddenCount} hidden` : ""}
      </button>
      {open && (
        <div
          role="menu"
          style={{
            position: "absolute",
            right: 0,
            top: "calc(100% + 6px)",
            zIndex: 30,
            minWidth: 240,
            background: "var(--surface)",
            border: "1px solid var(--line-2)",
            borderRadius: 12,
            boxShadow: "var(--shadow-card)",
            padding: 6,
          }}
        >
          <div
            style={{
              font: "650 12px var(--font-ui)",
              color: "var(--ink-3)",
              padding: "6px 10px 4px",
            }}
          >
            Show on Overview
          </div>
          {SECTION_ORDER.map((id) => (
            <label
              key={id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "8px 10px",
                borderRadius: 8,
                font: "500 13px var(--font-ui)",
                color: "var(--ink)",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={!hidden.has(id)}
                onChange={() => onToggle(id)}
                style={{ accentColor: "var(--accent)", width: 15, height: 15, margin: 0 }}
              />
              {SECTION_LABELS[id]}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/** A lower card's outer element, tagged so a browser check can find and measure it. */
function OvCard({ id, children }: { id: string; children: React.ReactNode }) {
  return <div data-ov-card={id}>{children}</div>;
}

/** Two columns when wide, collapsing to one when a side has nothing shown. */
function TwoCol({
  left,
  right,
  narrow,
}: {
  left: React.ReactNode[];
  right: React.ReactNode[];
  narrow: boolean;
}) {
  const l = left.filter(Boolean);
  const r = right.filter(Boolean);
  if (l.length === 0 && r.length === 0) return null;
  const single = narrow || l.length === 0 || r.length === 0;
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: single ? "minmax(0, 1fr)" : "minmax(0, 1fr) minmax(0, 1fr)",
        gap: single ? 0 : 24,
        alignItems: "start",
      }}
    >
      {l.length > 0 && <div style={{ minWidth: 0 }}>{l}</div>}
      {r.length > 0 && <div style={{ minWidth: 0 }}>{r}</div>}
    </div>
  );
}

/**
 * Manual poll. The screen already refreshes on a 2-minute timer, but trial
 * starts land in rc_events within seconds of happening, so when you're watching
 * the number you want it now rather than up to two minutes from now.
 */
function RefreshButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  const [hover, setHover] = React.useState(false);
  return (
    <button
      onClick={onClick}
      disabled={busy}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        padding: "8px 14px",
        borderRadius: 999,
        border: `1px solid ${hover && !busy ? "var(--ink-4)" : "var(--line-2)"}`,
        background: hover && !busy ? "var(--neutral-soft)" : "transparent",
        font: "600 13px var(--font-ui)",
        color: busy ? "var(--ink-4)" : "var(--ink-2)",
        cursor: busy ? "default" : "pointer",
        transition: "background 140ms ease, border-color 140ms ease",
        whiteSpace: "nowrap",
      }}
    >
      <span
        style={{
          display: "inline-flex",
          animation: busy ? "spin 900ms linear infinite" : "none",
        }}
      >
        <Icons.Refresh size={14} stroke="currentColor" />
      </span>
      {busy ? "Refreshing…" : "Refresh"}
    </button>
  );
}


const signedMoney = (n: number) => `${n < 0 ? "−" : "+"}${fmtMoney(Math.abs(n))}`;
const signedNum = (n: number) => `${n < 0 ? "−" : "+"}${fmtNum(Math.abs(n))}`;
const signFamily = (n: number): Family => (n > 0 ? "success" : n < 0 ? "danger" : "neutral");
const oneDp = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-US");

/**
 * Compact title row: the page name, the one-line read (verdictLine, from
 * numbers on this page) and the controls. Overview's own, not PageHeader.
 */
function TitleRow({
  verdict,
  updated,
  layout,
  controls,
}: {
  verdict: string[];
  updated: string | null;
  layout: OverviewLayout;
  controls: React.ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "8px 16px",
        flexWrap: "wrap",
        marginBottom: 14,
        minHeight: 48,
      }}
    >
      <div style={{ minWidth: 0, flex: layout === "narrow" ? "1 1 100%" : "1 1 auto" }}>
        <h1 style={{ font: "700 25px/1.2 var(--font-display)", margin: 0, color: "var(--ink)" }}>Overview</h1>
        {verdict.length > 0 && (
          <p style={{ margin: "3px 0 0", font: "400 14px/1.4 var(--font-ui)", color: "var(--ink-2)" }}>
            <span style={{ fontWeight: 600, color: "var(--ink)" }}>{verdict[0]}</span>
            {verdict[1] ? ` ${verdict[1]}` : ""}
          </p>
        )}
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {updated && (
          <span title="Refreshes every 2 minutes" style={{ font: "400 12.5px var(--font-ui)", color: "var(--ink-3)", whiteSpace: "nowrap" }}>
            {updated}
          </span>
        )}
        {controls}
      </div>
    </div>
  );
}

export function Overview({
  onNavigate,
  counts,
}: {
  onNavigate: (id: DashId) => void;
  /** Counts App already polls for the side menu; feed the "Needs you" list. */
  counts?: Omit<NeedsYouCounts, "experimentsNeedYou">;
}) {
  const isMobile = useIsMobile();
  const [rootRef, rootWidth] = useElementWidth<HTMLDivElement>();
  const layout = overviewLayout(rootWidth, isMobile);
  const wide = layout === "wide";
  const [data, setData] = React.useState<OverviewPayload | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  const [refreshing, setRefreshing] = React.useState(false);
  // Bumped by the Refresh button only: the Creators card has its own route and skips the 2-minute poll.
  const [refreshKey, setRefreshKey] = React.useState(0);
  const { hidden, toggle } = useHiddenSections();
  const show = (id: SectionId) => !hidden.has(id);
  // Clicking the yesterday tile or the today tile opens its panel under the row.
  const [trialPanel, setTrialPanel] = React.useState<TrialPanel | null>(null);
  const [insights, setInsights] = React.useState<TrialInsights | null>(null);
  const [insightsError, setInsightsError] = React.useState<string | null>(null);
  const [changes, setChanges] = React.useState<ChangesPayload | null>(null);
  const [changesError, setChangesError] = React.useState<string | null>(null);
  const [changesLoading, setChangesLoading] = React.useState(true);
  const [ads, setAds] = React.useState<OverviewAdsPayload | null>(null);
  const [adsError, setAdsError] = React.useState<string | null>(null);
  const togglePanel = (p: TrialPanel) => setTrialPanel((cur) => (cur === p ? null : p));

  const loadAds = React.useCallback((fresh = false) => {
    fetch(fresh ? "/api/overview/ads?fresh=1" : "/api/overview/ads", { cache: "no-store" })
      .then((r) => r.json())
      .then((b: { ok: boolean; error?: string } & OverviewAdsPayload) => {
        if (!b.ok) throw new Error(b.error ?? "failed");
        setAds(b);
        setAdsError(null);
      })
      .catch((e) => setAdsError(e instanceof Error ? e.message : String(e)));
  }, []);

  // fresh: skip the server cache (Refresh button, after queuing posts). The
  // 2-minute poll reads the cached copy, which refreshes itself in the background.
  const load = React.useCallback(async (fresh = false) => {
    loadAds(fresh);
    // Trial insights and the change chart load beside the overview and never block it.
    fetch(fresh ? "/api/overview/trial-insights?fresh=1" : "/api/overview/trial-insights", { cache: "no-store" })
      .then((r) => r.json())
      .then((b: { ok: boolean; error?: string } & TrialInsights) => {
        if (!b.ok) throw new Error(b.error ?? "failed");
        setInsights(b);
        setInsightsError(null);
      })
      .catch((e) => setInsightsError(e instanceof Error ? e.message : String(e)));
    fetch(fresh ? "/api/overview/changes?fresh=1" : "/api/overview/changes", { cache: "no-store" })
      .then((r) => r.json())
      .then((b: { ok: boolean; error?: string } & ChangesPayload) => {
        if (!b.ok || !Array.isArray(b.days) || b.days.length === 0) throw new Error(b.error ?? "no data");
        setChanges(b);
        setChangesError(null);
      })
      .catch((e) => setChangesError(e instanceof Error ? e.message : String(e)))
      .finally(() => setChangesLoading(false));
    try {
      const res = await fetch(fresh ? "/api/overview?fresh=1" : "/api/overview", { cache: "no-store" });
      const body = (await res.json()) as
        | ({ ok: true } & OverviewPayload)
        | { ok: false; error: string };
      if (!body.ok) throw new Error(body.error);
      setData(body);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [loadAds]);

  React.useEffect(() => {
    load();
    // Same pattern as App.tsx: skip polls while the tab is hidden, and catch
    // up the moment it comes back.
    const id = setInterval(() => {
      if (!document.hidden) load();
    }, REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const ns = data?.northStar ?? null;
  const rev = data?.revenue ?? null;
  const mrr = data?.mrr ?? null;
  const paid = data?.paid?.daily ?? null;

  // A new format the competitor card is already showing isn't repeated up here.
  // With the card hidden, or before its job has caught it, the alert stays.
  const inCard = new Set(
    show("competitors")
      ? (data?.competitors?.brands ?? []).flatMap((b) =>
          b.newFormats.map((f) => `competitor-format:${b.pageId}:${f.format}`),
        )
      : [],
  );
  const urgent = data?.urgent?.filter((a) => !inCard.has(a.id)) ?? null;
  const alerts = urgent && [...urgent, ...patternAlerts(ads)];
  // An ad pattern's row opens its evidence on this page instead of another tab.
  const openFromNeeds = (id: DashId) => {
    if (id !== "overview") return onNavigate(id);
    if (!show("ads")) toggle("ads");
    setTimeout(() => document.getElementById("ad-patterns")?.scrollIntoView({ block: "center" }), 50);
  };
  const needsCounts: NeedsYouCounts = {
    ...counts,
    experimentsNeedYou: data?.experiments?.counts.needsYou ?? null,
  };

  const verdict = verdictLine({
    trialsYesterday: ns?.trialStartsYesterday,
    usualPerDay: ns?.avg7d,
    mrrChange7d: mrr?.d7?.change,
  });

  const singularDay = paid?.yesterday.singular ?? null;
  const singularWeek = paid?.last7.singular?.costPerTrial ?? null;
  // Source first: at six across a long note is cut from the end. "Early" is in the tooltip.
  const cptNote = singularWeek != null ? `Singular · week ${fmtMoney(singularWeek, 2)}` : "Singular";

  // Six cells in about 950px (a 1280px laptop), or two on a phone, leave room for 20 characters, so the long labels shorten.
  const tightStrip = layout === "narrow" || (layout === "wide" && rootWidth > 0 && rootWidth < 1060);

  const strip = (
    <StatStrip
      columns={STRIP_COLUMNS[layout]}
      dividers
      noteColor="var(--ink-3)"
      stats={[
        {
          label: tightStrip ? "Trials yesterday" : "Trial starts yesterday",
          value: fmtNum(ns?.trialStartsYesterday),
          note: ns?.stale ? (
            <span title="No RevenueCat webhook events landed for yesterday. Check the pipeline.">Feed missing yesterday</span>
          ) : ns?.avg7d != null ? (
            `Usual is ${oneDp(ns.avg7d)} a day`
          ) : undefined,
          onOpen: () => togglePanel("why"),
          open: trialPanel === "why",
          controls: TRIAL_PANEL_ID,
        },
        {
          // Eastern days, like the view behind it.
          label: tightStrip ? "Trials today" : "Trial starts today",
          value: ns?.trialStartsToday != null ? fmtNum(ns.trialStartsToday) : "—",
          note:
            insights?.pace && !insights.pace.early
              ? `On pace for ${fmtNum(insights.pace.projected)}`
              : ns?.trialStartRatePct != null && ns.onboardingStartsToday != null
                ? `${ns.trialStartRatePct}% of ${fmtNum(ns.onboardingStartsToday)} starts`
                : "So far, Eastern time",
          onOpen: () => togglePanel("pace"),
          open: trialPanel === "pace",
          controls: TRIAL_PANEL_ID,
        },
        {
          label: "MRR",
          value: fmtMoney(rev?.mrr),
          delta: mrr?.d7 != null ? signedMoney(mrr.d7.change) : undefined,
          deltaFamily: mrr?.d7 != null ? signFamily(mrr.d7.change) : undefined,
          note: mrr?.d7 != null ? "in 7 days" : undefined,
        },
        {
          label: "Active subscribers",
          value: fmtNum(rev?.activeSubscriptions),
          delta: mrr?.netSubs7d != null ? signedNum(mrr.netSubs7d) : undefined,
          deltaFamily: mrr?.netSubs7d != null ? signFamily(mrr.netSubs7d) : undefined,
          note: mrr?.netSubs7d != null ? "in 7 days" : undefined,
        },
        {
          label: "Ad spend yesterday",
          value: fmtMoney(paid?.yesterday.spend),
          note: paid?.last7.spend != null ? `7-day average ${fmtMoney(paid.last7.spend / 7)}` : undefined,
        },
        {
          label: tightStrip ? "Cost per trial, yday" : "Cost per trial yesterday",
          value: singularDay?.costPerTrial != null ? fmtMoney(singularDay.costPerTrial, 2) : "—",
          note: (
            <span
              title={`Meta spend divided by Singular's trials, as on the Paid card.${singularDay?.early ? " Yesterday's Singular count is still filling in, so it reads high." : ""}`}
            >
              {cptNote}
            </span>
          ),
        },
      ]}
    />
  );

  const controls = (
    <>
      <SectionsMenu hidden={hidden} onToggle={toggle} />
      <RefreshButton
        busy={refreshing}
        onClick={async () => {
          setRefreshing(true);
          setRefreshKey((k) => k + 1);
          try {
            await load(true);
          } finally {
            setRefreshing(false);
          }
        }}
      />
    </>
  );

  const narrowCols = !wide;

  return (
    <div ref={rootRef} style={{ minWidth: 0 }}>
      <TitleRow
        verdict={verdict}
        updated={data ? `Updated ${relTime(data.generatedAt)}` : loading ? "Loading…" : null}
        layout={layout}
        controls={controls}
      />

      {error && <ErrorBanner>Couldn&apos;t load the overview: {error}</ErrorBanner>}
      {/* Section failures are listed in Needs you; this is the fallback when that failed too. */}
      {data && data.urgent == null && data.errors.length > 0 && (
        <ErrorBanner>
          Some sections failed to load: {data.errors.join(" · ")}
        </ErrorBanner>
      )}

      {loading && !data ? (
        <Card>
          <div
            style={{
              font: "400 13px var(--font-ui)",
              color: "var(--ink-3)",
              padding: "20px 0",
              textAlign: "center",
            }}
          >
            Loading overview…
          </div>
        </Card>
      ) : (
        <>
          {strip}

          {trialPanel && (
            <TrialInsightPanel
              panel={trialPanel}
              insights={insights}
              error={insightsError}
              onboardingToday={ns?.onboardingStartsToday ?? null}
            />
          )}

          {/* What needs you, and what changed. */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: wide && show("changes") ? "minmax(0, 5fr) minmax(0, 6fr)" : "minmax(0, 1fr)",
              gap: 16,
              marginTop: 16,
              alignItems: "stretch",
            }}
          >
            <NeedsAttention alerts={alerts} counts={needsCounts} onNavigate={openFromNeeds} />
            {show("changes") && (
              <ChangesCard
                data={changes}
                error={changesError}
                loading={changesLoading}
                tiles={
                  ns?.date && ns.trialStartsYesterday != null
                    ? { yesterdayDate: ns.date, yesterday: ns.trialStartsYesterday, today: ns.trialStartsToday }
                    : null
                }
              />
            )}
          </div>

          {/* Built for full width (wide tables and paired charts), so they keep it. */}
          {show("mrr") && <OvCard id="mrr"><MrrPanel mrr={mrr} /></OvCard>}

          {show("attribution") && (
            <OvCard id="attribution"><AttributionPanel attribution={data?.attribution ?? null} /></OvCard>
          )}

          {show("paid") && (
            <OvCard id="paid"><PaidPanel paid={data?.paid ?? null} onOpen={() => onNavigate("marketing")} /></OvCard>
          )}

          {show("ads") && (
            <OvCard id="ads"><AdsPanel data={ads} error={adsError} onRetry={() => loadAds(true)} /></OvCard>
          )}

          <TwoCol
            narrow={narrowCols}
            left={[
              show("support") && (
                <OvCard key="support" id="support"><SupportPanel support={data?.support ?? null} onOpen={() => onNavigate("support")} /></OvCard>
              ),
              show("competitors") && (
                <OvCard key="competitors" id="competitors"><CompetitorsPanel section={data?.competitors ?? null} onNavigate={onNavigate} /></OvCard>
              ),
            ]}
            right={[
              show("creators") && <OvCard key="creators" id="creators"><CreatorsPanel onNavigate={onNavigate} refreshKey={refreshKey} /></OvCard>,
              show("experiments") && (
                <OvCard key="experiments" id="experiments"><ExperimentsPanel section={data?.experiments ?? null} onNavigate={onNavigate} /></OvCard>
              ),
            ]}
          />

          {show("views") && <OvCard id="views"><ViewsPanel views={data?.views ?? null} /></OvCard>}

          {/* Did the machines run — sits under the reach numbers it feeds. */}
          {!DOUBLESPEED_PAUSED && show("morning") && (
            <OvCard id="morning"><MorningPanel morning={data?.morning ?? null} onQueued={() => load(true)} /></OvCard>
          )}

          {!DOUBLESPEED_PAUSED && (
            <TwoCol
              narrow={narrowCols}
              left={[
                show("today") && (
                  <OvCard key="today" id="today"><TodayPanel today={data?.today ?? null} onOpen={() => onNavigate("our-slideshows")} /></OvCard>
                ),
              ]}
              right={[show("queue") && <OvCard key="queue" id="queue"><QueuePanel queue={data?.queue ?? null} /></OvCard>]}
            />
          )}

          {show("ops") && <OvCard id="ops"><OpsPanel ops={data?.ops ?? null} /></OvCard>}

          {show("topPosts") && <OvCard id="topPosts"><TopPostsPanel posts={data?.topPosts ?? null} /></OvCard>}

          {SECTION_ORDER.some((id) => hidden.has(id)) && (
            <div style={{ marginTop: 28, font: "400 12.5px var(--font-ui)", color: "var(--ink-3)" }}>
              Hidden:{" "}
              {SECTION_ORDER.filter((id) => hidden.has(id))
                .map((id) => SECTION_LABELS[id])
                .join(", ")}
              . Turn them back on from Sections at the top.
            </div>
          )}

          <div style={{ height: 40 }} />
        </>
      )}
    </div>
  );
}

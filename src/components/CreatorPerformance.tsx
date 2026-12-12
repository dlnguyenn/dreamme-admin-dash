"use client";

/**
 * Creator Performance tab, laid out after Sideshift's Home page: five totals,
 * a daily views chart, the top videos and the ad videos waiting for review,
 * a "Needs attention" rail, then one row per creator.
 *
 * Only DreamMe videos count (a caption that mentions DreamMe or GLP-1 words),
 * so these totals are far smaller than Sideshift's, which count every video on
 * a creator's account. The totals and chart use the Overview Creators card's
 * rules (src/lib/creator-tracker.ts) so both pages show the same numbers; the
 * creator rows and the under-500-views alert are in src/lib/creator-performance.ts.
 */

import * as React from "react";
import { PageHeader, type DashId } from "./Shell";
import { Icons, type IconName } from "./Icons";
import { Card, ErrorBanner, FilterPill, InfoWell, Segmented } from "./porcelain";
import { useIsMobile } from "@/lib/useIsMobile";
import { ALERT_WINDOW_DAYS, VIEW_FLOOR, type PerfCreator, type PerfVideo, type WindowKey } from "@/lib/creator-performance";
import { compareWithBefore, type TrackerPost, type TrackerWindow } from "@/lib/creator-tracker";
import { axisTicks, waited, windowRange, type CreatorPerformanceView, type QueueItem } from "@/lib/creator-performance-view";

type WinKey = "d14" | "d30";
type Filter = "everyone" | "flagged" | "active";

const SOURCE_LABEL: Record<string, string> = { sideshift: "Sideshift", trybe: "Trybe", kora: "Kora", manual: "Added by hand" };
const PLATFORM_LABEL: Record<string, string> = { tiktok: "TikTok", instagram: "Instagram", facebook: "Facebook", youtube: "YouTube" };
const PLATFORM_ORDER = ["tiktok", "instagram", "facebook", "youtube"];
const TOP_SHOWN = 5;

const num = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}K` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n);
const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: cents % 100 ? 2 : 0, minimumFractionDigits: cents % 100 ? 2 : 0 })}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const small: React.CSSProperties = { font: "400 12.5px/1.45 var(--font-ui)", color: "var(--ink-3)", fontVariantNumeric: "tabular-nums" };
const label: React.CSSProperties = { font: "500 13px var(--font-ui)", color: "var(--ink-3)" };
const heading: React.CSSProperties = { margin: 0, font: "650 16px var(--font-ui)", color: "var(--ink)", letterSpacing: "-0.01em" };
const ellipsis: React.CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const linkButton: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: 2, minHeight: 32, padding: "0 2px", border: 0, background: "none", cursor: "pointer",
  font: "600 13px var(--font-ui)", color: "var(--accent-text)", whiteSpace: "nowrap",
};

export function CreatorPerformance({ onNavigate }: { onNavigate?: (id: DashId) => void }) {
  const [data, setData] = React.useState<CreatorPerformanceView | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [win, setWin] = React.useState<WinKey>("d14");
  const [filter, setFilter] = React.useState<Filter>("everyone");
  const [source, setSource] = React.useState("all");
  const tableRef = React.useRef<HTMLElement>(null);
  const isPhone = useIsMobile(640);
  // The sidebar takes ~230px: below this the rail moves under the totals.
  const isNarrow = useIsMobile(1180);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/creator-performance", { cache: "no-store" });
        const j = await res.json();
        if (!j.ok) throw new Error(j.error || `HTTP ${res.status}`);
        setData(j);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  const days = win === "d14" ? 14 : 30;
  const w = data?.tracker.windows?.[win] ?? null;
  const flagged = (data?.creators ?? []).filter((c) => c.alert);
  const showFlagged = () => {
    setFilter("flagged");
    setSource("all");
    tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const rail = data && (
    <NeedsAttention
      flagged={flagged.length}
      queue={data.queue}
      owedCents={w?.owedCents ?? null}
      payoutsError={data.tracker.payoutsError ?? (data.tracker.error ? "the totals did not load" : null)}
      onFlagged={showFlagged}
      onReview={onNavigate ? () => onNavigate("creators") : undefined}
    />
  );

  return (
    <div>
      <PageHeader
        title="Creator Performance"
        subtitle={`${windowRange(Date.now(), days)} · DreamMe videos only`}
        actions={
          <>
            <Segmented value={win} onChange={(v) => setWin(v as WinKey)} options={[{ value: "d14", label: "14 days" }, { value: "d30", label: "30 days" }]} />
            {/* The shared header drops its subtitle on a phone: keep the dates in view. */}
            {isPhone && <span style={small}>{windowRange(Date.now(), days)}</span>}
          </>
        }
      />
      {error && <ErrorBanner>Couldn&apos;t load creator performance: {error}</ErrorBanner>}
      {!data && !error && <Skeleton isNarrow={isNarrow} />}
      {data && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: isNarrow ? "minmax(0, 1fr)" : "minmax(0, 1fr) 300px", gap: 16, alignItems: "start" }}>
            <div style={{ display: "grid", gap: 16, minWidth: 0 }}>
              {data.tracker.error || !w ? (
                <ErrorBanner>Couldn&apos;t work out the totals: {data.tracker.error ?? "no data"}. The creator list below still loaded.</ErrorBanner>
              ) : (
                <>
                  <Totals w={w} isPhone={isPhone} />
                  {isNarrow && rail}
                  <Card pad={isPhone ? "16px" : "20px 22px"}>
                    <ViewsChart w={w} height={isPhone ? 150 : 210} />
                  </Card>
                  <div style={{ display: "grid", gridTemplateColumns: isNarrow ? "minmax(0, 1fr)" : "minmax(0, 1fr) minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
                    <TopVideos posts={w.topPosts} days={days} />
                    <ReviewQueue queue={data.queue} onOpen={onNavigate ? () => onNavigate("creators") : undefined} />
                  </div>
                </>
              )}
              {(data.tracker.error || !w) && isNarrow && rail}
            </div>
            {!isNarrow && <div style={{ position: "sticky", top: 16 }}>{rail}</div>}
          </div>

          <section ref={tableRef} style={{ marginTop: 28, scrollMarginTop: 16 }}>
            <CreatorTable
              creators={data.creators}
              pageWin={win}
              filter={filter}
              setFilter={setFilter}
              source={source}
              setSource={setSource}
              isPhone={isPhone}
              rosterReady={data.rosterReady}
            />
          </section>

          <p style={{ ...small, margin: "18px 2px 0", maxWidth: "78ch", lineHeight: 1.6 }}>
            A video counts when its caption mentions DreamMe or GLP-1 words. Views are read from Sideshift once a day.
            {Object.entries(data.asOf).filter(([s]) => s !== "sideshift").map(([s, d]) => ` ${SOURCE_LABEL[s] ?? s} was last read ${day(`${d}T12:00:00`)}.`).join("")}
            {(() => {
              const waiting = ["trybe", "kora"].filter((s) => !data.asOf[s]);
              return waiting.length ? ` ${waiting.map((s) => SOURCE_LABEL[s]).join(" and ")} ${waiting.length > 1 ? "have" : "has"} not been loaded yet.` : "";
            })()}
          </p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Totals

function Totals({ w, isPhone }: { w: TrackerWindow; isPhone: boolean }) {
  const compare = compareWithBefore(w.posts, w.days);
  const cards: { icon: IconName; tone: string; name: string; value: string; note?: React.ReactNode; wide?: boolean }[] = [
    { icon: "Eye", tone: "var(--cat-3)", name: "Views", value: num(w.views.value ?? 0), wide: true },
    {
      icon: "Film", tone: "var(--cat-1)", name: "Videos", value: String(w.posts.value ?? 0),
      note: compare && (
        <span style={{ color: compare.family === "success" ? "var(--success-text)" : compare.family === "danger" ? "var(--danger-text)" : "var(--ink-3)" }}>
          {compare.text}
        </span>
      ),
    },
    { icon: "Heart", tone: "var(--cat-7)", name: "Likes", value: num(w.likes) },
    { icon: "Chat", tone: "var(--cat-2)", name: "Comments", value: num(w.comments) },
    { icon: "Share", tone: "var(--cat-5)", name: "Shares", value: num(w.shares) },
  ];
  const videos = w.posts.value ?? 0;
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: isPhone ? "repeat(2, minmax(0, 1fr))" : "repeat(auto-fit, minmax(132px, 1fr))", gap: 12 }}>
        {cards.map(({ icon, ...c }) => {
          const Icon = Icons[icon];
          return (
          <Card key={c.name} pad={isPhone ? "14px 16px" : "16px 18px"} style={isPhone && c.wide ? { gridColumn: "1 / -1" } : undefined}>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <Icon size={17} style={{ color: c.tone }} />
              <span style={label}>{c.name}</span>
            </div>
            <div style={{ font: "650 26px/1.15 var(--font-ui)", color: "var(--ink)", fontVariantNumeric: "tabular-nums", marginTop: 10 }}>{c.value}</div>
            {c.note && <div style={{ ...small, marginTop: 4 }}>{c.note}</div>}
          </Card>
          );
        })}
      </div>
      <div style={{ ...small, marginTop: 10 }}>
        {videos ? `Totals so far on the ${plural(videos, "DreamMe video")} posted in these days.` : "No DreamMe videos were posted in these days."}
        {w.otherBrandPosts > 0 && ` ${plural(w.otherBrandPosts, "video")} for other brands on the same accounts ${w.otherBrandPosts === 1 ? "is" : "are"} not counted.`}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Chart: views gained per day. Only views have a daily history.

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

function ViewsChart({ w, height }: { w: TrackerWindow; height: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = React.useState<number | null>(null);
  const known = w.daily.filter((d) => d.gained != null);
  const total = known.reduce((n, d) => n + (d.gained ?? 0), 0);
  const missing = w.daily.length - known.length;
  const ticks = axisTicks(Math.max(0, ...known.map((d) => d.gained ?? 0)));
  const top = ticks[ticks.length - 1];
  const left = 40;
  const right = 8;
  const plotW = Math.max(0, width - left - right);
  const plotH = height - 26;
  const n = w.daily.length;
  const x = (i: number) => left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v: number) => 6 + plotH - (v / top) * plotH;

  // One path piece per run of days that have a check; a day without one breaks the line.
  const runs: { i: number; v: number }[][] = [];
  w.daily.forEach((d, i) => {
    if (d.gained == null) return;
    const last = runs[runs.length - 1];
    if (last && last[last.length - 1].i === i - 1) last.push({ i, v: d.gained });
    else runs.push([{ i, v: d.gained }]);
  });
  const active = hover != null ? w.daily[hover] : null;
  const labelEvery = Math.ceil(n / (width < 480 ? 3 : 6));

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={heading}>Views gained each day</h2>
          <div style={{ font: "650 24px/1.2 var(--font-ui)", color: "var(--ink)", fontVariantNumeric: "tabular-nums", marginTop: 6 }}>
            {known.length ? num(total) : "—"}
            <span style={{ ...small, marginLeft: 8 }}>in these days, older DreamMe videos included</span>
          </div>
        </div>
        <div style={{ ...small, minHeight: 18 }} aria-live="polite">
          {active ? `${day(`${active.date}T12:00:00Z`)}: ${active.gained == null ? "no view check" : `${active.gained.toLocaleString("en-US")} views`}` : ""}
        </div>
      </div>
      <div ref={ref} style={{ position: "relative", marginTop: 14, height }} onMouseLeave={() => setHover(null)}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={`Views gained each day, ${known.length ? num(total) : "none"} in total`} style={{ display: "block" }}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={left} x2={width - right} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeDasharray={t === 0 ? undefined : "3 4"} />
                <text x={left - 8} y={y(t) + 4} textAnchor="end" style={{ font: "400 11px var(--font-ui)", fill: "var(--ink-3)", fontVariantNumeric: "tabular-nums" }}>
                  {num(t)}
                </text>
              </g>
            ))}
            {runs.map((r) =>
              r.length > 1 ? (
                <g key={r[0].i}>
                  <path
                    d={`M${x(r[0].i)},${y(0)} ${r.map((p) => `L${x(p.i)},${y(p.v)}`).join(" ")} L${x(r[r.length - 1].i)},${y(0)} Z`}
                    fill="var(--accent-soft)"
                    opacity={0.7}
                  />
                  <path d={r.map((p, k) => `${k ? "L" : "M"}${x(p.i)},${y(p.v)}`).join(" ")} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                </g>
              ) : null,
            )}
            {w.daily.map((d, i) =>
              d.gained == null ? null : (
                <circle key={d.date} cx={x(i)} cy={y(d.gained)} r={hover === i ? 4.5 : 3} fill="var(--surface)" stroke="var(--accent)" strokeWidth={2} />
              ),
            )}
            {hover != null && <line x1={x(hover)} x2={x(hover)} y1={6} y2={y(0)} stroke="var(--line-2)" />}
            {w.daily.map((d, i) =>
              (i % labelEvery === 0 && n - 1 - i >= labelEvery * 0.8) || i === n - 1 ? (
                <text
                  key={`l-${d.date}`}
                  x={x(i)}
                  y={height - 4}
                  textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
                  style={{ font: "400 11px var(--font-ui)", fill: "var(--ink-3)" }}
                >
                  {day(`${d.date}T12:00:00Z`)}
                </text>
              ) : null,
            )}
            {/* Hover targets: one column per day. */}
            {w.daily.map((d, i) => (
              <rect
                key={`h-${d.date}`}
                x={x(i) - plotW / Math.max(1, n - 1) / 2}
                y={0}
                width={plotW / Math.max(1, n - 1)}
                height={height}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
              />
            ))}
          </svg>
        )}
      </div>
      {missing > 0 && (
        <div style={{ ...small, marginTop: 8 }}>
          {missing === n ? "No daily view checks in these days yet." : `${plural(missing, "day")} without a view check ${missing === 1 ? "is" : "are"} left out of the line.`}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Top videos and the review queue

function Thumb({ src, fallback }: { src: string | null; fallback?: string | null }) {
  const [broken, setBroken] = React.useState(false);
  return (
    <div style={{ width: 40, aspectRatio: "9 / 16", borderRadius: 7, overflow: "hidden", background: "var(--bg-2)", flex: "none", display: "grid", placeItems: "center" }}>
      {src && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      ) : (
        <span style={{ font: "600 11px var(--font-ui)", color: "var(--ink-3)" }}>{fallback ?? <Icons.Film size={16} />}</span>
      )}
    </div>
  );
}

function ListCard({ title, sub, action, children }: { title: string; sub: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card pad="18px 20px 8px">
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 6 }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={heading}>{title}</h2>
          <div style={{ ...small, marginTop: 3 }}>{sub}</div>
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

const rowStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: "1px solid var(--line)", minHeight: 44 };

function TopVideos({ posts, days }: { posts: TrackerPost[]; days: number }) {
  const [all, setAll] = React.useState(false);
  const shown = all ? posts : posts.slice(0, TOP_SHOWN);
  return (
    <ListCard
      title="Top videos"
      sub={`By views, posted in the last ${days} days`}
      action={posts.length > TOP_SHOWN ? <button type="button" style={linkButton} onClick={() => setAll((a) => !a)}>{all ? "Show fewer" : `Show all ${posts.length}`}</button> : undefined}
    >
      {posts.length === 0 ? (
        <div style={{ ...small, padding: "14px 0 12px", borderTop: "1px solid var(--line)" }}>No DreamMe videos posted in these days.</div>
      ) : (
        <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {shown.map((p, i) => {
            const inner = (
              <>
                <span style={{ width: 16, flex: "none", textAlign: "right", font: "600 13px var(--font-ui)", color: "var(--ink-3)", fontVariantNumeric: "tabular-nums" }}>{i + 1}</span>
                <Thumb src={p.thumbnail} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ font: "500 13.5px/1.4 var(--font-ui)", color: "var(--ink)", ...ellipsis }}>{p.text || "No caption"}</div>
                  <div style={{ ...small, ...ellipsis }}>
                    {[p.creatorName, PLATFORM_LABEL[p.platform] ?? p.platform, p.postedAt ? day(p.postedAt) : null].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div style={{ textAlign: "right", flex: "none" }}>
                  <div style={{ font: "650 14px var(--font-ui)", color: "var(--ink)", fontVariantNumeric: "tabular-nums" }}>{p.views == null ? "—" : num(p.views)}</div>
                  <div style={small}>views</div>
                </div>
              </>
            );
            return (
              <li key={p.id}>
                {p.url ? (
                  <a href={p.url} target="_blank" rel="noreferrer" className="dm-tile dm-tile-cell" style={{ ...rowStyle, textDecoration: "none", margin: "0 -8px", padding: "10px 8px", borderRadius: 8, borderTop: 0, boxShadow: "0 -1px 0 var(--line)" }}>
                    {inner}
                  </a>
                ) : (
                  <div style={rowStyle}>{inner}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </ListCard>
  );
}

function ReviewQueue({ queue, onOpen }: { queue: CreatorPerformanceView["queue"]; onOpen?: () => void }) {
  const now = Date.now();
  const items = queue.items.slice(0, 6);
  return (
    <ListCard
      title="Ad videos to review"
      sub="Waiting in Creators, oldest first"
      action={onOpen && queue.items.length > 0 ? <button type="button" style={linkButton} onClick={onOpen}>Review <Icons.ChevronRight size={14} /></button> : undefined}
    >
      {queue.error ? (
        <div style={{ ...small, padding: "14px 0 12px", borderTop: "1px solid var(--line)" }}>Couldn&apos;t read the queue: {queue.error}</div>
      ) : items.length === 0 ? (
        <div style={{ ...small, padding: "14px 0 12px", borderTop: "1px solid var(--line)" }}>Nothing waiting for review.</div>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {items.map((s: QueueItem) => {
            const inner = (
              <>
                <Thumb src={s.poster_url} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ font: "600 13.5px/1.4 var(--font-ui)", color: "var(--ink)", ...ellipsis }}>{s.creator_name}</div>
                  <div style={{ ...small, ...ellipsis }}>
                    {[SOURCE_LABEL[s.source] ?? s.source, s.campaign, s.version && s.version > 1 ? `version ${s.version}` : null].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <span style={{ ...small, flex: "none" }}>{waited(s.submitted_at, now)}</span>
                {onOpen && <Icons.ChevronRight size={16} style={{ color: "var(--ink-4)" }} />}
              </>
            );
            return (
              <li key={`${s.source}:${s.submission_id}`}>
                {onOpen ? (
                  <button type="button" onClick={onOpen} className="dm-tile dm-tile-cell" style={{ ...rowStyle, width: "calc(100% + 16px)", margin: "0 -8px", padding: "10px 8px", borderRadius: 8, borderTop: 0, boxShadow: "0 -1px 0 var(--line)", background: "transparent", border: 0, cursor: "pointer", textAlign: "left" }}>
                    {inner}
                  </button>
                ) : (
                  <div style={rowStyle}>{inner}</div>
                )}
              </li>
            );
          })}
          {queue.items.length > items.length && (
            <li style={{ ...small, padding: "10px 0", borderTop: "1px solid var(--line)" }}>and {queue.items.length - items.length} more</li>
          )}
        </ul>
      )}
    </ListCard>
  );
}

// ---------------------------------------------------------------------------
// Needs attention

function NeedsAttention({
  flagged, queue, owedCents, payoutsError, onFlagged, onReview,
}: {
  flagged: number; queue: CreatorPerformanceView["queue"]; owedCents: number | null; payoutsError: string | null;
  onFlagged: () => void; onReview?: () => void;
}) {
  const rows: { icon: IconName; tone: string; name: string; sub: string; value: string; hot: boolean; onClick?: () => void }[] = [
    {
      icon: "TriAlert", tone: "var(--warning)", name: `Creators under ${VIEW_FLOOR} views`, sub: `All videos, last ${ALERT_WINDOW_DAYS} days`,
      value: String(flagged), hot: flagged > 0, onClick: flagged ? onFlagged : undefined,
    },
    {
      icon: "Film", tone: "var(--accent)", name: "Ad videos to review", sub: queue.error ? "Couldn't read the queue" : "In Creators > To review",
      value: queue.error ? "—" : String(queue.items.length), hot: queue.items.length > 0, onClick: queue.items.length ? onReview : undefined,
    },
    {
      icon: "Dollar", tone: "var(--success)", name: "Sideshift pay owed", sub: payoutsError ? "Couldn't read payouts" : "Payouts not sent yet",
      value: payoutsError || owedCents == null ? "—" : money(owedCents), hot: false,
    },
  ];
  return (
    <Card pad="18px 20px 8px">
      <h2 style={heading}>Needs attention</h2>
      <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }}>
        {rows.map((r) => {
          const Icon = Icons[r.icon];
          const inner = (
            <>
              <Icon size={18} style={{ color: r.tone, flex: "none" }} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ font: "600 13.5px/1.35 var(--font-ui)", color: "var(--ink)" }}>{r.name}</div>
                <div style={small}>{r.sub}</div>
              </div>
              <span
                style={{
                  font: "650 14px var(--font-ui)", fontVariantNumeric: "tabular-nums", flex: "none",
                  color: r.hot ? (r.icon === "TriAlert" ? "var(--warning-text)" : "var(--accent-text)") : "var(--ink-2)",
                }}
              >
                {r.value}
              </span>
              <Icons.ChevronRight size={16} style={{ color: "var(--ink-4)", flex: "none", visibility: r.onClick ? "visible" : "hidden" }} />
            </>
          );
          return (
            <li key={r.name}>
              {r.onClick ? (
                <button type="button" onClick={r.onClick} className="dm-tile dm-tile-cell" style={{ ...rowStyle, width: "calc(100% + 16px)", margin: "0 -8px", padding: "10px 8px", borderRadius: 8, border: 0, boxShadow: "0 -1px 0 var(--line)", background: "transparent", cursor: "pointer", textAlign: "left" }}>
                  {inner}
                </button>
              ) : (
                <div style={rowStyle}>{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// One row per creator

/** What a paid-ad creator has handed in, as one line. Null when the source gave us nothing to say. */
function deliveredLine(c: PerfCreator): string | null {
  const d = c.delivered;
  if (!d) return null;
  const parts: string[] = [];
  if (d.submitted != null) parts.push(d.submitted ? `${plural(d.submitted, "ad video")} sent` : "No ad video sent yet");
  if (d.approved) parts.push(`${d.approved} approved`);
  if (d.adsLive) parts.push(`${plural(d.adsLive, "ad")} live`);
  if (d.spendCents) parts.push(`${money(d.spendCents)} spent`);
  if (d.earningsCents) parts.push(`${money(d.earningsCents)} paid`);
  return parts.length ? parts.join(" · ") : null;
}

function aboutLine(c: PerfCreator, rosterReady: boolean): string {
  const track = c.track === "both" ? "Paid ads and UGC" : c.track === "paid_ads" ? "Paid ads" : c.track === "ugc" ? "UGC" : null;
  const status = c.status === "ended" ? "Contract ended" : c.status === "unknown" && rosterReady ? "Not on a current roster" : null;
  return [SOURCE_LABEL[c.source] ?? c.source, track, status].filter(Boolean).join(" · ");
}

function alertLine(c: PerfCreator): string {
  const a = c.alert!;
  return `${a.videos === 1 ? "The one video" : `All ${a.videos} videos`} from the last ${ALERT_WINDOW_DAYS} days ${a.videos === 1 ? "is" : "are"} under ${VIEW_FLOOR} views. Best ${num(a.best)}.`;
}

function Avatar({ c }: { c: PerfCreator }) {
  const [broken, setBroken] = React.useState(false);
  const initials = c.name.split(/\s+/).map((p) => p[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
  return (
    <div style={{ width: 32, height: 32, borderRadius: 999, overflow: "hidden", flex: "none", background: "var(--bg-2)", display: "grid", placeItems: "center", font: "600 12px var(--font-ui)", color: "var(--ink-3)" }}>
      {c.avatarUrl && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c.avatarUrl} alt="" onError={() => setBroken(true)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      ) : (
        initials
      )}
    </div>
  );
}

function CreatorTable({
  creators, pageWin, filter, setFilter, source, setSource, isPhone, rosterReady,
}: {
  creators: PerfCreator[]; pageWin: WinKey; filter: Filter; setFilter: (f: Filter) => void; source: string; setSource: (s: string) => void; isPhone: boolean; rosterReady: boolean;
}) {
  const [open, setOpen] = React.useState<string | null>(null);
  // The list can also look at all time: with few recent videos, most rows are empty in 14 or 30 days.
  const [win, setWin] = React.useState<WindowKey>(pageWin);
  React.useEffect(() => setWin(pageWin), [pageWin]);
  const flagged = creators.filter((c) => c.alert);
  const active = creators.filter((c) => c.status === "active");
  const pool = filter === "flagged" ? flagged : filter === "active" ? active : creators;
  const sources = Array.from(new Set(pool.map((c) => c.source)));
  // Same groups as the server (flagged, active with recent work, quiet, contract ended); inside each group, most views in the window picked.
  const group = (c: PerfCreator) => (c.alert ? 0 : c.status === "ended" ? 3 : c.windows.d14.videos || c.delivered?.submitted ? 1 : 2);
  const shown = pool
    .filter((c) => source === "all" || c.source === source)
    .sort((a, b) => group(a) - group(b) || b.windows[win].views - a.windows[win].views);
  const seen = new Set(shown.flatMap((c) => c.windows[win].platforms.map((p) => p.platform)));
  const platforms = PLATFORM_ORDER.filter((p) => seen.has(p) || p === "tiktok" || p === "instagram");
  const th: React.CSSProperties = { padding: "0 14px 10px", font: "500 12.5px var(--font-ui)", color: "var(--ink-3)", textAlign: "right", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "12px 14px", borderTop: "1px solid var(--line)", textAlign: "right", verticalAlign: "top", font: "600 14px var(--font-ui)", color: "var(--ink)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

  const nameCell = (c: PerfCreator) => {
    const delivered = deliveredLine(c);
    return (
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start", minWidth: 0 }}>
        <Avatar c={c} />
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {c.alert && <Icons.TriAlert size={15} style={{ color: "var(--warning)" }} aria-label="Needs a look" />}
            <span style={{ font: "600 14px/1.35 var(--font-ui)", color: "var(--ink)" }}>{c.name}</span>
          </div>
          <div style={{ ...small, whiteSpace: "normal" }}>{aboutLine(c, rosterReady)}</div>
          {c.alert && <div style={{ ...small, color: "var(--warning-text)", whiteSpace: "normal" }}>{alertLine(c)}</div>}
          {delivered && <div style={{ ...small, whiteSpace: "normal" }}>{delivered}</div>}
        </div>
      </div>
    );
  };

  const toggle = (c: PerfCreator) =>
    c.videos.length > 0 ? (
      <button type="button" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)} style={linkButton}>
        {open === c.id ? "Hide" : "Videos"}
        <Icons.ChevronDown size={14} style={{ transform: open === c.id ? "rotate(180deg)" : "none", transition: "transform 160ms cubic-bezier(0.16, 1, 0.3, 1)" }} />
      </button>
    ) : null;

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <h2 style={{ ...heading, fontSize: 18 }}>Creators</h2>
        <Segmented
          size="sm"
          value={win}
          onChange={(v) => setWin(v as WindowKey)}
          options={[{ value: "d14", label: "14 days" }, { value: "d30", label: "30 days" }, { value: "all", label: "All time" }]}
        />
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <FilterPill label="Everyone" count={creators.length} selected={filter === "everyone"} onClick={() => { setFilter("everyone"); setSource("all"); }} />
          <FilterPill label="Needs a look" count={flagged.length} attention={flagged.length > 0} selected={filter === "flagged"} onClick={() => { setFilter("flagged"); setSource("all"); }} />
          {active.length > 0 && active.length < creators.length && (
            <FilterPill label="On a roster now" count={active.length} selected={filter === "active"} onClick={() => { setFilter("active"); setSource("all"); }} />
          )}
          {sources.length > 1 && sources.map((s) => (
            <FilterPill key={s} label={SOURCE_LABEL[s] ?? s} count={pool.filter((c) => c.source === s).length} selected={source === s} onClick={() => setSource(source === s ? "all" : s)} />
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <InfoWell>
          {filter === "flagged"
            ? `Nobody needs a look. A creator shows up here when they have 3 or more videos from the last ${ALERT_WINDOW_DAYS} days on a platform and every one is under ${VIEW_FLOOR} views.`
            : "No creators yet. Anyone accepted on Sideshift, Trybe or Kora, or posting tracked videos, shows up here."}
        </InfoWell>
      ) : isPhone ? (
        <Card pad="4px 16px">
          {shown.map((c, i) => {
            const wd = c.windows[win];
            return (
              <div key={c.id} style={{ padding: "14px 0", borderTop: i ? "1px solid var(--line)" : 0 }}>
                {nameCell(c)}
                {/* Someone who only makes ad videos has no posts to count: their line above says what they sent. */}
                {(wd.videos > 0 || c.videos.length > 0) && (
                  <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 10, paddingLeft: 42, flexWrap: "wrap" }}>
                    {wd.videos > 0 ? (
                      <>
                        <PhoneStat name="Videos" value={String(wd.videos)} />
                        <PhoneStat name="Views" value={num(wd.views)} />
                        {c.trend.some((v) => v > 0) && <PhoneStat name="Last 7 days" value={`+${num(c.gained7)}`} />}
                        {c.lastVideoAt && <PhoneStat name="Last video" value={day(c.lastVideoAt)} />}
                      </>
                    ) : (
                      <span style={small}>{win === "all" ? "No DreamMe videos yet" : "No DreamMe videos in these days"}</span>
                    )}
                    <span style={{ marginLeft: "auto" }}>{toggle(c)}</span>
                  </div>
                )}
                {open === c.id && (
                  <>
                    <Details c={c} />
                    <VideoList videos={c.videos} isPhone />
                  </>
                )}
              </div>
            );
          })}
        </Card>
      ) : (
        <Card pad="16px 6px 4px" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ ...th, textAlign: "left" }}>Creator</th>
                <th style={th}>Videos</th>
                {platforms.map((p) => <th key={p} style={th}>{PLATFORM_LABEL[p]} views</th>)}
                <th style={th}>Gained, last 7 days</th>
                <th style={th}>Last video</th>
                <th style={th}><span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Videos list</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => {
                const wd = c.windows[win];
                const cell = (p: string) => {
                  const s = wd.platforms.find((x) => x.platform === p);
                  return (
                    <td key={p} style={{ ...td, color: s ? "var(--ink)" : "var(--ink-4)" }}>
                      {s ? num(s.views) : "–"}
                      {s && <div style={small}>{plural(s.videos, "video")}</div>}
                    </td>
                  );
                };
                return (
                  <React.Fragment key={c.id}>
                    <tr style={{ background: c.alert ? "var(--warning-wash)" : undefined }}>
                      <td style={{ ...td, textAlign: "left", whiteSpace: "normal", minWidth: 220 }}>{nameCell(c)}</td>
                      <td style={{ ...td, color: wd.videos ? "var(--ink)" : "var(--ink-4)" }}>{wd.videos || "–"}</td>
                      {platforms.map(cell)}
                      <td style={{ ...td, color: c.gained7 ? "var(--ink)" : "var(--ink-4)" }}>{c.trend.some((v) => v > 0) ? `+${num(c.gained7)}` : "–"}</td>
                      <td style={{ ...td, fontWeight: 400, color: "var(--ink-2)" }}>{c.lastVideoAt ? day(c.lastVideoAt) : "–"}</td>
                      <td style={{ ...td, paddingTop: 6 }}>{toggle(c)}</td>
                    </tr>
                    {open === c.id && (
                      <tr>
                        <td colSpan={platforms.length + 5} style={{ padding: "0 14px 12px 56px" }}>
                          <Details c={c} />
                          <VideoList videos={c.videos} isPhone={false} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

/** Programs and profile links, shown when a creator's videos are open. */
function Details({ c }: { c: PerfCreator }) {
  const links = [
    c.handles?.tiktok && { label: `TikTok @${c.handles.tiktok}`, href: `https://www.tiktok.com/@${c.handles.tiktok}` },
    c.handles?.instagram && { label: `Instagram @${c.handles.instagram}`, href: `https://www.instagram.com/${c.handles.instagram}/` },
  ].filter(Boolean) as { label: string; href: string }[];
  if (!c.programs.length && !links.length) return null;
  return (
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "baseline", marginTop: 10, whiteSpace: "normal" }}>
      {c.programs.length > 0 && <span style={small}>{c.programs.join(", ")}</span>}
      {links.map((l) => (
        <a key={l.href} href={l.href} target="_blank" rel="noreferrer" style={{ font: "500 12.5px var(--font-ui)", color: "var(--accent-text)", textDecoration: "none" }}>{l.label}</a>
      ))}
    </div>
  );
}

function PhoneStat({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <div style={{ ...small, fontSize: 12 }}>{name}</div>
      <div style={{ font: "650 15px var(--font-ui)", color: "var(--ink)", fontVariantNumeric: "tabular-nums" }}>{value}</div>
    </div>
  );
}

function VideoList({ videos, isPhone }: { videos: PerfVideo[]; isPhone: boolean }) {
  return (
    <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0 }}>
      {videos.map((v) => {
        const low = v.judged && (v.views ?? 0) < VIEW_FLOOR;
        const tone = v.brand ? "var(--ink)" : "var(--ink-3)";
        return (
          <li key={v.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0", borderTop: "1px solid var(--line)" }}>
            <div style={{ opacity: v.brand ? 1 : 0.55 }}>
              <Thumb src={v.thumbnail} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ font: "400 13px/1.45 var(--font-ui)", color: tone, ...ellipsis }}>{v.text || "No caption"}</div>
              <div style={small}>
                {[PLATFORM_LABEL[v.platform] ?? v.platform, v.postedAt ? day(v.postedAt) : null, v.brand ? null : "Other brand, not counted", low && !isPhone ? `Under ${VIEW_FLOOR} views` : null]
                  .filter(Boolean)
                  .join(" · ")}
                {v.url && (
                  <>
                    {" · "}
                    <a href={v.url} target="_blank" rel="noreferrer" style={{ color: "var(--accent-text)", fontWeight: 500, textDecoration: "none" }}>Open</a>
                  </>
                )}
              </div>
            </div>
            <div style={{ font: "650 14px var(--font-ui)", fontVariantNumeric: "tabular-nums", color: low ? "var(--warning-text)" : tone, flex: "none" }}>
              {v.views == null ? "" : num(v.views)}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Skeleton({ isNarrow }: { isNarrow: boolean }) {
  const block = (h: number) => <div style={{ height: h, borderRadius: 16, background: "var(--bg-2)" }} />;
  return (
    <div aria-busy="true" style={{ display: "grid", gridTemplateColumns: isNarrow ? "minmax(0, 1fr)" : "minmax(0, 1fr) 300px", gap: 16 }}>
      <div style={{ display: "grid", gap: 16 }}>
        {block(104)}
        {block(280)}
      </div>
      {!isNarrow && block(220)}
    </div>
  );
}

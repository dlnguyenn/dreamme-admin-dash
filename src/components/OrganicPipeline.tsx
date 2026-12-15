"use client";

/**
 * Organic Pipeline tab: the posts Dan makes himself on DreamMe's own social
 * accounts. Top: what is going out, one column per account, each draft with
 * its video. Below: how the posted ones are doing, laid out like Creator
 * Performance (totals, views by day, top posts, then one row per story with
 * its reposts under it). Data: /api/organic-pipeline, src/lib/organic-pipeline.ts.
 */

import * as React from "react";
import { PageHeader } from "./Shell";
import { Icons, type IconName } from "./Icons";
import { Card, ErrorBanner, Segmented, StatusPill } from "./porcelain";
import { useIsMobile } from "@/lib/useIsMobile";
import { axisTicks, windowRange } from "@/lib/creator-performance-view";
import { stageOf, type AccountColumn, type OrganicPipelineView, type OrganicPost, type PerfPost, type PerfWindow, type Stage, type StoryGroup } from "@/lib/organic-pipeline";

type WinKey = "d14" | "d30";

const PLATFORM_LABEL: Record<string, string> = { tiktok: "TikTok", instagram: "Instagram", facebook: "Facebook", youtube: "YouTube" };
const STAGE: Record<Stage, { text: string; kind: "neutral" | "attention" | "running" | "danger" }> = {
  draft: { text: "Draft", kind: "neutral" },
  scheduled: { text: "Scheduled", kind: "attention" },
  live: { text: "Live", kind: "running" },
  stopped: { text: "Stopped", kind: "danger" },
};

const num = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}K` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const small: React.CSSProperties = { font: "400 12.5px/1.45 var(--font-ui)", color: "var(--ink-3)", fontVariantNumeric: "tabular-nums" };
const label: React.CSSProperties = { font: "500 13px var(--font-ui)", color: "var(--ink-3)" };
const heading: React.CSSProperties = { margin: 0, font: "650 16px var(--font-ui)", color: "var(--ink)" };
const ellipsis: React.CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const clamp2: React.CSSProperties = { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" };
const sectionTitle: React.CSSProperties = { margin: "0 0 4px", font: "650 19px var(--font-ui)", color: "var(--ink)" };

export function OrganicPipeline() {
  const [data, setData] = React.useState<OrganicPipelineView | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [win, setWin] = React.useState<WinKey>("d14");
  const [playing, setPlaying] = React.useState<OrganicPost | null>(null);
  const isPhone = useIsMobile(640);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/organic-pipeline", { cache: "no-store" });
        const j = await res.json();
        if (!j.ok) throw new Error(j.error || `HTTP ${res.status}`);
        setData(j);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  const days = win === "d14" ? 14 : 30;
  const w = data?.windows[win] ?? null;
  const goingOut = data ? data.totals.draft + data.totals.scheduled : 0;

  return (
    <div>
      <PageHeader
        title="Organic Pipeline"
        subtitle="Posts you make yourself on DreamMe's own accounts"
        actions={<Segmented value={win} onChange={(v) => setWin(v as WinKey)} options={[{ value: "d14", label: "14 days" }, { value: "d30", label: "30 days" }]} />}
      />
      {error && <ErrorBanner>Couldn&apos;t load the organic pipeline: {error}</ErrorBanner>}
      {!data && !error && <div style={{ ...small, padding: "24px 2px" }}>Loading…</div>}
      {data && w && (
        <>
          <section>
            <h2 style={sectionTitle}>Going out</h2>
            <div style={{ ...small, marginBottom: 14 }}>
              {goingOut === 0
                ? "Nothing waiting to go out."
                : `${plural(data.totals.draft, "draft")}${data.totals.scheduled ? `, ${data.totals.scheduled} scheduled` : ""}, across ${plural(data.columns.filter((c) => c.counts.draft + c.counts.scheduled > 0).length, "account")}. Nothing goes live until you queue it.`}
            </div>
            {data.columns.length === 0 ? (
              <Card><div style={small}>No posts yet.</div></Card>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: isPhone ? "minmax(0, 1fr)" : "repeat(auto-fill, minmax(250px, 1fr))", gap: 14, alignItems: "start" }}>
                {data.columns.map((c) => <AccountCard key={c.account_id ?? "none"} col={c} onPlay={setPlaying} />)}
              </div>
            )}
          </section>

          <section style={{ marginTop: 36 }}>
            <h2 style={sectionTitle}>How your posts are doing</h2>
            <div style={{ ...small, marginBottom: 14 }}>
              {windowRange(Date.now(), days)} · posts that went live in these days
            </div>
            <Totals w={w} isPhone={isPhone} />
            {w.posted === 0 ? (
              <Card style={{ marginTop: 16 }}>
                <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                  <Icons.Trend size={18} style={{ color: "var(--ink-3)", flex: "none", marginTop: 2 }} />
                  <div>
                    <div style={{ font: "600 14px var(--font-ui)", color: "var(--ink)" }}>Nothing posted in these days yet</div>
                    <div style={{ ...small, marginTop: 4, maxWidth: "62ch" }}>
                      When a draft goes live, its views, likes and comments show here, with views gained each day and each story&apos;s reposts side by side.
                    </div>
                  </div>
                </div>
              </Card>
            ) : (
              <>
                <Card pad={isPhone ? "16px" : "20px 22px"} style={{ marginTop: 16 }}>
                  <ViewsChart w={w} height={isPhone ? 150 : 210} />
                </Card>
                <div style={{ marginTop: 16 }}>
                  <Stories stories={w.stories} isPhone={isPhone} />
                </div>
              </>
            )}
          </section>

          <p style={{ ...small, margin: "18px 2px 0", maxWidth: "78ch", lineHeight: 1.6 }}>
            Most posts are made in HumanPost; this page shows each one and the account it is meant for.
            {data.lastRead ? ` Numbers were last read ${day(`${data.lastRead}T12:00:00`)}.` : " No numbers have been read yet."}
          </p>
        </>
      )}
      {playing && <Player post={playing} onClose={() => setPlaying(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Going out: one card per account

function AccountCard({ col, onPlay }: { col: AccountColumn; onPlay: (p: OrganicPost) => void }) {
  const platform = col.posts[0]?.platform;
  const parts = [
    col.counts.draft ? plural(col.counts.draft, "draft") : null,
    col.counts.scheduled ? `${col.counts.scheduled} scheduled` : null,
    col.counts.live ? `${col.counts.live} live` : null,
  ].filter(Boolean);
  return (
    <Card pad="16px 16px 6px">
      <div style={{ minWidth: 0 }}>
        <div style={{ font: "650 15px/1.3 var(--font-ui)", color: "var(--ink)", ...ellipsis }} title={col.account_name}>{col.account_name}</div>
        <div style={{ ...small, marginTop: 2 }}>{[platform ? PLATFORM_LABEL[platform] ?? platform : null, parts.join(", ")].filter(Boolean).join(" · ")}</div>
      </div>
      <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0 }}>
        {col.posts.map((p) => <PostRow key={p.post_id} p={p} onPlay={onPlay} />)}
      </ul>
    </Card>
  );
}

function PostRow({ p, onPlay }: { p: OrganicPost; onPlay: (p: OrganicPost) => void }) {
  const stage = STAGE[stageOf(p.status)];
  const clip = p.clip ? p.clip.split("/").pop()?.replace(/\.[a-z0-9]+$/i, "") : null;
  return (
    <li style={{ display: "flex", gap: 12, padding: "10px 0", borderTop: "1px solid var(--line)" }}>
      <button
        type="button"
        onClick={() => onPlay(p)}
        disabled={!p.media_url}
        aria-label={`Play ${p.video ?? "video"}`}
        className="dm-tile"
        style={{ position: "relative", width: 58, aspectRatio: "9 / 16", borderRadius: 8, overflow: "hidden", background: "var(--bg-2)", flex: "none", padding: 0, border: 0, cursor: p.media_url ? "pointer" : "default" }}
      >
        {p.thumbnail_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.thumbnail_url} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        ) : (
          <Icons.Film size={16} style={{ color: "var(--ink-3)" }} />
        )}
        {p.media_url && (
          <span style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
            <span style={{ width: 24, height: 24, borderRadius: 999, background: "rgba(0,0,0,0.5)", display: "grid", placeItems: "center" }}>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M2.5 1.5v7l6-3.5z" fill="#fff" /></svg>
            </span>
          </span>
        )}
      </button>
      <div style={{ minWidth: 0, flex: 1, display: "grid", gap: 5, alignContent: "start" }}>
        <div style={{ display: "flex", gap: "6px 12px", flexWrap: "wrap", alignItems: "center" }}>
          {p.hold_reason ? <StatusPill kind="danger">Don&apos;t post</StatusPill> : <StatusPill kind={stage.kind}>{stage.text}</StatusPill>}
          {p.repost_of && <span style={{ ...small, fontSize: 12 }}>Repost, new clip</span>}
        </div>
        <div style={{ font: "500 13px/1.4 var(--font-ui)", color: "var(--ink)", ...clamp2 }} title={p.first_line ?? undefined}>
          {p.first_line ?? p.video ?? "Untitled"}
        </div>
        <div style={{ ...small, fontSize: 12, ...ellipsis }} title={p.clip ?? undefined}>
          {[clip, p.caption ? null : "no caption yet", p.posted_at ? day(p.posted_at) : null].filter(Boolean).join(" · ")}
        </div>
        {(p.hold_reason || p.notes) && (
          <div style={{ ...small, fontSize: 12, color: p.hold_reason ? "var(--danger-text)" : "var(--ink-3)" }}>{p.hold_reason ?? p.notes}</div>
        )}
        {p.post_url && (
          <a href={p.post_url} target="_blank" rel="noreferrer" style={{ font: "600 12.5px var(--font-ui)", color: "var(--accent-text)" }}>Open post</a>
        )}
      </div>
    </li>
  );
}

function Player({ post, onClose }: { post: OrganicPost; onClose: () => void }) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={post.video ?? "Video"}
      onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(20,18,16,0.72)", display: "grid", placeItems: "center", padding: 20 }}
    >
      <div onClick={(e) => e.stopPropagation()} style={{ display: "grid", gap: 10, justifyItems: "center" }}>
        <video
          src={post.media_url ?? undefined}
          poster={post.thumbnail_url ?? undefined}
          controls
          autoPlay
          playsInline
          style={{ height: "min(78vh, 720px)", aspectRatio: "9 / 16", borderRadius: 14, background: "#000", display: "block" }}
        />
        <div style={{ font: "500 13px var(--font-ui)", color: "#fff", textAlign: "center", maxWidth: 420 }}>
          {[post.account_name, post.video].filter(Boolean).join(" · ")}
        </div>
        {post.hold_reason && (
          <div style={{ font: "650 14px/1.45 var(--font-ui)", color: "#fff", textAlign: "center", maxWidth: 420 }}>Don&apos;t post: {post.hold_reason}</div>
        )}
        <button
          type="button"
          onClick={onClose}
          style={{ minHeight: 36, padding: "0 16px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.4)", background: "transparent", color: "#fff", font: "600 13px var(--font-ui)", cursor: "pointer" }}
        >
          Close
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Performance

function Totals({ w, isPhone }: { w: PerfWindow; isPhone: boolean }) {
  const cards: { icon: IconName; tone: string; name: string; value: string; wide?: boolean }[] = [
    { icon: "Eye", tone: "var(--cat-3)", name: "Views", value: w.posted ? num(w.views) : "—", wide: true },
    { icon: "Film", tone: "var(--cat-1)", name: "Posts live", value: String(w.posted) },
    { icon: "Heart", tone: "var(--cat-7)", name: "Likes", value: w.posted ? num(w.likes) : "—" },
    { icon: "Chat", tone: "var(--cat-2)", name: "Comments", value: w.posted ? num(w.comments) : "—" },
    { icon: "Share", tone: "var(--cat-5)", name: "Shares", value: w.posted ? num(w.shares) : "—" },
  ];
  return (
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
          </Card>
        );
      })}
    </div>
  );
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

function ViewsChart({ w, height }: { w: PerfWindow; height: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = React.useState<number | null>(null);
  const known = w.daily.filter((d) => d.gained != null);
  const total = known.reduce((n, d) => n + (d.gained ?? 0), 0);
  const ticks = axisTicks(Math.max(0, ...known.map((d) => d.gained ?? 0)));
  const top = ticks[ticks.length - 1];
  const left = 40;
  const right = 8;
  const plotW = Math.max(0, width - left - right);
  const plotH = height - 26;
  const n = w.daily.length;
  const x = (i: number) => left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v: number) => 6 + plotH - (v / top) * plotH;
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
          <h3 style={heading}>Views gained each day</h3>
          <div style={{ font: "650 24px/1.2 var(--font-ui)", color: "var(--ink)", fontVariantNumeric: "tabular-nums", marginTop: 6 }}>
            {known.length ? num(total) : "—"}
            <span style={{ ...small, marginLeft: 8 }}>in these days</span>
          </div>
        </div>
        <div style={{ ...small, minHeight: 18 }} aria-live="polite">
          {active ? `${day(`${active.date}T12:00:00Z`)}: ${active.gained == null ? "no reading" : `${active.gained.toLocaleString("en-US")} views`}` : ""}
        </div>
      </div>
      <div ref={ref} style={{ position: "relative", marginTop: 14, height }} onMouseLeave={() => setHover(null)}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={`Views gained each day, ${known.length ? num(total) : "none"} in total`} style={{ display: "block" }}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={left} x2={width - right} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeDasharray={t === 0 ? undefined : "3 4"} />
                <text x={left - 8} y={y(t) + 4} textAnchor="end" style={{ font: "400 11px var(--font-ui)", fill: "var(--ink-3)", fontVariantNumeric: "tabular-nums" }}>{num(t)}</text>
              </g>
            ))}
            {runs.map((r) =>
              r.length > 1 ? (
                <g key={r[0].i}>
                  <path d={`M${x(r[0].i)},${y(0)} ${r.map((p) => `L${x(p.i)},${y(p.v)}`).join(" ")} L${x(r[r.length - 1].i)},${y(0)} Z`} fill="var(--accent-soft)" opacity={0.7} />
                  <path d={r.map((p, k) => `${k ? "L" : "M"}${x(p.i)},${y(p.v)}`).join(" ")} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                </g>
              ) : null,
            )}
            {w.daily.map((d, i) => (d.gained == null ? null : <circle key={d.date} cx={x(i)} cy={y(d.gained)} r={hover === i ? 4.5 : 3} fill="var(--surface)" stroke="var(--accent)" strokeWidth={2} />))}
            {hover != null && <line x1={x(hover)} x2={x(hover)} y1={6} y2={y(0)} stroke="var(--line-2)" />}
            {w.daily.map((d, i) =>
              (i % labelEvery === 0 && n - 1 - i >= labelEvery * 0.8) || i === n - 1 ? (
                <text key={`l-${d.date}`} x={x(i)} y={height - 4} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} style={{ font: "400 11px var(--font-ui)", fill: "var(--ink-3)" }}>
                  {day(`${d.date}T12:00:00Z`)}
                </text>
              ) : null,
            )}
            {w.daily.map((d, i) => (
              <rect key={`h-${d.date}`} x={x(i) - plotW / Math.max(1, n - 1) / 2} y={0} width={plotW / Math.max(1, n - 1)} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}

function Stories({ stories, isPhone }: { stories: StoryGroup[]; isPhone: boolean }) {
  return (
    <Card pad="18px 20px 8px">
      <h3 style={heading}>By story</h3>
      <div style={{ ...small, marginTop: 3, marginBottom: 8 }}>Each story with its reposts, most views first</div>
      {stories.map((g) => (
        <div key={g.story} style={{ borderTop: "1px solid var(--line)", padding: "12px 0 6px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
            <div style={{ font: "600 13.5px/1.4 var(--font-ui)", color: "var(--ink)", minWidth: 0, ...clamp2 }}>{g.label}</div>
            <div style={{ font: "650 14px var(--font-ui)", color: "var(--ink)", fontVariantNumeric: "tabular-nums", flex: "none" }}>{num(g.views)} <span style={small}>views</span></div>
          </div>
          <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0 }}>
            {g.posts.map((p) => <StoryPost key={p.post_id} p={p} isPhone={isPhone} />)}
          </ul>
        </div>
      ))}
    </Card>
  );
}

function StoryPost({ p, isPhone }: { p: PerfPost; isPhone: boolean }) {
  const stat = (v: number | null, what: string) => (
    <span style={{ minWidth: isPhone ? 0 : 64, textAlign: "right" }}>
      <span style={{ font: "600 13px var(--font-ui)", color: "var(--ink)", fontVariantNumeric: "tabular-nums" }}>{v == null ? "—" : num(v)}</span>
      <span style={{ ...small, marginLeft: 4 }}>{what}</span>
    </span>
  );
  return (
    <li style={{ display: "flex", alignItems: "center", gap: 12, padding: "7px 0", flexWrap: isPhone ? "wrap" : "nowrap" }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ font: "500 13px var(--font-ui)", color: "var(--ink)", ...ellipsis }}>
          {p.post_url ? <a href={p.post_url} target="_blank" rel="noreferrer" style={{ color: "inherit" }}>{p.account_name ?? "Post"}</a> : p.account_name ?? "Post"}
        </div>
        <div style={{ ...small, ...ellipsis }}>{[p.repost_of ? "repost" : "first telling", p.posted_at ? day(p.posted_at) : null].filter(Boolean).join(" · ")}</div>
      </div>
      <div style={{ display: "flex", gap: 14, flex: "none" }}>
        {stat(p.views, "views")}
        {stat(p.likes, "likes")}
        {stat(p.comments, "comments")}
      </div>
    </li>
  );
}

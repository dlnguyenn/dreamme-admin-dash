"use client";

/** One post from the Organic Pipeline tab: the video beside its numbers, account and text. Read only. */

import * as React from "react";
import { Icons } from "./Icons";
import { engagementRate, stageOf, toolOf, type OrganicPost, type PerfPost, type PostInsights, type Share } from "@/lib/organic-pipeline";
import { Badge, badgeOf, dayOf, ellipsis, label, LineChart, num, orDash, pct, platformName, small, type Point } from "./OrganicParts";

const isPerf = (p: OrganicPost | PerfPost): p is PerfPost => "history" in p;
const h3: React.CSSProperties = { margin: "0 0 8px", font: "650 13.5px/1.3 var(--font-ui)", color: "var(--ink)" };
const well: React.CSSProperties = { border: "1px solid var(--line)", borderRadius: 12 };

export function OrganicPostDialog({ post, typical, onClose, onStep, isPhone }: {
  post: OrganicPost | PerfPost;
  /** Middle post by views on the same platform, to compare with. Null when there are too few. */
  typical: number | null;
  onClose: () => void;
  /** Move to the previous or next post in the list it was opened from; missing at the ends. */
  onStep: { prev?: () => void; next?: () => void };
  isPhone: boolean;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const body = React.useRef<HTMLDivElement>(null);
  const side = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const d = ref.current;
    if (d && !d.open) {
      d.showModal(); // gives Escape, the focus trap and focus back to the tile
      d.focus(); // not the video, which would take the arrow keys
    }
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = was; };
  }, []);
  React.useEffect(() => {
    body.current?.scrollTo(0, 0);
    side.current?.scrollTo(0, 0);
  }, [post.post_id]);

  const badge = badgeOf(post);
  const live = stageOf(post.status) === "live";
  const when = post.posted_at ? new Date(post.posted_at).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;
  const clip = post.clip?.split("/").pop()?.replace(/\.[a-z0-9]+$/i, "");
  const text = post.full_text ?? post.first_line;

  return (
    <dialog
      ref={ref}
      className="op-dialog"
      tabIndex={-1}
      aria-label={`${post.account_name ?? "Post"}, ${post.first_line ?? post.video ?? "video"}`}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).tagName === "VIDEO") return; // arrows seek there
        if (e.key === "ArrowLeft") onStep.prev?.();
        if (e.key === "ArrowRight") onStep.next?.();
      }}
      style={isPhone
        ? { width: "100vw", maxWidth: "100vw", height: "100dvh", maxHeight: "100dvh", borderRadius: 0 }
        : { width: "min(940px, calc(100vw - 48px))", maxWidth: "none", height: "min(780px, calc(100dvh - 48px))", maxHeight: "none", borderRadius: 20 }}
    >
      <div ref={body} style={{ display: isPhone ? "block" : "flex", height: "100%", overflowY: isPhone ? "auto" : "hidden" }}>
        <div style={{ padding: isPhone ? 0 : 8, flex: "none", height: isPhone ? "58dvh" : "100%", boxSizing: "border-box", display: "flex", justifyContent: "center", background: isPhone ? "#14110f" : undefined }}>
          {post.media_url ? (
            <video
              key={post.post_id}
              src={post.media_url}
              poster={post.thumbnail_url ?? undefined}
              controls
              playsInline
              preload="metadata"
              style={{ height: "100%", aspectRatio: "9 / 16", maxWidth: isPhone ? "100%" : 430, objectFit: "contain", borderRadius: isPhone ? 0 : 12, background: "#14110f", display: "block" }}
            />
          ) : (
            <div style={{ height: "100%", aspectRatio: "9 / 16", borderRadius: 12, background: "var(--bg-2)", display: "grid", placeItems: "center", color: "var(--ink-3)" }}><Icons.Film size={28} /></div>
          )}
        </div>

        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 4, padding: isPhone ? "12px 12px 8px 18px" : "16px 14px 10px 18px", position: isPhone ? "sticky" : undefined, top: 0, zIndex: 1, background: "var(--surface)" }}>
            <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 10 }}>
              {badge ? <Badge {...badge} /> : <Badge text="Live" bg="var(--success-soft)" fg="var(--success-text)" />}
              <span style={{ ...small, ...ellipsis }}>{when ?? (live ? "" : "Not posted yet")}</span>
            </div>
            <IconButton name="Previous post" onClick={onStep.prev}><Icons.ChevronLeft size={18} /></IconButton>
            <IconButton name="Next post" onClick={onStep.next}><Icons.ChevronRight size={18} /></IconButton>
            <IconButton name="Close" onClick={() => ref.current?.close()}><Icons.Close size={18} /></IconButton>
          </div>

          <div ref={side} style={{ flex: 1, overflowY: isPhone ? "visible" : "auto", padding: "4px 18px 24px", display: "grid", gap: 22, alignContent: "start" }}>
            {post.hold_reason && (
              <div style={{ padding: "12px 14px", borderRadius: 12, background: "var(--danger-soft)", color: "var(--danger-text)", font: "500 13.5px/1.5 var(--font-ui)" }}>{post.hold_reason}</div>
            )}

            {live && isPerf(post) && <Numbers p={post} typical={typical} />}
            {post.insights && <Insights d={post.insights} />}

            <section>
              <h3 style={h3}>Account</h3>
              <div style={{ ...well, display: "flex", alignItems: "center", gap: 12, padding: "11px 14px" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ font: "600 14px/1.35 var(--font-ui)", color: "var(--ink)", ...ellipsis }}>{post.account_name ?? "No account yet"}</div>
                  <div style={small}>{[platformName(post.platform), toolOf(post)].filter(Boolean).join(" · ")}</div>
                </div>
                {post.post_url
                  ? <a href={post.post_url} target="_blank" rel="noreferrer" style={{ font: "600 13.5px var(--font-ui)", color: "var(--accent-text)", whiteSpace: "nowrap", padding: "8px 0" }}>Open on {platformName(post.platform)}</a>
                  : live && <span style={small}>No link yet</span>}
              </div>
            </section>

            <TextBlock title="Caption" text={post.caption} empty={live ? "No caption saved for this post." : "No caption yet."} />
            {text && <TextBlock title="Text on the video" text={text} />}

            <section>
              <h3 style={h3}>Details</h3>
              <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "72px minmax(0, 1fr)", gap: "6px 12px", font: "400 13px/1.45 var(--font-ui)" }}>
                {([["Story", post.story_label], ["Version", post.repost_of ? "Repost with a new clip" : "First telling"], ["Clip", clip], ["Video", post.video]] as const)
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <React.Fragment key={k}>
                      <dt style={{ color: "var(--ink-3)" }}>{k}</dt>
                      <dd style={{ margin: 0, color: "var(--ink-2)", overflowWrap: "anywhere" }}>{v}</dd>
                    </React.Fragment>
                  ))}
              </dl>
              {post.notes && (
                <details style={{ marginTop: 10 }}>
                  <summary style={{ ...small, cursor: "pointer", padding: "4px 0" }}>Working notes</summary>
                  <p style={{ ...small, margin: "4px 0 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{post.notes}</p>
                </details>
              )}
            </section>
          </div>
        </div>
      </div>
    </dialog>
  );
}

function IconButton({ name, onClick, children }: { name: string; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={name} title={name} disabled={!onClick} onClick={onClick} className="dm-tile dm-tile-cell" style={{ width: 40, height: 40, borderRadius: 10, border: 0, display: "grid", placeItems: "center", color: "var(--ink-2)", cursor: onClick ? "pointer" : "default", opacity: onClick ? 1 : 0.3, flex: "none" }}>
      {children}
    </button>
  );
}

function StatGrid({ stats }: { stats: [string, string][] }) {
  return (
    <div style={{ ...well, display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 1, background: "var(--line)", overflow: "hidden" }}>
      {stats.map(([k, v]) => (
        <div key={k} style={{ background: "var(--surface)", padding: "10px 13px 11px" }}>
          <div style={{ ...label, fontSize: 12.5 }}>{k}</div>
          <div style={{ font: "650 17px/1.3 var(--font-ui)", color: "var(--ink)", fontVariantNumeric: "tabular-nums", marginTop: 2 }}>{v}</div>
        </div>
      ))}
    </div>
  );
}

function ChartHead({ title, at }: { title: string; at: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 4 }}>
      <span style={label}>{title}</span>
      <span style={small}>{at}</span>
    </div>
  );
}

function Numbers({ p, typical }: { p: PerfPost; typical: number | null }) {
  const [at, setAt] = React.useState<Point | null>(null);
  if (p.views == null) {
    return (
      <section>
        <h3 style={h3}>Stats</h3>
        <div style={{ ...well, ...small, fontSize: 13.5, padding: 14 }}>No numbers yet. {toolOf(p) ?? "The posting tool"} hasn&apos;t sent any for this post.</div>
      </section>
    );
  }
  const times = typical ? p.views / typical : null;
  const points: Point[] = p.history.map((h) => ({ label: dayOf(h.day), value: h.views }));
  // It had no views the moment it went up; without that start, a post first read a day later draws as a flat line.
  const went = p.posted_at?.slice(0, 10);
  if (went && points.length && went < p.history[0].day) points.unshift({ label: dayOf(went), value: 0 });
  return (
    <section>
      <h3 style={h3}>Stats</h3>
      <StatGrid
        stats={[
          ["Views", num(p.views)],
          ["Likes", orDash(p.likes)],
          ["Comments", orDash(p.comments)],
          ["Shares", orDash(p.shares)],
          ["Engagement", pct(engagementRate([p]))],
          [`vs typical ${platformName(p.platform)}`, times == null ? "—" : `${times >= 10 ? Math.round(times) : times.toFixed(1)}x`],
        ]}
      />
      {points.length > 1 && (
        <div style={{ marginTop: 16 }}>
          <ChartHead title="Total views by day" at={at?.value != null ? `${at.label}: ${at.value.toLocaleString("en-US")}` : ""} />
          <LineChart points={points} height={96} name="Total views by day" onActive={setAt} />
        </div>
      )}
    </section>
  );
}

function Insights({ d }: { d: PostInsights }) {
  const [at, setAt] = React.useState<Point | null>(null);
  const all: [string, string | null][] = [
    ["Average watch", d.avg_watch_seconds == null ? null : `${d.avg_watch_seconds.toFixed(1)}s`],
    ["Watched it all", d.watched_full_percent == null ? null : pct(d.watched_full_percent)],
    ["Left in first 3s", d.skip_percent == null ? null : pct(d.skip_percent)],
    ["Saves", d.saves == null ? null : num(d.saves)],
    ["New followers", d.new_followers == null ? null : num(d.new_followers)],
    ["Viewers measured", d.viewers == null ? null : num(d.viewers)],
  ];
  const stats = all.filter((s): s is [string, string] => s[1] != null);
  return (
    <section>
      <h3 style={h3}>How people watched</h3>
      {stats.length > 0 && <StatGrid stats={stats} />}
      {d.retention.length > 1 && (
        <div style={{ marginTop: 16 }}>
          <ChartHead title="Still watching, second by second" at={at?.value != null ? `${at.label}: ${pct(at.value)}` : ""} />
          <LineChart points={d.retention.map((r) => ({ label: `${r.second}s`, value: r.percent }))} height={110} max={100} name="Percent still watching" onActive={setAt} />
        </div>
      )}
      <div style={{ display: "grid", gap: 16, marginTop: 16 }}>
        <Bars title="Age" rows={d.age} />
        <Bars title="Gender" rows={d.gender} />
        <Bars title="Top countries" rows={d.locations.filter((l) => l.percent >= 1).slice(0, 4)} />
      </div>
      <div style={{ ...small, marginTop: 12 }}>
        Read {dayOf(d.read_on)}{d.views_at_read != null ? ` at ${num(d.views_at_read)} views` : ""}.
        {d.viewers != null && d.viewers < 1000 ? ` Based on ${num(d.viewers)} viewers, so treat it as a rough guide.` : ""}
      </div>
    </section>
  );
}

function Bars({ title, rows }: { title: string; rows: Share[] }) {
  if (!rows.length) return null;
  return (
    <div>
      <div style={{ ...label, marginBottom: 6 }}>{title}</div>
      {rows.map((r) => (
        <div key={r.label} style={{ display: "grid", gridTemplateColumns: "96px minmax(0, 1fr) 40px", gap: 10, alignItems: "center", padding: "3px 0", font: "400 13px/1.3 var(--font-ui)", color: "var(--ink-2)", fontVariantNumeric: "tabular-nums" }}>
          <span style={ellipsis}>{r.label[0].toUpperCase() + r.label.slice(1)}</span>
          <span style={{ height: 8, borderRadius: 4, background: "var(--bg-2)", overflow: "hidden" }}>
            <span style={{ display: "block", height: "100%", width: `${Math.min(100, r.percent)}%`, borderRadius: 4, background: "var(--accent)" }} />
          </span>
          <span style={{ textAlign: "right" }}>{Math.round(r.percent)}%</span>
        </div>
      ))}
    </div>
  );
}

function TextBlock({ title, text, empty }: { title: string; text: string | null; empty?: string }) {
  return (
    <section>
      <h3 style={h3}>{title}</h3>
      <div style={{ ...well, padding: "12px 14px", font: "400 14px/1.55 var(--font-ui)", color: text ? "var(--ink)" : "var(--ink-3)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text ?? empty}</div>
    </section>
  );
}

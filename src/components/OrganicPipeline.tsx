"use client";

/**
 * Organic Pipeline tab: the posts Dan makes himself on DreamMe's own social
 * accounts. Top: which posts brought yesterday's views (OrganicDays), then how
 * the posted ones are doing (views, engagement, posting days), then which accounts have posts ready, then every live post as a video tile, or the same posts by account or
 * story. Below: what is scheduled, then the drafts. A tile opens the post
 * (OrganicPostDialog). Data: /api/organic-pipeline, src/lib/organic-pipeline.ts.
 */

import * as React from "react";
import { PageHeader } from "./Shell";
import { Icons, type IconName } from "./Icons";
import { Card, ErrorBanner, Segmented } from "./porcelain";
import { OrganicPostDialog } from "./OrganicPostDialog";
import { OrganicDays } from "./OrganicDays";
import { OrganicReadiness } from "./OrganicReadiness";
import { Badge, badgeOf, day, dayOf, ellipsis, label, LineChart, num, orDash, pct, platformName, plural, small, where, type Point } from "./OrganicParts";
import { useIsMobile } from "@/lib/useIsMobile";
import { windowRange } from "@/lib/creator-performance-view";
import {
  engagementRate, ENGAGEMENT_MIN_VIEWS, groupStats, sortPosts, stageOf, typicalViews,
  type OrganicPipelineView, type OrganicPost, type PerfPost, type PerfWindow, type PostSort, type StoryGroup,
} from "@/lib/organic-pipeline";
import type { AccountReady } from "@/lib/organic-readiness";

type WinKey = "d14" | "d30";
type ListKey = "posts" | "accounts" | "stories";
type AnyPost = OrganicPost | PerfPost;

const SORTS: { value: PostSort; label: string }[] = [
  { value: "views", label: "Most views" },
  { value: "newest", label: "Newest" },
  { value: "engagement", label: "Best engagement" },
  { value: "likes", label: "Most likes" },
  { value: "comments", label: "Most comments" },
];
const sectionTitle: React.CSSProperties = { margin: 0, font: "650 20px/1.2 var(--font-ui)", letterSpacing: "-0.015em", color: "var(--ink)" };
const big: React.CSSProperties = { font: "650 32px/1.1 var(--font-ui)", letterSpacing: "-0.03em", color: "var(--ink)", fontVariantNumeric: "tabular-nums", margin: "6px 0 12px" };
const control: React.CSSProperties = { height: 40, boxSizing: "border-box", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", font: "500 13.5px var(--font-ui)", padding: "0 12px", minWidth: 0 };

export function OrganicPipeline() {
  const [data, setData] = React.useState<(OrganicPipelineView & { readiness: AccountReady[] }) | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [win, setWin] = React.useState<WinKey>("d14");
  const [list, setList] = React.useState<ListKey>("posts");
  const [sort, setSort] = React.useState<PostSort>("views");
  const [query, setQuery] = React.useState("");
  const [account, setAccount] = React.useState("");
  const [platform, setPlatform] = React.useState("");
  const [open, setOpen] = React.useState<{ from: AnyPost[]; id: string } | null>(null);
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

  const w = data?.windows[win] ?? null;
  // The live posts come second, so a post opened from the days shows its numbers.
  const byId = new Map<string, AnyPost>(data ? [...data.columns.flatMap((c) => c.posts), ...data.windows.d30.live].map((p) => [p.post_id, p]) : []);
  // The newest reading is taken partway through its day.
  const soFar = data?.windows.d14.daily.find((d) => d.date === data.lastRead);
  const everything: AnyPost[] = data && w ? [...w.live, ...data.scheduled, ...data.drafts] : [];
  const accounts = [...new Map(everything.filter((p) => p.account_id).map((p) => [p.account_id as string, `${p.account_name ?? p.account_id} (${platformName(p.platform)})`]))].sort((a, b) => a[1].localeCompare(b[1]));
  const platforms = [...new Set(everything.map((p) => p.platform))].sort();
  const q = query.trim().toLowerCase();
  const filtering = !!(q || account || platform);
  const match = (p: OrganicPost) =>
    (!account || p.account_id === account) &&
    (!platform || p.platform === platform) &&
    (!q || [p.account_name, p.first_line, p.full_text, p.caption, p.story_label, p.video].some((t) => t?.toLowerCase().includes(q)));
  const clear = () => {
    setQuery("");
    setAccount("");
    setPlatform("");
  };

  const live = w ? sortPosts(w.live.filter(match), sort) : [];
  const scheduled = data?.scheduled.filter(match) ?? [];
  const drafts = data?.drafts.filter(match) ?? [];
  const stories = (w?.stories ?? []).map((g) => ({ ...g, posts: g.posts.filter(match) })).filter((g) => g.posts.length);
  const show = (from: AnyPost[]) => (p: AnyPost) => setOpen({ from, id: p.post_id });

  const at = open ? open.from.findIndex((p) => p.post_id === open.id) : -1;
  const current = open && at >= 0 ? open.from[at] : null;
  const step = (i: number) => (open && open.from[i] ? () => setOpen({ from: open.from, id: open.from[i].post_id }) : undefined);
  const peers = current && w ? w.live.filter((p) => p.platform === current.platform && p.views != null) : [];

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
          <OrganicDays
            days={data.days}
            formats={data.formats}
            soFar={soFar?.gained != null ? { date: soFar.date, gained: soFar.gained } : null}
            postOf={(id) => byId.get(id)}
            isPhone={isPhone}
            titleStyle={sectionTitle}
            onOpen={(from, id) => setOpen({ from, id })}
          />
          <Summary w={w} days={win === "d14" ? 14 : 30} lastRead={data.lastRead} isPhone={isPhone} />
          <OrganicReadiness accounts={data.readiness} isPhone={isPhone} titleStyle={sectionTitle} />

          <section style={{ marginTop: 32 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <h2 style={sectionTitle}>Live posts <Count n={live.length} /></h2>
              <Segmented value={list} onChange={(v) => setList(v as ListKey)} options={[{ value: "posts", label: "Posts" }, { value: "accounts", label: "Accounts" }, { value: "stories", label: "Stories" }]} />
            </div>
            {data.totals.live > w.posted && <div style={{ ...small, marginTop: 4 }}>{plural(data.totals.live - w.posted, "older post")} went up before these days.</div>}

            <div style={{ display: isPhone ? "grid" : "flex", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8, margin: "14px 0 16px" }}>
              <label style={{ position: "relative", gridColumn: "1 / -1", ...(isPhone ? {} : { flex: "1 1 160px", maxWidth: 340, marginRight: "auto" }) }}>
                <Icons.Search size={16} style={{ position: "absolute", left: 12, top: 12, color: "var(--ink-3)", pointerEvents: "none" }} />
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search posts" aria-label="Search posts" style={{ ...control, width: "100%", paddingLeft: 36, fontSize: isPhone ? 16 : 13.5 }} />
              </label>
              {list === "posts" && <Pick name="Sort by" value={sort} onChange={(v) => setSort(v as PostSort)} options={SORTS} wide={isPhone} />}
              <Pick name="Platform" value={platform} onChange={setPlatform} options={[{ value: "", label: "All platforms" }, ...platforms.map((p) => ({ value: p, label: platformName(p) }))]} />
              <Pick name="Account" value={account} onChange={setAccount} options={[{ value: "", label: "All accounts" }, ...accounts.map(([value, l]) => ({ value, label: l }))]} />
            </div>

            {live.length === 0 ? (
              <Card pad="28px 24px">
                <div style={{ font: "600 15px var(--font-ui)", color: "var(--ink)" }}>{filtering ? "No live posts match" : "Nothing posted in these days yet"}</div>
                <div style={{ ...small, marginTop: 4, maxWidth: "62ch" }}>{filtering ? "Try another word, account or platform." : "When a draft goes live it shows here with its views, likes and comments."}</div>
                {filtering && <button type="button" onClick={clear} style={{ ...control, marginTop: 14, cursor: "pointer", fontWeight: 600 }}>Clear filters</button>}
              </Card>
            ) : list === "posts" ? (
              <>
                <Tiles posts={live} isPhone={isPhone} onOpen={show(live)} />
                {sort === "engagement" && <div style={{ ...small, marginTop: 10 }}>Posts with fewer than {ENGAGEMENT_MIN_VIEWS} views come last, since one like moves their rate a lot.</div>}
              </>
            ) : list === "accounts" ? (
              <Accounts
                posts={live}
                isPhone={isPhone}
                onPick={(id) => {
                  setAccount(id);
                  setList("posts");
                }}
              />
            ) : (
              <Stories stories={stories} isPhone={isPhone} onOpen={show} />
            )}
          </section>

          {(!filtering || scheduled.length > 0) && (
            <Waiting title="Scheduled" posts={scheduled} note={scheduled.length ? "Queued or on their way out. They move up once they are live." : "Nothing is scheduled right now."} isPhone={isPhone} onOpen={show(scheduled)} />
          )}
          {(!filtering || drafts.length > 0) && (
            <Waiting title="Drafts" posts={drafts} note={drafts.length ? "Nothing here goes live until you queue it." : "No drafts waiting."} isPhone={isPhone} onOpen={show(drafts)} />
          )}

          <p style={{ ...small, margin: "28px 2px 0", maxWidth: "72ch", lineHeight: 1.6 }}>
            Posts come from Pamba and HumanPost, read once a day.
            {data.lastRead ? ` Numbers were last read ${dayOf(data.lastRead)}.` : " No numbers have been read yet."} Engagement is likes, comments and shares divided by views.
          </p>
        </>
      )}
      {current && (
        <OrganicPostDialog
          post={current}
          typical={peers.length >= 3 ? typicalViews(peers) : null}
          isPhone={isPhone}
          onClose={() => setOpen(null)}
          onStep={{ prev: step(at - 1), next: step(at + 1) }}
        />
      )}
    </div>
  );
}

const Count = ({ n }: { n: number }) => <span style={{ color: "var(--ink-3)", fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{n}</span>;

function Pick({ name, value, onChange, options, wide }: { name: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; wide?: boolean }) {
  return (
    <select aria-label={name} value={value} onChange={(e) => onChange(e.target.value)} style={{ ...control, cursor: "pointer", maxWidth: wide ? undefined : 230, gridColumn: wide ? "1 / -1" : undefined, textOverflow: "ellipsis" }}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

// ---------------------------------------------------------------------------
// The numbers at the top

function Summary({ w, days, lastRead, isPhone }: { w: PerfWindow; days: number; lastRead: string | null; isPhone: boolean }) {
  const [at, setAt] = React.useState<Point | null>(null);
  const read = w.live.filter((p) => p.views != null);
  const unread = w.posted - read.length;
  const rows: [IconName, string, number][] = [["Heart", "Likes", w.likes], ["Chat", "Comments", w.comments], ["Share", "Shares", w.shares]];
  return (
    <section aria-label="How your posts are doing">
      <div style={{ display: "grid", gridTemplateColumns: isPhone ? "minmax(0, 1fr)" : "minmax(0, 1.35fr) minmax(0, 1fr) minmax(0, 1fr)", gap: 14 }}>
        <Card pad="18px 20px 14px">
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span style={label}>Total views</span>
            <span style={small} aria-live="polite">{at ? `${at.label}: ${at.value == null ? "no reading" : `+${at.value.toLocaleString("en-US")}`}` : "Gained each day"}</span>
          </div>
          <div style={big}>{read.length ? num(w.views) : "—"}</div>
          <LineChart name="Views gained each day" height={104} points={w.daily.map((d) => ({ label: d.date === lastRead ? `${dayOf(d.date)} so far` : dayOf(d.date), value: d.gained }))} onActive={setAt} />
        </Card>

        <Card pad="18px 20px 14px">
          <div style={label}>Engagement rate</div>
          <div style={big}>{pct(engagementRate(w.live))}</div>
          {rows.map(([icon, name, n]) => {
            const Icon = Icons[icon];
            return (
              <div key={name} style={{ display: "grid", gridTemplateColumns: "18px minmax(0, 1fr) auto 48px", gap: 8, alignItems: "center", height: 34, borderTop: "1px solid var(--line)", font: "500 13.5px var(--font-ui)", color: "var(--ink-2)", fontVariantNumeric: "tabular-nums" }}>
                <Icon size={15} style={{ color: "var(--ink-3)" }} />
                <span>{name}</span>
                <span style={{ fontWeight: 650, color: "var(--ink)" }}>{read.length ? num(n) : "—"}</span>
                <span style={{ ...small, textAlign: "right" }}>{pct(w.views ? (n / w.views) * 100 : null)}</span>
              </div>
            );
          })}
        </Card>

        <Card pad="18px 20px 14px">
          <div style={label}>Posts live</div>
          <div style={big}>{w.posted}</div>
          <PostingDays posts={w.live} days={days} />
          <div style={{ ...small, marginTop: 10 }}>{windowRange(Date.now(), days)}</div>
        </Card>
      </div>

      <Card pad={0} style={{ marginTop: 14, overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: isPhone ? "repeat(2, minmax(0, 1fr))" : "repeat(auto-fit, minmax(150px, 1fr))", gap: 1, background: "var(--line)" }}>
          <Fact name="Typical post" value={orDash(typicalViews(w.live))} note="views, middle of all posts" />
          {groupStats(w.live, "platform").map((g) => (
            <Fact key={g.key} name={platformName(g.key)} value={g.read ? num(g.views) : "—"} note={`views, ${plural(g.posts, "post")}, ${pct(g.engagement)} engaged`} />
          ))}
          <Fact name="No numbers yet" value={String(unread)} note={unread ? "live, but not read" : "every post is read"} />
        </div>
      </Card>
    </section>
  );
}

function Fact({ name, value, note }: { name: string; value: string; note: string }) {
  return (
    <div style={{ background: "var(--surface)", padding: "13px 20px 14px" }}>
      <div style={label}>{name}</div>
      <div style={{ font: "650 19px/1.3 var(--font-ui)", letterSpacing: "-0.01em", color: "var(--ink)", fontVariantNumeric: "tabular-nums", marginTop: 2 }}>{value}</div>
      <div style={{ ...small, marginTop: 1 }}>{note}</div>
    </div>
  );
}

/** One square a day, darker with more posts, today outlined. */
function PostingDays({ posts, days }: { posts: PerfPost[]; days: number }) {
  const key = (t: Date) => t.toLocaleDateString("en-CA");
  const by = new Map<string, number>();
  for (const p of posts) {
    if (!p.posted_at) continue;
    const k = key(new Date(p.posted_at));
    by.set(k, (by.get(k) ?? 0) + 1);
  }
  const most = Math.max(1, ...by.values());
  const cells = Array.from({ length: days }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (days - 1 - i));
    return { d, n: by.get(key(d)) ?? 0, today: i === days - 1 };
  });
  return (
    <div role="img" aria-label={`Posts went up on ${plural(by.size, "day")} of the last ${days}`} style={{ display: "grid", gridTemplateColumns: `repeat(${days === 14 ? 7 : 10}, minmax(0, 1fr))`, gap: 5 }}>
      {cells.map(({ d, n, today }) => (
        <span
          key={key(d)}
          title={`${day(d.toISOString())}: ${plural(n, "post")}`}
          style={{ height: days === 14 ? 32 : 20, borderRadius: 6, background: n ? `color-mix(in srgb, var(--accent) ${25 + Math.round((n / most) * 75)}%, var(--surface))` : "var(--bg-2)", boxShadow: today ? "0 0 0 1.5px var(--ink-3)" : undefined }}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Video tiles

function Tiles({ posts, isPhone, onOpen }: { posts: AnyPost[]; isPhone: boolean; onOpen: (p: AnyPost) => void }) {
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gridTemplateColumns: isPhone ? "repeat(2, minmax(0, 1fr))" : "repeat(auto-fill, minmax(176px, 1fr))", gap: isPhone ? 8 : 12 }}>
      {posts.map((p) => <li key={p.post_id} style={{ minWidth: 0 }}><Tile p={p} onOpen={onOpen} /></li>)}
    </ul>
  );
}

// Colours on the picture are fixed: the picture does not change with the theme.
const ON_PICTURE = "#fff";
const ON_PICTURE_2 = "rgba(255,255,255,0.82)";

function Tile({ p, onOpen }: { p: AnyPost; onOpen: (p: AnyPost) => void }) {
  const badge = badgeOf(p);
  const perf = "history" in p && stageOf(p.status) === "live" ? p : null;
  const stats: [IconName, string, number | null][] = perf ? [["Eye", "views", perf.views], ["Heart", "likes", perf.likes], ["Chat", "comments", perf.comments], ["Share", "shares", perf.shares]] : [];
  const spoken = perf ? (perf.views == null ? ["no numbers yet"] : stats.map(([, n, v]) => `${v ?? 0} ${n}`)) : [];
  return (
    <button
      type="button"
      onClick={() => onOpen(p)}
      className="op-tile dm-tile"
      aria-label={[p.account_name ?? "No account", platformName(p.platform), badge?.text, p.first_line ?? p.video, ...spoken].filter(Boolean).join(", ")}
      style={{ position: "relative", display: "block", width: "100%", aspectRatio: "9 / 16", borderRadius: 14, overflow: "hidden", border: 0, padding: 0, background: "#2a2420", cursor: "pointer", textAlign: "left" }}
    >
      {p.thumbnail_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.thumbnail_url} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      ) : (
        <span style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: ON_PICTURE_2 }}><Icons.Film size={24} /></span>
      )}
      <span style={{ position: "absolute", top: 8, right: 8 }}>
        {badge ? <Badge {...badge} /> : p.posted_at && <Badge text={day(p.posted_at)} bg="rgba(20,17,15,0.62)" fg={ON_PICTURE} />}
      </span>
      <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "44px 11px 11px", background: "linear-gradient(transparent, rgba(16,13,11,0.62) 42%, rgba(16,13,11,0.9))", display: "grid", gap: 3 }}>
        {perf && perf.views == null && <span style={{ font: "500 12.5px/1.4 var(--font-ui)", color: ON_PICTURE_2 }}>No numbers yet</span>}
        {perf && perf.views != null && (
          <span style={{ display: "flex", gap: 9, alignItems: "center", color: ON_PICTURE, font: "600 12.5px/1.4 var(--font-ui)", fontVariantNumeric: "tabular-nums" }}>
            {stats.map(([icon, name, v]) => {
              const Icon = Icons[icon];
              return <span key={name} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}><Icon size={13} style={{ opacity: 0.85 }} />{orDash(v)}</span>;
            })}
          </span>
        )}
        <span style={{ font: "600 13px/1.35 var(--font-ui)", color: ON_PICTURE, ...ellipsis }}>{p.account_name ?? "No account yet"}</span>
        <span style={{ font: "400 12px/1.35 var(--font-ui)", color: ON_PICTURE_2, ...ellipsis }}>{where(p)}</span>
      </span>
    </button>
  );
}

function Waiting({ title, note, posts, isPhone, onOpen }: { title: string; note: string; posts: OrganicPost[]; isPhone: boolean; onOpen: (p: AnyPost) => void }) {
  return (
    <section style={{ marginTop: 40 }}>
      <h2 style={sectionTitle}>{title} <Count n={posts.length} /></h2>
      <div style={{ ...small, margin: "4px 0 14px" }}>{note}</div>
      {posts.length > 0 && <Tiles posts={posts} isPhone={isPhone} onOpen={onOpen} />}
    </section>
  );
}

// ---------------------------------------------------------------------------
// The same live posts by account and by story

function Accounts({ posts, isPhone, onPick }: { posts: PerfPost[]; isPhone: boolean; onPick: (id: string) => void }) {
  const cell: React.CSSProperties = { padding: "12px 0 12px 14px", textAlign: "right", font: "500 14px var(--font-ui)", color: "var(--ink)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const head: React.CSSProperties = { ...cell, ...label, padding: "6px 0 10px 14px" };
  return (
    <Card pad={isPhone ? "10px 16px 4px" : "12px 20px 6px"}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th scope="col" style={{ ...head, textAlign: "left", paddingLeft: 0 }}>Account</th>
            {!isPhone && <th scope="col" style={head}>Posts</th>}
            <th scope="col" style={head}>Views</th>
            {!isPhone && <th scope="col" style={head}>Typical post</th>}
            <th scope="col" style={head}>Engagement</th>
          </tr>
        </thead>
        <tbody>
          {groupStats(posts, "account").map((g) => (
            <tr key={g.key} style={{ borderTop: "1px solid var(--line)" }}>
              <th scope="row" style={{ textAlign: "left", padding: "8px 0", fontWeight: 400, maxWidth: isPhone ? 150 : undefined }}>
                <button type="button" onClick={() => onPick(g.key)} title="See these posts" style={{ border: 0, background: "transparent", padding: "3px 0", cursor: "pointer", textAlign: "left", maxWidth: "100%" }}>
                  <span style={{ display: "block", font: "600 14px/1.35 var(--font-ui)", color: "var(--ink)", ...ellipsis }}>{g.name}</span>
                  <span style={{ display: "block", ...small }}>{platformName(g.platform)}{isPhone ? `, ${plural(g.posts, "post")}` : ""}</span>
                </button>
              </th>
              {!isPhone && <td style={cell}>{g.posts}</td>}
              <td style={{ ...cell, fontWeight: 650 }}>{g.read ? num(g.views) : "—"}</td>
              {!isPhone && <td style={cell}>{orDash(g.typical)}</td>}
              <td style={cell}>{pct(g.engagement)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Stories({ stories, isPhone, onOpen }: { stories: StoryGroup[]; isPhone: boolean; onOpen: (from: AnyPost[]) => (p: AnyPost) => void }) {
  return (
    <div style={{ display: "grid", gap: 28 }}>
      {stories.map((g) => {
        const read = g.posts.filter((p) => p.views != null);
        const views = read.reduce((n, p) => n + (p.views ?? 0), 0);
        return (
          <div key={g.story}>
            <div style={{ font: "600 15px/1.4 var(--font-ui)", color: "var(--ink)", maxWidth: "70ch" }}>{g.label}</div>
            <div style={{ ...small, margin: "2px 0 10px" }}>
              {plural(g.posts.length, "post")}, {read.length ? `${num(views)} views, ${pct(engagementRate(g.posts))} engaged` : "no numbers yet"}
            </div>
            <Tiles posts={g.posts} isPhone={isPhone} onOpen={onOpen(g.posts)} />
          </div>
        );
      })}
    </div>
  );
}

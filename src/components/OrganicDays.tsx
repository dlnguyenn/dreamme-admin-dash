"use client";

/**
 * Top of the Organic Pipeline tab: which posts brought a day's views, and which
 * formats start best. The day bars are the picker and open on the last finished
 * day. Numbers: dayResults and formatResults in src/lib/organic-pipeline.ts.
 */

import * as React from "react";
import { Icons } from "./Icons";
import { Card } from "./porcelain";
import { day, dayOf, ellipsis, label, plural, platformName, small } from "./OrganicParts";
import { formatOf, type DayPost, type DayResult, type FormatResults, type OrganicPost } from "@/lib/organic-pipeline";

const SHOWN = 5;
const full = (n: number) => n.toLocaleString("en-US");
const views = (n: number) => `${full(n)} ${n === 1 ? "view" : "views"}`;
const columns = (thumbs: boolean) => `${thumbs ? "38px " : ""}minmax(0, 1.5fr) minmax(0, 1fr) minmax(84px, 0.7fr) 92px`;
const numbers: React.CSSProperties = { fontVariantNumeric: "tabular-nums" };
const strong: React.CSSProperties = { font: "600 14px/1.35 var(--font-ui)", color: "var(--ink)", ...numbers };
const twoLines: React.CSSProperties = { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" };

export function OrganicDays({ days, formats, soFar, postOf, isPhone, titleStyle, onOpen }: {
  days: DayResult[];
  formats: FormatResults[];
  /** The day still being counted. */
  soFar: { date: string; gained: number } | null;
  postOf: (id: string) => OrganicPost | undefined;
  isPhone: boolean;
  titleStyle: React.CSSProperties;
  onOpen: (from: OrganicPost[], id: string) => void;
}) {
  const [picked, setPicked] = React.useState<string | null>(null);
  const [all, setAll] = React.useState(false);
  const at = Math.max(0, days.findIndex((d) => d.date === picked));
  const d = days[at];
  if (!d) return null;
  const before = days[at + 1];
  const won = d.posts.flatMap((g) => {
    const post = postOf(g.post_id);
    return post ? [{ ...g, post }] : [];
  });
  const shown = all ? won : won.slice(0, SHOWN);
  const thumbs = shown.some((w) => w.post.thumbnail_url);
  const name = relative(d.date);

  return (
    <section aria-label="Views by day" style={{ marginBottom: 32 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "2px 12px", flexWrap: "wrap", marginBottom: 12 }}>
        <h2 style={titleStyle} aria-live="polite">
          {name ? <>{name} <span style={{ color: "var(--ink-3)", fontWeight: 500 }}>{dayOf(d.date)}</span></> : dayOf(d.date)}
        </h2>
        {soFar && <span style={{ ...small, ...numbers }}>{relative(soFar.date) === "Today" ? "Today so far" : `${dayOf(soFar.date)}, only part counted`}: {views(soFar.gained)}</span>}
      </div>

      <DayBars days={days} selected={d.date} isPhone={isPhone} onPick={(date) => { setPicked(date); setAll(false); }} />

      <div style={{ display: "grid", gridTemplateColumns: isPhone || !formats.length ? "minmax(0, 1fr)" : "minmax(0, 1.9fr) minmax(0, 1fr)", gap: 14, marginTop: 14, alignItems: "start" }}>
        <Card pad={isPhone ? "16px 16px 14px" : "18px 20px 16px"}>
          <div style={label}>Views gained</div>
          <div style={{ font: "650 32px/1.1 var(--font-ui)", letterSpacing: "-0.03em", color: "var(--ink)", margin: "6px 0 4px", ...numbers }}>{full(d.gained)}</div>
          {before && <div style={{ ...small, ...numbers }}>{compare(d.gained, before)}</div>}
          {Object.entries(d.unread).map(([p, n]) => (
            <div key={p} style={{ ...small, marginTop: 2 }}>
              {plural(n, `live ${platformName(p)} post`)} had no reading that day, so {n === 1 ? "its" : "their"} views are missing here.
            </div>
          ))}

          {won.length > 0 && (
            <>
            {!isPhone && (
              <div aria-hidden style={{ ...label, display: "grid", gridTemplateColumns: columns(thumbs), gap: 14, marginTop: 16 }}>
                <span style={{ gridColumn: thumbs ? "span 2" : undefined }}>Post</span><span>Format</span><span>Share of the day</span><span style={{ textAlign: "right" }}>Views that day</span>
              </div>
            )}
            <ul style={{ listStyle: "none", margin: isPhone ? "10px -8px 0" : "4px -8px 0", padding: 0 }}>
              {shown.map((w) => <li key={w.post_id}><Row w={w} dayTotal={d.gained} isPhone={isPhone} thumbs={thumbs} onOpen={() => onOpen(won.map((x) => x.post), w.post_id)} /></li>)}
            </ul>
            </>
          )}
          {won.length > SHOWN && (
            <button type="button" onClick={() => setAll(!all)} aria-expanded={all} style={{ minHeight: 44, padding: "0 16px", marginTop: 8, borderRadius: 10, border: "1px solid var(--line-2)", background: "var(--surface)", color: "var(--ink)", font: "600 13.5px var(--font-ui)", cursor: "pointer", width: isPhone ? "100%" : undefined }}>
              {all ? `Show top ${SHOWN}` : `Show all ${won.length}`}
            </button>
          )}
          <div style={{ ...small, marginTop: 12 }}>Days end at {dayEnd(d.date)}, so a post from later that evening counts on the next day.</div>
        </Card>

        {formats.length > 0 && (
          <Card pad={isPhone ? "16px" : "18px 20px 20px"}>
            <h3 style={{ margin: 0, font: "600 15px/1.4 var(--font-ui)", color: "var(--ink)" }}>What to make more of</h3>
            {formats.map((f) => <Formats key={f.platform} f={f} postOf={postOf} />)}
          </Card>
        )}
      </div>
    </section>
  );
}

/** "Today" or "Yesterday" where the reader is, else null. */
function relative(date: string): string | null {
  const local = (back: number) => {
    const t = new Date();
    t.setDate(t.getDate() - back);
    return t.toLocaleDateString("en-CA");
  };
  return date === local(0) ? "Today" : date === local(1) ? "Yesterday" : null;
}

/** Readings are by UTC day; say when that day ends where the reader is ("7 PM"). */
const dayEnd = (date: string) => new Date(Date.parse(date) + 86_400_000).toLocaleTimeString("en-US", { hour: "numeric" });

function compare(gained: number, before: DayResult): string {
  const diff = gained - before.gained;
  const than = `${dayOf(before.date)}, which got ${full(before.gained)}`;
  return diff === 0 ? `Same as ${dayOf(before.date)}` : `${full(Math.abs(diff))} ${diff > 0 ? "more" : "fewer"} than ${than}`;
}

function DayBars({ days, selected, isPhone, onPick }: { days: DayResult[]; selected: string; isPhone: boolean; onPick: (date: string) => void }) {
  const top = Math.max(1, ...days.map((d) => d.gained));
  return (
    <Card pad={isPhone ? "10px 8px" : "12px 14px"}>
      <div role="group" aria-label="Pick a day" style={{ display: "grid", gridTemplateColumns: `repeat(${isPhone ? 7 : Math.max(7, days.length)}, minmax(0, 1fr))`, rowGap: 6 }}>
        {[...days].reverse().map((d) => {
          const on = d.date === selected;
          return (
            <button
              key={d.date}
              type="button"
              aria-pressed={on}
              aria-label={`${dayOf(d.date)}, ${full(d.gained)} views`}
              onClick={() => onPick(d.date)}
              className="op-row"
              style={{ border: 0, background: "transparent", borderRadius: 10, padding: "6px 2px", cursor: "pointer", display: "grid", justifyItems: "center", gap: 6, minWidth: 0, fontFamily: "var(--font-ui)", fontSize: 12.5, lineHeight: 1.3, fontWeight: on ? 650 : 500, color: on ? "var(--ink)" : "var(--ink-3)", ...numbers }}
            >
              <span>{full(d.gained)}</span>
              <span style={{ height: isPhone ? 40 : 52, width: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
                <span style={{ width: "55%", maxWidth: 40, height: `${Math.max(5, (d.gained / top) * 100)}%`, borderRadius: "5px 5px 0 0", background: on ? "var(--accent)" : "var(--line-2)" }} />
              </span>
              <span>{isPhone ? Number(d.date.slice(8)) : dayOf(d.date)}</span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

function Bar({ share, width }: { share: number; width?: number | string }) {
  return (
    <span aria-hidden style={{ display: "block", flex: width ? undefined : 1, width, height: 7, borderRadius: 4, background: "var(--bg-2)", overflow: "hidden" }}>
      <span style={{ display: "block", height: "100%", width: `${Math.max(2, share * 100)}%`, borderRadius: 4, background: "var(--accent)" }} />
    </span>
  );
}

function Row({ w, dayTotal, isPhone, thumbs, onOpen }: { w: DayPost & { post: OrganicPost }; dayTotal: number; isPhone: boolean; thumbs: boolean; onOpen: () => void }) {
  const p = w.post;
  const share = dayTotal ? w.gained / dayTotal : 0;
  const percent = share > 0 && share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`;
  const format = formatOf(p) ?? p.story_label;
  const when = w.isNew ? "New that day" : p.posted_at ? `Posted ${day(p.posted_at)}` : "";
  const who = <span style={{ ...strong, ...ellipsis, display: "block" }}>{p.account_name ?? "No account"}, {platformName(p.platform)}</span>;
  const line = <span style={{ ...small, ...twoLines, color: "var(--ink-2)" }}>{p.first_line ?? p.video}</span>;
  const thumb = thumbs && (
    <span style={{ width: 38, height: 54, borderRadius: 7, overflow: "hidden", background: "#2a2420", display: "grid", placeItems: "center", color: "rgba(255,255,255,0.82)" }}>
      {p.thumbnail_url
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={p.thumbnail_url} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        : <Icons.Film size={15} />}
    </span>
  );
  const button: React.CSSProperties = { width: "100%", border: 0, background: "transparent", borderRadius: 10, padding: 8, cursor: "pointer", textAlign: "left", display: "grid", alignItems: "center", ...numbers };
  const spoken = `${p.account_name ?? "No account"}, ${platformName(p.platform)}, ${p.first_line ?? p.video ?? ""}, ${full(w.gained)} views that day, ${percent} of the day, ${full(w.total)} in total by then`;

  if (isPhone) {
    return (
      <button type="button" className="op-row" aria-label={spoken} onClick={onOpen} style={{ ...button, gridTemplateColumns: thumbs ? "38px minmax(0, 1fr)" : "minmax(0, 1fr)", gap: 12, alignItems: "start" }}>
        {thumb}
        <span style={{ display: "grid", gap: 3, minWidth: 0 }}>
          <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>{who}<span style={{ ...strong, whiteSpace: "nowrap" }}>{views(w.gained)}</span></span>
          {line}
          <span style={{ ...small, display: "flex", justifyContent: "space-between", gap: 8 }}><span style={ellipsis}>{format}</span><span style={{ whiteSpace: "nowrap" }}>{when}</span></span>
          <span style={{ ...small, display: "flex", alignItems: "center", gap: 8 }}><Bar share={share} width={90} />{percent} of the day{!w.isNew && <span style={{ marginLeft: "auto" }}>{full(w.total)} by then</span>}</span>
        </span>
      </button>
    );
  }
  return (
    <button type="button" className="op-row" aria-label={spoken} onClick={onOpen} style={{ ...button, gridTemplateColumns: columns(thumbs), gap: 14 }}>
      {thumb}
      <span style={{ minWidth: 0 }}>{who}{line}</span>
      <span style={{ minWidth: 0 }}><span style={{ ...strong, font: "500 13.5px/1.35 var(--font-ui)", ...twoLines }}>{format}</span><span style={small}>{when}</span></span>
      <span style={{ ...small, display: "flex", alignItems: "center", gap: 8 }}><Bar share={share} /><span style={{ minWidth: 30, textAlign: "right" }}>{percent}</span></span>
      <span style={{ textAlign: "right" }}><span style={{ ...strong, display: "block" }}>{full(w.gained)}</span>{!w.isNew && <span style={small}>{full(w.total)} by then</span>}</span>
    </button>
  );
}

function Formats({ f, postOf }: { f: FormatResults; postOf: (id: string) => OrganicPost | undefined }) {
  const top = Math.max(1, ...f.formats.map((x) => x.typical));
  const counts = f.formats.map((x) => x.posts);
  const least = Math.min(...counts);
  const most = Math.max(...counts);
  return (
    <>
      <p style={{ ...small, margin: "4px 0 0" }}>
        {platformName(f.platform)} formats by the views a typical post gets in its first day.
        {least < 10 && ` Only ${least === most ? least : `${least} to ${most}`} posts each, so it's an early sign.`}
      </p>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {f.formats.map((x) => {
          const best = postOf(x.best.post_id);
          const what = best?.story_label?.split(": ").slice(1).join(": ");
          return (
            <li key={x.format} style={{ marginTop: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, ...strong }}><span>{x.format}</span><span style={{ whiteSpace: "nowrap" }}>{views(x.typical)}</span></div>
              <div style={{ margin: "6px 0 5px" }}><Bar share={x.typical / top} width="100%" /></div>
              <div style={{ ...small, ...numbers }}>{plural(x.posts, "post")}, best {full(x.best.views)}{best?.account_name && what ? ` (${best.account_name}, ${what})` : ""}</div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

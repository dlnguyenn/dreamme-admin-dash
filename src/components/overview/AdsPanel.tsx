"use client";

/**
 * Overview > Ad performance: every iOS ad with its creative stats beside what
 * Singular says it produced, grouped by campaign, then "What tracks with
 * trials" (AdPatterns.tsx). The numbers' rules live in src/lib/overview-ads.ts.
 *
 * The five rates are compared with the ad's OWN campaign in a neutral bar:
 * until a stat tracks with trials, higher is not proven to be better, so it
 * gets no green or red. Only cost per trial does.
 */

import * as React from "react";
import { Icons } from "../Icons";
import { Card, Segmented, SectionHeader } from "../porcelain";
import { useIsMobile } from "@/lib/useIsMobile";
import { useElementWidth } from "@/lib/useElementWidth";
import {
  AD_WINDOWS,
  MIN_PAYERS,
  MIN_ROW_SPEND,
  MIN_TRIALS,
  type AdCampaign,
  type AdRow,
  type AdStats,
  type AdWindowData,
  type OverviewAdsPayload,
  type PayStats,
} from "@/lib/overview-ads";
import { DropoffDetail, Spark, fewPlays, secs } from "./AdDropoff";
import { AdPatterns, pct, plural, ui } from "./AdPatterns";
import { EmptyState, fmtMoney, relTime, shortDay } from "./shared";

type StatKey = "spend" | "hook" | "hold" | "watch" | "ctr" | "clickToInstall" | "installToTrial" | "costPerTrial";
type PayKey = "costPerPayer" | "revenuePerPayer";
type ColKey = StatKey | PayKey;

interface Col<K> { k: K; title: string; sub: string; phone?: string; width: number; tight: number; tip: string; fmt: (n: number | null) => string }
const STAT_COLS: Col<StatKey>[] = [
  { k: "spend", title: "Spend", sub: "", width: 70, tight: 70, tip: "Meta spend in this window", fmt: (n) => fmtMoney(n) },
  { k: "hook", title: "Hook", sub: "watched 3s", phone: "Hook", width: 88, tight: 64, tip: "Of everyone shown the video, the share who watched 3 seconds", fmt: (n) => pct(n) },
  { k: "hold", title: "Hold", sub: "stayed on", phone: "Hold", width: 88, tight: 64, tip: "Of those who watched 3 seconds, the share who watched 15 seconds or to the end", fmt: (n) => pct(n) },
  // No `phone` label: on a phone this is its own line, not a sixth stat.
  { k: "watch", title: "Watch", sub: "average", width: 64, tight: 60, tip: "Average time watched, out of everyone who started the video. Meta gives whole seconds a day, so read it to about half a second", fmt: secs },
  { k: "ctr", title: "CTR", sub: "clicked", phone: "CTR", width: 72, tight: 66, tip: "Clicks of any kind, out of everyone shown the ad", fmt: (n) => pct(n, 2) },
  { k: "clickToInstall", title: "Click to install", sub: "of clicks", phone: "To install", width: 108, tight: 82, tip: "Installs Singular counted, out of clicks", fmt: (n) => pct(n) },
  { k: "installToTrial", title: "Install to trial", sub: "of installs", phone: "To trial", width: 104, tight: 74, tip: "Trials Singular counted, out of installs", fmt: (n) => pct(n) },
  { k: "costPerTrial", title: "Cost per trial", sub: "spend ÷ trials", width: 118, tight: 118, tip: "Meta spend ÷ Singular trials. Cheapest first when sorted", fmt: (n) => fmtMoney(n, 2) },
];
/** Their second header line is the install days they cover, not `sub`. */
const PAY_COLS: Col<PayKey>[] = [
  { k: "costPerPayer", title: "Cost per payer", sub: "", width: 112, tight: 112, tip: "Meta spend ÷ people who paid within 14 days of installing (Singular). Cheapest first when sorted", fmt: (n) => fmtMoney(n, 2) },
  { k: "revenuePerPayer", title: "Revenue per payer", sub: "", width: 130, tight: 112, tip: "What each payer paid in the 14 days after installing (Singular), after refunds, before Apple's cut. Later renewals are not in it", fmt: (n) => fmtMoney(n, 2) },
];
const COLS: Col<ColKey>[] = [...STAT_COLS, ...PAY_COLS];
const RATES = STAT_COLS.filter((c) => c.phone);
/** Below this card width the table keeps its columns but shortens their headers. */
const TIGHT_BELOW = 1130;
const cheapestFirst = (k: ColKey) => k === "costPerTrial" || k === "costPerPayer";
const isPay = (k: ColKey): k is PayKey => k === "costPerPayer" || k === "revenuePerPayer";

const ellipsis: React.CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const sub: React.CSSProperties = { display: "block", font: ui("400 12px"), color: "var(--ink-3)", marginTop: 2, ...ellipsis };
const quiet: React.CSSProperties = {
  background: "none",
  border: "none",
  padding: "6px 0",
  font: ui("500 12.5px"),
  color: "var(--ink-3)",
  textDecoration: "underline",
  cursor: "pointer",
};

// ---------------------------------------------------------------------------
// Cells

/** Dollars at full strength, cents dimmed. */
function Cost({ a }: { a: AdStats }) {
  if (a.trials <= 0 || a.costPerTrial == null) return <>—</>;
  const [d, c] = fmtMoney(a.costPerTrial, 2).split(".");
  return (
    <>
      {d}
      <span style={{ color: "var(--ink-3)" }}>.{c}</span>
    </>
  );
}

/** Centre tick = the campaign's own figure; the fill runs to ±50% of it. */
function Bar({ v, base, left }: { v: number | null; base: number | null; left?: boolean }) {
  if (v == null || base == null || base <= 0) return null;
  const diff = v / base - 1;
  const rel = Math.max(-0.5, Math.min(0.5, diff));
  const w = Math.max(1, Math.abs(rel) * 44);
  const p = Math.round(Math.abs(diff) * 100);
  const say = p < 1 ? "Same as its campaign" : `${p}% ${diff > 0 ? "above" : "below"} its campaign`;
  return (
    <span
      role="img"
      aria-label={say}
      title={say}
      style={{ display: "block", position: "relative", width: 44, height: 4, borderRadius: 2, background: "var(--line-2)", margin: left ? "5px 0 0" : "5px 0 0 auto" }}
    >
      <span style={{ position: "absolute", top: 0, height: 4, borderRadius: 2, background: "var(--ink-2)", width: w, left: rel >= 0 ? 22 : 22 - w }} />
      <span style={{ position: "absolute", left: 21.5, top: -2, width: 1, height: 8, background: "var(--ink-3)" }} />
    </span>
  );
}

function CostChip({ v, base }: { v: number | null; base: number | null }) {
  if (v == null || base == null || base <= 0) return null;
  const p = (v / base - 1) * 100;
  if (Math.abs(p) < 5) return null;
  const n = Math.abs(p).toFixed(0);
  const say = `${n}% ${p < 0 ? "cheaper" : "pricier"} than its campaign`;
  return (
    <span role="img" aria-label={say} title={say} style={{ marginLeft: 6, font: ui("650 12px"), color: p < 0 ? "var(--success-text)" : "var(--danger-text)" }}>
      {p < 0 ? "▼" : "▲"}
      {n}%
    </span>
  );
}

/** Meta's picture links expire, so a dead one falls back to a plain tile. */
function AdThumb({ ad }: { ad: AdRow }) {
  const [dead, setDead] = React.useState(false);
  const Glyph = ad.video ? Icons.Film : Icons.Image;
  return (
    <span style={{ width: 36, height: 36, borderRadius: 8, flex: "none", background: "var(--bg-2)", color: "var(--ink-4)", display: "grid", placeItems: "center", overflow: "hidden" }}>
      {ad.thumb && !dead ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={ad.thumb}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setDead(true)}
          style={{ width: "100%", height: "100%", objectFit: "cover", opacity: ad.thin ? 0.7 : 1 }}
        />
      ) : (
        <Glyph size={15} stroke="currentColor" />
      )}
    </span>
  );
}

/**
 * Long ad names are cut in the middle, not at the end: names in one test share
 * their start ("UGC - ord2e41-007_1...") and differ at the end.
 */
function MiddleCut({ text }: { text: string }) {
  const TAIL = 10;
  if (text.length <= TAIL + 14) return <span style={{ ...ellipsis, minWidth: 0 }}>{text}</span>;
  return (
    <>
      <span style={{ ...ellipsis, minWidth: 0, flexShrink: 1 }}>{text.slice(0, -TAIL)}</span>
      <span style={{ flex: "none" }}>{text.slice(-TAIL)}</span>
    </>
  );
}

function AdName({ ad, extra }: { ad: AdRow; extra?: string }) {
  return (
    <div style={{ minWidth: 0, flex: 1 }}>
      <div title={ad.name} style={{ display: "flex", font: ui(ad.thin ? "500 13px" : "600 13px"), color: ad.thin ? "var(--ink-2)" : "var(--ink)", whiteSpace: "nowrap" }}>
        <MiddleCut text={ad.name} />
      </div>
      <span style={sub}>
        {ad.live ? (
          <span style={{ color: "var(--success-text)", fontWeight: 600 }}>
            <span aria-hidden style={{ display: "inline-block", width: 6, height: 6, borderRadius: 99, background: "var(--success)", marginRight: 5, verticalAlign: 1 }} />
            Live
          </span>
        ) : (
          "Off"
        )}
        {` · ${ad.video ? "Video" : "Image"}${extra ?? ""}`}
      </span>
    </div>
  );
}

/** Cost or revenue per payer, with what it is made of underneath. */
function PayCell({ k, pay, strong }: { k: PayKey; pay: PayStats | null; strong?: boolean }) {
  if (!pay) return <span style={{ color: "var(--ink-3)" }} title="It had not spent anything on those install days yet">{k === "costPerPayer" ? "too new" : "—"}</span>;
  const v = pay[k];
  return (
    <>
      <span style={pay.thin ? { fontWeight: 400, color: "var(--ink-3)" } : { fontWeight: strong || k === "costPerPayer" ? 650 : 400, color: "var(--ink)" }}>{v == null ? "—" : fmtMoney(v, 2)}</span>
      <span style={sub}>{k === "costPerPayer" ? (pay.payers > 0 ? plural(pay.payers, "payer") : "no payers yet") : `${fmtMoney(pay.revenue)} total`}</span>
    </>
  );
}

const trialsLine = (a: AdStats) => (a.trials > 0 ? plural(a.trials, "trial") : "no trials yet");

// ---------------------------------------------------------------------------
// Which rows show

function sortAds(list: AdRow[], key: ColKey): AdRow[] {
  const dir = cheapestFirst(key) ? 1 : -1;
  // Too few payers to judge sorts last, with the ads that have none.
  const val = (a: AdRow) => (isPay(key) ? (a.pay && !a.pay.thin ? a.pay[key] : null) : a[key]);
  return [...list].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (x == null || y == null) return Number(x == null) - Number(y == null) || b.spend - a.spend;
    return dir * (x - y) || b.spend - a.spend;
  });
}

/** Ads with enough trials first; the rest sink below a label, by spend. */
function rowsFor(c: AdCampaign, cap: number, key: ColKey, all: boolean) {
  const fair = sortAds(c.ads.filter((a) => !a.thin), key);
  const thin = sortAds(c.ads.filter((a) => a.thin && (all || a.spend >= MIN_ROW_SPEND)), "spend");
  if (all) return { fair, thin, hidden: 0 };
  const f = fair.slice(0, cap);
  const t = thin.slice(0, Math.max(0, cap - f.length));
  return { fair: f, thin: t, hidden: c.ads.length - f.length - t.length };
}

interface View {
  sort: ColKey;
  setSort: (k: ColKey) => void;
  open: Record<string, boolean>;
  toggle: (id: string) => void;
  /** The one ad whose drop-off is open. */
  watching: string | null;
  setWatching: (id: string | null) => void;
  /** The card's width. */
  width: number;
  /** The install days behind the payer columns, "Nov 25 to Dec 8". */
  payDays: string;
}

const watchBtn = (id: string) => `ad-watch-${id}`;
/** Escape closes the drop-off and puts focus back on the control that opened it. */
const closeOnEscape = (view: View, id: string) => (e: React.KeyboardEvent) => {
  if (e.key !== "Escape" || view.watching !== id) return;
  e.stopPropagation();
  view.setWatching(null);
  document.getElementById(watchBtn(id))?.focus();
};

function MoreButton({ c, hidden, view, phone }: { c: AdCampaign; hidden: number; view: View; phone?: boolean }) {
  const all = !!view.open[c.id];
  if (hidden <= 0 && !all) return null;
  const small = c.ads.filter((a) => a.spend < MIN_ROW_SPEND).length;
  return (
    <>
      <button type="button" className="dm-tile" aria-expanded={all} onClick={() => view.toggle(c.id)} style={{ ...quiet, minHeight: phone ? 44 : 0 }}>
        {all ? "Show fewer" : `Show all ${c.ads.length} ads`}
      </button>
      {!all && small > 0 && (
        <span style={{ marginLeft: 8, font: ui("400 12px"), color: "var(--ink-3)" }}>
          {small} spent under ${MIN_ROW_SPEND}
        </span>
      )}
    </>
  );
}

/** Why the campaign row can read higher than the Paid card. */
function UntiedNote({ c }: { c: AdCampaign }) {
  if (c.untiedTrials <= 0) return null;
  return (
    <span style={{ font: ui("400 12px"), color: "var(--ink-3)", fontVariantNumeric: "tabular-nums" }}>
      {plural(c.untiedTrials, "more trial")} not tied to one ad. {fmtMoney(c.costWithUntied, 2)} with {c.untiedTrials === 1 ? "it" : "them"}.
    </span>
  );
}

const ThinLabel = () => (
  <>
    Too few trials to judge <span style={{ fontWeight: 400 }}>· under {MIN_TRIALS} trials each</span>
  </>
);

// ---------------------------------------------------------------------------
// Table

const td: React.CSSProperties = {
  padding: "8px 10px",
  borderBottom: "1px solid var(--line)",
  font: ui("400 13px"),
  fontVariantNumeric: "tabular-nums",
  color: "var(--ink-2)",
  textAlign: "right",
  whiteSpace: "nowrap",
  verticalAlign: "middle",
};
const tdName: React.CSSProperties = { ...td, textAlign: "left", padding: "8px 10px 8px 14px" };
const noVideo: React.CSSProperties = { ...td, textAlign: "center", font: ui("400 12px"), color: "var(--ink-3)" };

function AdTr({ ad, c, view }: { ad: AdRow; c: AdCampaign; view: View }) {
  const on = !ad.thin;
  const d = ad.dropoff;
  const read = d?.read ?? null;
  const open = read != null && view.watching === ad.id;
  const flip = () => view.setWatching(open ? null : ad.id);
  const line = open ? { borderBottom: "none" } : null;
  const cell: React.CSSProperties = { ...td, ...(on ? null : { color: "var(--ink-3)" }), ...line };
  const row = (
    // The row click is a mouse shortcut; the Watch button is the real control.
    <tr className={read ? "dm-tile-cell" : undefined} onClick={read ? flip : undefined} onKeyDown={closeOnEscape(view, ad.id)} style={read ? { cursor: "pointer" } : undefined}>
      <td style={{ ...tdName, ...line }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <AdThumb ad={ad} />
          <AdName ad={ad} />
        </div>
      </td>
      {COLS.map((col) => {
        if (!ad.video && (col.k === "hold" || col.k === "watch")) return null;
        if (isPay(col.k)) return <td key={col.k} style={cell}><PayCell k={col.k} pay={ad.pay} /></td>;
        if (!ad.video && col.k === "hook") return <td key={col.k} colSpan={3} style={noVideo}>image, no video stats</td>;
        if (col.k === "costPerTrial") {
          return (
            <td key={col.k} style={cell}>
              <span style={on ? { fontWeight: 650, color: "var(--ink)" } : undefined}>
                <Cost a={ad} />
              </span>
              {on && !c.installGoal && <CostChip v={ad.costPerTrial} base={c.total.costPerTrial} />}
              <span style={sub}>{trialsLine(ad)}</span>
            </td>
          );
        }
        if (col.k === "watch") {
          if (!d || !read || !d.curve) return <td key={col.k} style={cell} title={d ? undefined : "Meta has no watch data for this video yet"}>{secs(ad.watch)}</td>;
          return (
            <td key={col.k} style={cell}>
              <button
                id={watchBtn(ad.id)}
                type="button"
                className="dm-tile"
                aria-expanded={open}
                aria-controls={open ? `${watchBtn(ad.id)}-detail` : undefined}
                aria-label={`${ad.name}: ${secs(d.avg)} average watch. Show where people leave.`}
                onClick={(e) => {
                  e.stopPropagation();
                  flip();
                }}
                style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 3, background: "none", border: "none", padding: 0, minHeight: 0, borderRadius: 6, cursor: "pointer", font: "inherit", fontVariantNumeric: "inherit", color: fewPlays(d) ? "var(--ink-3)" : "inherit" }}
              >
                {secs(d.avg)}
                <Spark curve={d.curve} end={read.end} color={fewPlays(d) ? "var(--ink-4)" : open ? "var(--ink)" : undefined} />
              </button>
            </td>
          );
        }
        return (
          <td key={col.k} style={cell}>
            {col.fmt(ad[col.k])}
            {on && col.phone && <Bar v={ad[col.k]} base={c.total[col.k]} />}
          </td>
        );
      })}
    </tr>
  );
  if (!open || !d) return row;
  return (
    <>
      {row}
      <tr id={`${watchBtn(ad.id)}-detail`} onKeyDown={closeOnEscape(view, ad.id)}>
        <td colSpan={COLS.length + 1} style={{ ...td, padding: "2px 14px 16px 60px" }}>
          {/* Card padding 12, cell padding 74. */}
          <DropoffDetail d={d} width={view.width - 86} phone={false} />
        </td>
      </tr>
    </>
  );
}

function CampaignRows({ c, cap, view }: { c: AdCampaign; cap: number; view: View }) {
  const { fair, thin, hidden } = rowsFor(c, cap, view.sort, !!view.open[c.id]);
  const head: React.CSSProperties = { ...td, background: "var(--surface-2)", color: "var(--ink)", font: ui("650 13px"), padding: "10px", borderBottom: "none" };
  const images = c.total.hook == null;
  return (
    <tbody>
      <tr>
        <th scope="rowgroup" style={{ ...head, textAlign: "left", padding: "10px 10px 10px 14px", borderRadius: "10px 0 0 10px" }}>
          <div title={c.name} style={{ font: ui("650 13.5px"), ...ellipsis }}>{c.name}</div>
          <span style={sub}>
            {plural(c.ads.length, "ad")}
            {c.installGoal ? " · aims for installs" : ""}
          </span>
        </th>
        {COLS.map((col) => {
          if (images && (col.k === "hold" || col.k === "watch")) return null;
          if (isPay(col.k)) {
            return (
              <td key={col.k} style={{ ...head, ...(col.k === "revenuePerPayer" ? { borderRadius: "0 10px 10px 0" } : null) }}>
                <PayCell k={col.k} pay={c.pay} strong />
              </td>
            );
          }
          if (images && col.k === "hook") return <td key={col.k} colSpan={3} style={{ ...noVideo, background: "var(--surface-2)", borderBottom: "none" }}>images only</td>;
          if (col.k === "costPerTrial") {
            return (
              <td key={col.k} style={head}>
                <Cost a={c.total} />
                <span style={sub}>{trialsLine(c.total)}</span>
              </td>
            );
          }
          return <td key={col.k} style={head}>{col.fmt(c.total[col.k])}</td>;
        })}
      </tr>
      {fair.map((a) => <AdTr key={a.id} ad={a} c={c} view={view} />)}
      {thin.length > 0 && (
        <tr>
          <td colSpan={COLS.length + 1} style={{ ...td, font: ui("600 12px"), color: "var(--ink-3)", padding: "12px 14px 6px", textAlign: "left" }}>
            <ThinLabel />
          </td>
        </tr>
      )}
      {thin.map((a) => <AdTr key={a.id} ad={a} c={c} view={view} />)}
      <tr>
        <td colSpan={COLS.length + 1} style={{ ...td, textAlign: "left", borderBottom: "none", padding: "4px 10px 12px 14px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
            <span><MoreButton c={c} hidden={hidden} view={view} /></span>
            <UntiedNote c={c} />
          </div>
        </td>
      </tr>
    </tbody>
  );
}

function AdsTable({ campaigns, view, header, cap }: { campaigns: AdCampaign[]; view: View; header: boolean; cap: (i: number) => number }) {
  const th: React.CSSProperties = { padding: 10, font: ui("600 12.5px"), color: "var(--ink-3)", borderBottom: "1px solid var(--line)", whiteSpace: "nowrap", textAlign: "right", verticalAlign: "bottom" };
  const small: React.CSSProperties = { font: ui("400 12px"), color: "var(--ink-3)" };
  const tight = view.width > 0 && view.width < TIGHT_BELOW;
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", marginTop: header ? 0 : 10 }}>
      <colgroup>
        <col />
        {COLS.map((c) => <col key={c.k} style={{ width: tight ? c.tight : c.width }} />)}
      </colgroup>
      {header && (
        <thead>
          <tr>
            <th scope="col" style={{ ...th, textAlign: "left", padding: "10px 10px 10px 14px" }}>
              Ad <span style={{ ...small, marginLeft: 6 }}>grouped by campaign</span>
            </th>
            {COLS.map((c) => {
              const on = view.sort === c.k;
              const under = isPay(c.k) ? view.payDays : tight && c.phone ? "" : c.sub;
              const title = !tight ? c.title : c.k === "revenuePerPayer" ? "Rev. per payer" : (c.phone ?? c.title);
              return (
                <th key={c.k} scope="col" title={c.tip} aria-sort={on ? (cheapestFirst(c.k) ? "ascending" : "descending") : undefined} style={th}>
                  <button
                    type="button"
                    className="dm-tile"
                    onClick={() => view.setSort(c.k)}
                    style={{ background: "none", border: "none", padding: 0, minHeight: 0, cursor: "pointer", textAlign: "right", font: "inherit", color: on ? "var(--ink)" : "inherit", borderRadius: 6 }}
                  >
                    {title}
                    {on && <span aria-hidden> ▾</span>}
                    {under && <span style={{ ...small, display: "block", marginTop: 2 }}>{under}</span>}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
      )}
      {campaigns.map((c, i) => <CampaignRows key={c.id} c={c} cap={cap(i)} view={view} />)}
    </table>
  );
}

// ---------------------------------------------------------------------------
// Phone list

/** `base` is the campaign to compare with; null on the campaign's own row. */
function PhoneStats({ a, video, base }: { a: AdStats; video: boolean; base: AdStats | null }) {
  const dim = base != null && a.thin;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 4, marginTop: 10 }}>
      {RATES.map((c) => {
        if (!video && c.k === "hold") return null;
        if (!video && c.k === "hook") {
          return (
            <div key={c.k} style={{ gridColumn: "span 2", alignSelf: "end", font: ui("400 12px"), color: "var(--ink-3)" }}>
              {base ? "image, no video stats" : "images only"}
            </div>
          );
        }
        return (
          <div key={c.k} style={{ minWidth: 0 }}>
            <span style={{ display: "block", font: ui("400 11.5px"), color: "var(--ink-3)", whiteSpace: "nowrap" }}>{c.phone}</span>
            <span style={{ display: "block", marginTop: 2, font: ui(dim ? "400 13.5px" : "600 13.5px"), fontVariantNumeric: "tabular-nums", color: dim ? "var(--ink-3)" : "var(--ink-2)" }}>
              {c.fmt(a[c.k])}
            </span>
            {base && !a.thin && <Bar v={a[c.k]} base={base[c.k]} left />}
          </div>
        );
      })}
    </div>
  );
}

/** The phone's whole Watch line is the button. */
function PhoneWatch({ ad, view }: { ad: AdRow; view: View }) {
  const d = ad.dropoff;
  const read = d?.read;
  const top: React.CSSProperties = { marginTop: 10, borderTop: "1px solid var(--line)" };
  if (!d || !read || !d.curve) {
    return <div style={{ ...top, paddingTop: 10, font: ui("400 12px"), color: "var(--ink-3)" }}>No watch data from Meta yet</div>;
  }
  const open = view.watching === ad.id;
  const few = fewPlays(d);
  return (
    <div style={top} onKeyDown={closeOnEscape(view, ad.id)}>
      <button
        id={watchBtn(ad.id)}
        type="button"
        className="dm-tile"
        aria-expanded={open}
        onClick={() => view.setWatching(open ? null : ad.id)}
        style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 44, padding: 0, background: "none", border: "none", borderRadius: 8, textAlign: "left", cursor: "pointer", color: "var(--ink-3)" }}
      >
        <span style={{ flex: "none", font: ui("400 11.5px") }}>
          Watch <span style={{ marginLeft: 4, font: ui(few ? "400 13.5px" : "600 13.5px"), fontVariantNumeric: "tabular-nums", color: few ? "var(--ink-3)" : "var(--ink-2)" }}>{secs(d.avg)}</span>
        </span>
        <Spark curve={d.curve} end={read.end} color={few ? "var(--ink-4)" : undefined} />
        <span style={{ flex: 1, minWidth: 0, font: ui("400 12.5px"), color: few ? "var(--ink-3)" : "var(--ink-2)", ...ellipsis }}>{read.lead.replace(/\.$/, "")}</span>
        <span aria-hidden style={{ display: "inline-flex", flex: "none", transform: open ? "rotate(180deg)" : undefined, transition: "transform 150ms ease" }}>
          <Icons.ChevronDown size={14} stroke="currentColor" />
        </span>
      </button>
      {open && (
        <div style={{ padding: "4px 0 6px" }}>
          {/* Card padding 12, row margin 8, row padding 24. */}
          <DropoffDetail d={d} width={view.width - 44} phone />
        </div>
      )}
    </div>
  );
}

function PhoneCost({ a, chip, dim }: { a: AdStats; chip?: React.ReactNode; dim?: boolean }) {
  return (
    <div style={{ flex: "none", textAlign: "right", font: ui(dim ? "400 15px" : "650 15px"), fontVariantNumeric: "tabular-nums", color: dim ? "var(--ink-3)" : "var(--ink)" }}>
      <Cost a={a} />
      {chip}
      <span style={sub}>{trialsLine(a)}</span>
    </div>
  );
}

function PhonePay({ pay }: { pay: PayStats | null }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8, marginTop: 10, borderTop: "1px solid var(--line)", paddingTop: 10, font: ui("400 13.5px"), fontVariantNumeric: "tabular-nums" }}>
      {PAY_COLS.map((c) => (
        <div key={c.k} style={{ minWidth: 0 }}>
          <span style={{ display: "block", font: ui("400 11.5px"), color: "var(--ink-3)", marginBottom: 2 }}>{c.title}</span>
          <PayCell k={c.k} pay={pay} strong />
        </div>
      ))}
    </div>
  );
}

function PhoneCampaign({ c, cap, view }: { c: AdCampaign; cap: number; view: View }) {
  const { fair, thin, hidden } = rowsFor(c, cap, view.sort, !!view.open[c.id]);
  const item = (a: AdRow, first: boolean) => (
    <div key={a.id} style={{ padding: 12, margin: "0 4px", borderTop: first ? "none" : "1px solid var(--line)" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <AdThumb ad={a} />
        <AdName ad={a} extra={` · ${fmtMoney(a.spend)}`} />
        <PhoneCost a={a} dim={a.thin} chip={!a.thin && !c.installGoal ? <CostChip v={a.costPerTrial} base={c.total.costPerTrial} /> : null} />
      </div>
      <PhoneStats a={a} video={a.video} base={c.total} />
      <PhonePay pay={a.pay} />
      {a.video && <PhoneWatch ad={a} view={view} />}
    </div>
  );
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ background: "var(--surface-2)", borderRadius: 12, padding: "12px 12px 10px", margin: "0 4px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div title={c.name} style={{ font: ui("650 13.5px"), color: "var(--ink)", ...ellipsis }}>{c.name}</div>
            <span style={sub}>
              {plural(c.ads.length, "ad")} · {fmtMoney(c.total.spend)}
              {c.total.watch != null ? ` · ${secs(c.total.watch)} average watch` : ""}
              {c.installGoal ? " · aims for installs" : ""}
            </span>
          </div>
          <PhoneCost a={c.total} />
        </div>
        <PhoneStats a={c.total} video={c.total.hook != null} base={null} />
        <PhonePay pay={c.pay} />
      </div>
      {fair.map((a, i) => item(a, i === 0))}
      {thin.length > 0 && (
        <div style={{ font: ui("600 12px"), color: "var(--ink-3)", padding: "14px 12px 8px", margin: "0 4px", borderTop: fair.length ? "1px solid var(--line)" : "none" }}>
          <ThinLabel />
        </div>
      )}
      {thin.map((a) => item(a, false))}
      <div style={{ padding: "2px 12px 0", margin: "0 4px", borderTop: "1px solid var(--line)" }}>
        <MoreButton c={c} hidden={hidden} view={view} phone />
        <div><UntiedNote c={c} /></div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The ads side of the card

function AdsList({ w, phone, width, syncedAt }: { w: AdWindowData; phone: boolean; width: number; syncedAt: string | null }) {
  const [sort, setSort] = React.useState<ColKey>("spend");
  const [open, setOpen] = React.useState<Record<string, boolean>>({});
  const [watching, setWatching] = React.useState<string | null>(null);
  const [installsOpen, setInstallsOpen] = React.useState(false);
  const payDays = w.payerDays ? `${shortDay(w.payerDays.since)} to ${shortDay(w.payerDays.until)}` : "";
  const view: View = { payDays, sort, setSort, open, toggle: (id) => setOpen((o) => ({ ...o, [id]: !o[id] })), watching, setWatching, width };

  const main = w.campaigns.filter((c) => !c.installGoal);
  const installs = w.campaigns.filter((c) => c.installGoal);
  const installAds = installs.reduce((s, c) => s + c.ads.length, 0);
  const installSpend = installs.reduce((s, c) => s + c.total.spend, 0);

  const sample = w.campaigns.flatMap((c) => c.ads).find((a) => a.dropoff?.read && !fewPlays(a.dropoff));

  const list = (campaigns: AdCampaign[], header: boolean) =>
    phone ? (
      <div style={{ marginTop: header ? 0 : 14 }}>
        {campaigns.map((c, i) => <PhoneCampaign key={c.id} c={c} cap={header && i === 0 ? 4 : 2} view={view} />)}
      </div>
    ) : (
      <AdsTable campaigns={campaigns} view={view} header={header} cap={(i) => (header && i === 0 ? 6 : 3)} />
    );

  return (
    <div style={{ minWidth: 0 }}>
      {phone && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px 8px", font: ui("500 12.5px"), color: "var(--ink-3)" }}>
          Sort
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as ColKey)}
            style={{ flex: 1, minWidth: 0, minHeight: 44, padding: "8px 10px", font: ui("600 16px"), color: "var(--ink)", background: "var(--surface)", border: "1px solid var(--line-2)", borderRadius: 10 }}
          >
            {COLS.map((c) => (
              <option key={c.k} value={c.k}>{`${c.title}, ${cheapestFirst(c.k) ? "cheapest" : "highest"} first`}</option>
            ))}
          </select>
        </label>
      )}
      {main.length > 0 && list(main, true)}

      {installs.length > 0 && (
        <div style={{ padding: "0 8px" }}>
          <button
            type="button"
            className="dm-tile dm-tile-cell"
            aria-expanded={installsOpen}
            onClick={() => setInstallsOpen((o) => !o)}
            style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "11px 14px", border: "1px dashed var(--line-2)", borderRadius: 10, textAlign: "left", cursor: "pointer", color: "var(--ink-3)", font: ui("400 12.5px/1.45") }}
          >
            <span style={{ minWidth: 0, flex: 1 }}>
              <span style={{ font: ui("650 13.5px"), color: "var(--ink)", marginRight: 10 }}>{plural(installs.length, "install campaign")}</span>
              {plural(installAds, "ad")} · {fmtMoney(installSpend)} · they aim for installs, so their trials are not a fair comparison
            </span>
            <span aria-hidden style={{ display: "inline-flex", transform: installsOpen ? "rotate(180deg)" : undefined, transition: "transform 150ms ease" }}>
              <Icons.ChevronDown size={14} stroke="currentColor" />
            </span>
          </button>
        </div>
      )}
      {installsOpen && list(installs, false)}

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 18px", padding: "12px 14px 0", font: ui("400 12px"), color: "var(--ink-3)" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <span aria-hidden style={{ flex: "none", marginTop: -5 }}>
            <Bar v={1.3} base={1} left />
          </span>
          above or below the ad&apos;s own campaign, the tinted row
        </span>
        {sample?.dropoff?.curve && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Spark curve={sample.dropoff.curve} end={sample.dropoff.read?.end ?? 14} />
            still watching over the first 14 seconds. {phone ? "Tap a video's Watch line" : "Click a video"} to see where people leave
          </span>
        )}
        <span>
          <span aria-hidden style={{ color: "var(--success-text)" }}>▼</span> cheaper than its campaign
          <span aria-hidden style={{ color: "var(--danger-text)", marginLeft: 14 }}>▲</span> pricier
        </span>
      </div>
      <p style={{ margin: 0, padding: "10px 14px 0", font: ui("400 12px/1.5"), color: "var(--ink-3)" }}>
        Spend and video stats from Meta, installs and trials from Singular{syncedAt ? ` (synced ${relTime(syncedAt)})` : ""}. The newest 3 days are left out while trials are still arriving.
      </p>
      {w.payerDays && (
        <p style={{ margin: 0, padding: "4px 14px 0", font: ui("400 12px/1.5"), color: "var(--ink-3)" }}>
          The two payer columns use older installs, {payDays}, because people pay about a week after installing. Revenue is each payer&apos;s first 14 days, after refunds and before Apple&apos;s cut. Grey means under {MIN_PAYERS} payers. Campaign rows include ads since switched off.
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Card

function Skeleton() {
  const bar = (width: number | string, height = 12): React.CSSProperties => ({ display: "block", width, height, borderRadius: 6, background: "var(--bg-2)" });
  return (
    <div role="status" aria-label="Loading ad performance">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, height: i ? 53 : 44, padding: "8px 14px", borderBottom: "1px solid var(--line)" }}>
          {i > 0 && <span style={{ ...bar(36, 36), borderRadius: 8, flex: "none" }} />}
          <span style={bar("min(34%, 220px)")} />
          <span style={{ ...bar("40%"), marginLeft: "auto" }} />
        </div>
      ))}
    </div>
  );
}

export function AdsPanel({ data, error, onRetry }: { data: OverviewAdsPayload | null; error: string | null; onRetry: () => void }) {
  const isMobile = useIsMobile();
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [days, setDays] = React.useState<number>(AD_WINDOWS[0]);
  const w = data?.windows.find((x) => x.days === days) ?? null;

  // The card's own width, not the window's: the side menu takes about 240px.
  const phone = width > 0 ? width < 990 : isMobile;

  const link: React.CSSProperties = { ...quiet, marginTop: 6, color: "var(--accent-text)", fontWeight: 600 };
  let body: React.ReactNode;
  if (!data && error) {
    body = (
      <div role="alert" style={{ padding: "8px 8px 0" }}>
        <EmptyState title="Couldn't load ad performance">
          The Meta or Singular read failed. The rest of the page is not affected.
          <br />
          <button type="button" className="dm-tile" onClick={onRetry} style={link}>Try again</button>
        </EmptyState>
      </div>
    );
  } else if (!data || !w) {
    body = <Skeleton />;
  } else {
    body = (
      <>
        {w.campaigns.length > 0 ? (
          <AdsList w={w} phone={phone} width={width} syncedAt={data.singularSyncedAt} />
        ) : (
          <div style={{ padding: "8px 8px 0" }}>
            <EmptyState title={`No iOS ads spent money in these ${w.days} days`}>
              Ads show up here 3 days after they first spend.
              {w.days !== 56 && (
                <>
                  <br />
                  <button type="button" className="dm-tile" onClick={() => setDays(56)} style={link}>Show 56 days</button>
                </>
              )}
            </EmptyState>
          </div>
        )}
        <AdPatterns list={data.patterns} width={width} />
      </>
    );
  }

  const picker = (
    <Segmented
      size="sm"
      value={String(days)}
      onChange={(v) => setDays(Number(v))}
      options={AD_WINDOWS.map((d) => ({ value: String(d), label: `${d} days` }))}
    />
  );

  return (
    <div ref={ref} style={{ minWidth: 0 }}>
      <SectionHeader
        family="warning"
        icon="Chart"
        title="Ad performance"
        meta={w ? `iOS · ${shortDay(w.since)} to ${shortDay(w.until)}` : "iOS"}
        right={isMobile ? undefined : picker}
      />
      {isMobile && <div style={{ marginBottom: 12 }}>{picker}</div>}
      <Card pad="8px 6px 14px" style={{ minWidth: 0 }}>{body}</Card>
    </div>
  );
}

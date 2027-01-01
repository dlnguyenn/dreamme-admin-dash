"use client";

/**
 * Web quiz tab: one row per visit to dreamme.life/start, newest first, beside
 * every quiz screen with how many people left there. Opening a visitor swaps
 * the screens for that person's path. Data rules: src/lib/web-quiz/visits.ts.
 */
import * as React from "react";
import { PageHeader } from "../Shell";
import { Button } from "../ui";
import { Icons } from "../Icons";
import { ErrorBanner, InfoWell, Segmented } from "../porcelain";
import { ClearableFilter, Select } from "../competitor-ads/parts";
import {
  STEPS, duration, finding, furthest, isSlow, lastStep, outcome, reached, stepLabel, stepStats, timeline, totalMs, unknownTime, worstStep,
  type StepStat, type Visit,
} from "@/lib/web-quiz/visits";
import s from "./web-quiz.module.css";

interface Payload {
  now: string;
  visits: Visit[];
  /** The visits table is not in the app database yet. */
  notStarted?: boolean;
  /** More visits than the page can hold; these are the newest. */
  more?: boolean;
}
type Range = "today" | "7" | "30";
type Who = "all" | "paid" | "price" | "early";

const PAGE = 100;
const DAY = 86_400_000;
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
const adLabel = (v: Visit) => v.ad_name ?? (v.ad_id ? `Ad ending ${v.ad_id.slice(-5)}` : "No ad");

function when(iso: string, now: number): string {
  const t = Date.parse(iso);
  const day = sameDay(t, now) ? "Today" : sameDay(t, now - DAY) ? "Yesterday" : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${day}, ${new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase()}`;
}

function ending(v: Visit, now: number): { text: string; kind: "paid" | "here" | "left" } {
  const kind = outcome(v, now);
  const at = stepLabel(lastStep(v));
  return { kind, text: kind === "paid" ? `Paid${v.plan ? ` ${v.plan}` : ""}` : kind === "here" ? `Still on ${at}` : `Left at ${at}` };
}

const BG = { paid: s.bgPaid, here: s.bgHere, left: s.bgLeft };

/** One thin bar per quiz screen; taller means they stayed longer. */
function PathPicture({ v, typical, kind }: { v: Visit; typical: Map<string, number | null>; kind: keyof typeof BG }) {
  const ms = new Map<string, number>();
  for (const [id, t] of v.path) ms.set(id, (ms.get(id) ?? 0) + t);
  const last = lastStep(v);
  return (
    <span className={s.picture} role="img" aria-label={`Got to screen ${furthest(v) + 1} of ${STEPS.length}`}>
      {STEPS.map(({ id }) => {
        const t = ms.get(id);
        if (t === undefined) return <i key={id} className={s.none} style={{ height: 2 }} />;
        const h = Math.max(3, Math.min(19, Math.round(3 + 16 * Math.sqrt(t / 60_000))));
        return <i key={id} className={id === last ? BG[kind] : isSlow(t, typical.get(id)) ? s.bgSlow : undefined} style={{ height: h }} />;
      })}
    </span>
  );
}

const VisitorRow = React.memo(function VisitorRow({ v, now, typical, open, onOpen }: { v: Visit; now: number; typical: Map<string, number | null>; open: boolean; onOpen: (no: number) => void }) {
  const e = ending(v, now);
  return (
    <button className={cx(s.visitor, "cad-focus")} data-visitor={v.no} aria-pressed={open} onClick={() => onOpen(v.no)}>
      <span className={cx(s.name, s.c1)}>Visitor {v.no}</span>
      <span className={cx(s.ad, s.c2)} title={adLabel(v)}>{adLabel(v)}</span>
      <span className={s.c3}><PathPicture v={v} typical={typical} kind={e.kind} /></span>
      <span className={s.end}>
        <span className={cx(s.outcome, s[e.kind])}>{e.text}</span>
        <span className={s.sub}>{duration(totalMs(v))}</span>
      </span>
      <span className={cx(s.sub, s.c1)}>{when(v.started_at, now)}</span>
      <span className={cx(s.sub, s.c2)}>{v.device}, {v.app === "Browser" ? "web browser" : v.app}</span>
      <span className={cx(s.sub, s.c3)}>{furthest(v) + 1} of {STEPS.length} screens</span>
    </button>
  );
});

function Screens({ stats, picked, onPick }: { stats: StepStat[]; picked: string | null; onPick: (id: string | null) => void }) {
  const [all, setAll] = React.useState(false);
  const worst = worstStep(stats);
  // Narrow screens show the five biggest drops until asked for the rest.
  const big = new Set(stats.filter((x) => x.left > 0).sort((a, b) => b.left - a.left).slice(0, 5).map((x) => x.id));
  return (
    <section className={cx(s.card, s.side, all && s.allSteps)} aria-label="Screens">
      <div className={s.stepHead}>
        <span>Screen</span>
        <span className={s.num}>Reached</span>
        <span className={s.span2} title="The bar is the share of people on that screen who left">Left here</span>
        <span className={s.num} title="The middle value: half of people took less, half took more">Typical time</span>
      </div>
      {stats.map((x) => {
        const cls = cx(s.step, x.id === worst?.id && s.worst, !big.has(x.id) && s.minor);
        const cells = (
          <>
            <span className={s.stepName} title={x.label}>{x.label}</span>
            <span className={s.num}>{x.reached}</span>
            <span className={s.stepLeft}>{x.left || ""}</span>
            <span className={s.track}>{x.left > 0 && <b style={{ width: `${Math.max(3, Math.round((x.left / x.reached) * 100))}%` }} />}</span>
            <span className={s.num}>{x.medianMs != null && x.id !== "paid" ? duration(x.medianMs) : ""}</span>
          </>
        );
        return x.left > 0 ? (
          <button key={x.id} className={cx(cls, "cad-focus")} aria-pressed={picked === x.id} title={`Show the ${x.left} who left at ${x.label}`} onClick={() => onPick(picked === x.id ? null : x.id)}>{cells}</button>
        ) : (
          <div key={x.id} className={cls}>{cells}</div>
        );
      })}
      <div className={s.stepFoot} />
      <div className={s.moreSteps}>
        <Button size="sm" onClick={() => setAll(!all)}>{all ? "Show the biggest drops only" : `Show all ${STEPS.length} screens`}</Button>
      </div>
    </section>
  );
}

function VisitorPath({ v, now, typical, onBack }: { v: Visit; now: number; typical: Map<string, number | null>; onBack: () => void }) {
  const max = Math.max(1, ...v.path.map(([, ms]) => ms));
  const e = ending(v, now);
  return (
    <section className={cx(s.card, s.side)} data-path aria-label={`Visitor ${v.no}`}>
      <div className={s.detail}>
        <Button size="sm" onClick={onBack}><Icons.ChevronLeft size={16} /> Back</Button>
        <h2>Visitor {v.no}</h2>
        <dl className={s.facts}>
          <div><dt>Started</dt><dd>{when(v.started_at, now)}</dd></div>
          <div><dt>Total time</dt><dd>{duration(totalMs(v))}</dd></div>
          <div><dt>Ad</dt><dd>{adLabel(v)}</dd></div>
          <div><dt>Phone and app</dt><dd>{v.device}, {v.app === "Browser" ? "web browser" : v.app}</dd></div>
        </dl>
        <h3>Their path, first screen at the top</h3>
        {timeline(v).map((x, i) => {
          const t = typical.get(x.id);
          const unknown = unknownTime(v, i) && e.kind !== "paid";
          const slow = isSlow(x.ms, t);
          return (
            <div key={i} className={cx(s.stay, x.back && s.stayBack, slow && s.staySlow)}>
              <span>
                <span className={s.stayName}>{x.back ? `Went back to ${x.label}` : x.label}</span>
                {slow && <span className={cx(s.slowNote, s.slow)}>Slow. Most people take {duration(t!)}</span>}
              </span>
              <span className={s.track}>{!unknown && <b style={{ width: `${Math.max(3, Math.round((x.ms / max) * 100))}%` }} />}</span>
              <span className={s.num}>{unknown ? "not known" : duration(x.ms)}</span>
            </div>
          );
        })}
        <p className={cx(s.exit, s[e.kind])}>{e.kind === "left" ? "Left here" : e.kind === "here" ? "Still on this screen" : v.plan ? `Paid for the ${v.plan} plan` : "Paid"}</p>
      </div>
    </section>
  );
}

export function WebQuiz() {
  const [data, setData] = React.useState<Payload | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [range, setRange] = React.useState<Range>("7");
  const [ad, setAd] = React.useState("all");
  const [who, setWho] = React.useState<Who>("all");
  const [leftAt, setLeftAt] = React.useState<string | null>(null);
  const [openNo, setOpenNo] = React.useState<number | null>(null);
  const [limit, setLimit] = React.useState(PAGE);
  const scroll = React.useRef(0);

  const asked = React.useRef(0);
  const load = React.useCallback(async () => {
    const mine = ++asked.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/web-quiz?days=${range === "today" ? 1 : range}`, { cache: "no-store" });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      if (mine === asked.current) setData(body);
    } catch (e) {
      if (mine === asked.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mine === asked.current) setLoading(false);
    }
  }, [range]);
  React.useEffect(() => void load(), [load]);

  const now = data ? Date.parse(data.now) : 0;
  const visits = React.useMemo(() => data?.visits ?? [], [data]);
  const typical = React.useMemo(() => new Map<string, number | null>(stepStats(visits, now).map((x) => [x.id, x.medianMs])), [visits, now]);
  const ads = React.useMemo(() => [...new Map(visits.filter((v) => v.ad_id).map((v) => [v.ad_id!, adLabel(v)]))].sort((a, b) => a[1].localeCompare(b[1])), [visits]);
  const filtered = React.useMemo(
    () =>
      visits.filter((v) => {
        const t = Date.parse(v.started_at);
        if (range === "today" ? !sameDay(t, now) : t < now - Number(range) * DAY) return false;
        if (ad === "none" ? v.ad_id : ad !== "all" && v.ad_id !== ad) return false;
        if (who === "paid") return outcome(v, now) === "paid";
        if (who === "price") return reached(v, "plans");
        if (who === "early") return !reached(v, "plans") && outcome(v, now) === "left";
        return true;
      }),
    [visits, now, range, ad, who],
  );
  const stats = React.useMemo(() => stepStats(filtered, now), [filtered, now]);
  const listed = leftAt ? filtered.filter((v) => lastStep(v) === leftAt && outcome(v, now) === "left") : filtered;
  const open = openNo == null ? null : (listed.find((v) => v.no === openNo) ?? null);

  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setLeftAt(null);
    setOpenNo(null);
    setLimit(PAGE);
  };
  const openVisitor = React.useCallback((no: number) => {
    scroll.current = window.scrollY;
    setOpenNo(no);
    if (window.matchMedia("(max-width: 1319px)").matches) requestAnimationFrame(() => document.querySelector("[data-path]")?.scrollIntoView({ block: "start" }));
  }, []);
  const close = React.useCallback(() => {
    const no = openNo;
    setOpenNo(null);
    requestAnimationFrame(() => {
      if (window.matchMedia("(max-width: 1319px)").matches) window.scrollTo(0, scroll.current);
      document.querySelector<HTMLElement>(`[data-visitor="${no}"]`)?.focus({ preventScroll: true });
    });
  }, [openNo]);
  React.useEffect(() => {
    if (openNo == null) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openNo, close]);

  return (
    <div>
      <PageHeader
        title="Web quiz"
        subtitle="This view holds no names, emails or answers. Screens that depend on an answer are counted with the one next to them."
        actions={<Button onClick={() => void load()} disabled={loading}>{loading ? "Loading" : "Refresh"}</Button>}
      />
      {error && <ErrorBanner>{error}</ErrorBanner>}
      {data?.notStarted && <InfoWell>Recording is not switched on yet, so there are no visitors to show.</InfoWell>}
      {data && !data.notStarted && (
        <>
          <p className={s.finding}>{finding(filtered, stats, now)}</p>
          <div className={s.filters}>
            <Segmented size="sm" value={range} onChange={(v) => change(setRange)(v as Range)} options={[{ value: "today", label: "Today" }, { value: "7", label: "7 days" }, { value: "30", label: "30 days" }]} />
            <Select label="Ad" value={ad} onChange={change(setAd)} options={[{ value: "all", label: "All ads" }, ...ads.map(([value, label]) => ({ value, label })), { value: "none", label: "No ad" }]} />
            <div className={s.scroll}><Segmented size="sm" value={who} onChange={(v) => change(setWho)(v as Who)} options={[{ value: "all", label: "Everyone" }, { value: "paid", label: "Paid" }, { value: "price", label: "Reached price page" }, { value: "early", label: "Left early" }]} /></div>
            {leftAt && <ClearableFilter label={`Left at ${stepLabel(leftAt)}`} onClear={() => { setLeftAt(null); setOpenNo(null); }} />}
          </div>
          <div className={cx(s.cols, open && s.open)}>
            <section className={cx(s.card, s.list)} aria-label="Visitors">
              <div className={s.listHead}>
                <h2>{listed.length === 1 ? "1 visitor" : `${listed.length} visitors`}, newest first{data.more ? ". Older ones don't fit" : ""}</h2>
                <div className={s.legend}>
                  <span><i className={s.bgSlow} />Slow screen</span>
                  <span><i className={s.bgLeft} />Left</span>
                  <span><i className={s.bgPaid} />Paid</span>
                </div>
              </div>
              {listed.length === 0 && <p className={s.empty}>Nobody matches these filters. Try a longer date range or all ads.</p>}
              {listed.slice(0, limit).map((v) => <VisitorRow key={v.no} v={v} now={now} typical={typical} open={v.no === openNo} onOpen={openVisitor} />)}
              {listed.length > limit && <div className={s.more}><Button size="sm" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, listed.length - limit)} more</Button></div>}
            </section>
            {open ? <VisitorPath v={open} now={now} typical={typical} onBack={close} /> : <Screens stats={stats} picked={leftAt} onPick={(id) => { setLeftAt(id); setLimit(PAGE); }} />}
          </div>
        </>
      )}
    </div>
  );
}

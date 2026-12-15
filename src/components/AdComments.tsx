"use client";

/**
 * Ad comments: the few comments on our Meta ads that need Dan, from the daily check
 * (src/lib/ad-comments-run.ts). He replies or hides on Facebook or Instagram; nothing
 * here writes to Meta, so no control is called Reply, Hide or Send.
 */

import * as React from "react";
import {
  adCommentWhy, CATEGORY_LABEL, checkIsStale, moreAds, sortForDan, suggestedAction,
  type AdCommentRow, type Category, type Platform, type UnreadableAd,
} from "@/lib/ad-comments";
import type { CheckRow } from "@/lib/ad-comments-db";
import { useIsMobile } from "@/lib/useIsMobile";
import { Icons } from "./Icons";
import { Card, CategoryTag, ErrorBanner, fam, type Family } from "./porcelain";
import { PageHeader, type DashId } from "./Shell";
import { Button, useCopy, useToast } from "./ui";

interface Data {
  needsYou: AdCommentRow[];
  handled: AdCommentRow[];
  quiet: AdCommentRow[];
  check: CheckRow | null;
}

const ACCESS_SHOW_DAYS = 14;
const DAY = 86_400_000;

const heading: React.CSSProperties = { font: "650 16px var(--font-ui)", color: "var(--ink)" };
const body: React.CSSProperties = { font: "400 13.5px/1.5 var(--font-ui)", color: "var(--ink-2)" };
const meta: React.CSSProperties = { font: "400 13px/1.45 var(--font-ui)", color: "var(--ink-3)", fontVariantNumeric: "tabular-nums" };
const anywhere: React.CSSProperties = { overflowWrap: "anywhere" };
const textLink: React.CSSProperties = { color: "var(--link)", textDecoration: "underline" };
const textButton: React.CSSProperties = {
  background: "none", border: "none", padding: 0, minHeight: 0, font: "inherit", color: "inherit",
  textDecoration: "underline", cursor: "pointer", textAlign: "left",
};

const FAMILY: Record<Category, Family> = {
  misleading: "danger", abuse: "danger", complaint: "warning", question: "info", price: "info",
  spam: "neutral", other_app: "neutral", positive: "neutral", none: "neutral",
};
const platformName = (p: Platform) => (p === "fb" ? "Facebook" : "Instagram");

// ---- words ----

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);
const fullTime = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "full", timeStyle: "short" });
const clock = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();

function dateWord(iso: string, now: number): string {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}
const dateTime = (iso: string, now: number) => `${dateWord(iso, now)} at ${clock(new Date(iso))}`;

function checkedWhen(iso: string, now: number): string {
  const d = new Date(iso);
  const day = d.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === new Date(now).toDateString()) return `today at ${clock(d)}`;
  if (day === yesterday.toDateString()) return `yesterday at ${clock(d)}`;
  return dateTime(iso, now);
}

function commentedWhen(iso: string, now: number): string {
  const min = Math.floor((now - Date.parse(iso)) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return plural(hours, "hour ago", "hours ago");
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  return days <= 6 ? `${days} days ago` : dateWord(iso, now);
}

const spendWord = (n: number) => (n < 1 ? "no spend in 7 days" : `$${Math.round(n).toLocaleString("en-US")} spent in 7 days`);

function When({ iso, now }: { iso: string; now: number }) {
  return <time dateTime={iso} title={fullTime(iso)}>{commentedWhen(iso, now)}</time>;
}

// ---- the tab ----

export function AdComments({
  onCount,
  onStale,
  onNavigate,
}: {
  /** Items in "Needs you", after every load and every Done or Undo. */
  onCount?: (n: number) => void;
  /** Whether the daily check can't be trusted, after every load. */
  onStale?: (stale: boolean) => void;
  onNavigate: (id: DashId) => void;
}) {
  const isMobile = useIsMobile();
  const toast = useToast();
  const [data, setData] = React.useState<Data | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [opened, setOpened] = React.useState<ReadonlySet<string>>(new Set());
  const [justDone, setJustDone] = React.useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = React.useState<ReadonlySet<string>>(new Set());
  const [rowError, setRowError] = React.useState<ReadonlyMap<string, "changed" | "failed">>(new Map());
  const [live, setLive] = React.useState("");
  const [now, setNow] = React.useState(() => Date.now());
  const focusNext = React.useRef<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/ad-comments", { cache: "no-store" });
      const b = (await res.json().catch(() => null)) as (Data & { ok?: boolean; error?: string }) | null;
      if (!b?.ok) throw new Error(b?.error ?? `The server answered ${res.status}.`);
      setData({ needsYou: b.needsYou, handled: b.handled, quiet: b.quiet, check: b.check });
      setJustDone(new Set());
      setRowError(new Map());
      setLoadError(null);
      setNow(Date.now());
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  React.useEffect(() => {
    void load();
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, [load]);

  const count = data ? data.needsYou.filter((r) => !justDone.has(r.comment_id)).length : null;
  React.useEffect(() => {
    if (count != null) onCount?.(count);
  }, [count, onCount]);
  const check = data?.check ?? null;
  const stale = checkIsStale(check, now);
  React.useEffect(() => {
    if (data) onStale?.(stale);
  }, [data, stale, onStale]);

  // Keep the keyboard where it was when a card turns into its Done line, and back.
  React.useEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  });

  const save = async (row: AdCommentRow, done: boolean) => {
    const id = row.comment_id;
    if (busy.has(id)) return;
    setBusy((s) => new Set(s).add(id));
    let failure: "changed" | "failed" | null = null;
    try {
      const res = await fetch("/api/ad-comments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment_id: id, done }),
      });
      const b = (await res.json().catch(() => null)) as { ok?: boolean; comment?: AdCommentRow } | null;
      if (!b?.ok || !b.comment) failure = res.status === 409 ? "changed" : "failed";
      else {
        const saved = b.comment;
        setData((d) => {
          if (!d) return d;
          const handled = d.handled.filter((r) => r.comment_id !== id);
          const listed = d.needsYou.some((r) => r.comment_id === id);
          return done
            ? { ...d, handled: [saved, ...handled] }
            : { ...d, handled, needsYou: listed ? d.needsYou : sortForDan([...d.needsYou, saved]) };
        });
        setJustDone((s) => {
          const next = new Set(s);
          if (done) next.add(id);
          else next.delete(id);
          return next;
        });
        focusNext.current = done ? `adc-undo-${id}` : `adc-main-${id}`;
        setLive(done ? "Marked done. Undo is next." : "Back on the list.");
      }
    } catch {
      failure = "failed";
    }
    setBusy((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
    if (!done && failure) toast(failure === "changed" ? "That comment changed. Reload to see it." : "Couldn't undo that. Try again.");
    if (done) {
      setRowError((m) => {
        const next = new Map(m);
        if (failure) next.set(id, failure);
        else next.delete(id);
        return next;
      });
    }
  };

  const failedToLoad = loadError && (
    <div style={{ marginBottom: 16, display: "grid", gap: 8, justifyItems: "start" }}>
      <ErrorBanner>Couldn&apos;t load ad comments. {loadError}</ErrorBanner>
      <Button variant="secondary" size="sm" onClick={() => void load()}>Try again</Button>
    </div>
  );

  return (
    <div style={{ maxWidth: 760 }}>
      <PageHeader
        title="Ad comments"
        subtitle="Comments on our Facebook and Instagram ads that need you. You reply or hide there. Nothing is sent from here."
      />
      {failedToLoad}
      {!data && !loadError && <div aria-busy="true" style={meta}>Loading ad comments</div>}
      {data && (
        <>
          {check && !stale && <CheckLine check={check} now={now} />}
          <Notices check={check} stale={stale} now={now} onNavigate={onNavigate} />
          <h2 id="adc-needs" style={{ ...heading, margin: "0 0 12px" }}>
            Needs you{count ? ` · ${count}` : ""}
          </h2>
          {data.needsYou.length === 0 ? (
            <Empty check={check} stale={stale} now={now} />
          ) : (
            <>
              <ol aria-labelledby="adc-needs" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 12 }}>
                {data.needsYou.map((r) => (
                  <li key={r.comment_id} style={{ minWidth: 0 }}>
                    {justDone.has(r.comment_id) ? (
                      <DoneLine row={r} isMobile={isMobile} onUndo={() => void save(r, false)} />
                    ) : (
                      <Item
                        row={r}
                        now={now}
                        isMobile={isMobile}
                        opened={opened.has(r.comment_id)}
                        busy={busy.has(r.comment_id)}
                        error={rowError.get(r.comment_id) ?? null}
                        onOpened={() => setOpened((s) => new Set(s).add(r.comment_id))}
                        onDone={() => void save(r, true)}
                        onReload={() => void load()}
                      />
                    )}
                  </li>
                ))}
              </ol>
              <p style={{ ...meta, margin: "12px 0 0" }}>
                Nothing here is sent to Facebook or Instagram. A comment you reply to or hide leaves this list at the next daily check, or press Done.
              </p>
            </>
          )}
          <div style={{ marginTop: 32 }}>
            <Unreadable check={check} isMobile={isMobile} />
            <Handled rows={data.handled} now={now} isMobile={isMobile} onUndo={(r) => void save(r, false)} />
            <Quiet rows={data.quiet} now={now} isMobile={isMobile} />
          </div>
        </>
      )}
      <div role="status" aria-live="polite" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        {live}
      </div>
    </div>
  );
}

// ---- one comment ----

/** A real link with Button's md look: the browser opens it, so no pop-up blocker gets in the way. */
function LinkButton({ id, href, label, primary, onClick }: { id: string; href: string; label: string; primary: boolean; onClick: () => void }) {
  const [hover, setHover] = React.useState(false);
  return (
    <a
      id={id}
      className="btn"
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={`${label}, opens in a new tab`}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "9px 14px",
        font: "600 13px var(--font-ui)",
        background: primary ? (hover ? "var(--accent-2)" : "var(--accent)") : hover ? "var(--surface-2)" : "var(--surface)",
        color: primary ? "var(--on-accent)" : "var(--ink)",
        border: `1px solid ${primary ? "var(--accent)" : "var(--line-2)"}`,
        boxShadow: primary ? undefined : "var(--shadow-xs)",
        borderRadius: 10,
        textDecoration: "none",
        whiteSpace: "nowrap",
        transition: "background 160ms ease, border-color 160ms ease",
      }}
    >
      {label}
    </a>
  );
}

function helperLine(r: AdCommentRow, opened: boolean): string | null {
  const reply = suggestedAction(r.category) === "reply";
  if (opened && r.draft && r.link) {
    return r.platform === "fb"
      ? "Reply copied. Paste it under the comment, then press Done."
      : "Reply copied. Instagram opens the post, so find the comment there, paste, then press Done.";
  }
  if (opened && r.link) return reply ? "Reply there, then press Done." : "Hide it there, then press Done.";
  if (!r.link) return "Meta gave no link for this one. Open the ad's post and find the comment by its first words.";
  return r.platform === "ig" ? "Instagram opens the post, not the comment. Find it by its first words." : null;
}

function Item({
  row: r, now, isMobile, opened, busy, error, onOpened, onDone, onReload,
}: {
  row: AdCommentRow;
  now: number;
  isMobile: boolean;
  opened: boolean;
  busy: boolean;
  error: "changed" | "failed" | null;
  onOpened: () => void;
  onDone: () => void;
  onReload: () => void;
}) {
  const { copied, copy } = useCopy();
  const toast = useToast();
  const name = platformName(r.platform);
  const mainId = `adc-main-${r.comment_id}`;
  const hasMain = !!r.link || !!r.draft;
  const mainFirst = hasMain && !opened;
  const use = () => {
    if (r.draft) void copy(r.draft); // not awaited: the link opens in the same click
    onOpened();
  };
  const copyOnly = () => {
    if (r.draft) void copy(r.draft);
    toast("Reply copied");
  };
  const helper = helperLine(r, opened);
  return (
    <Card pad={isMobile ? "14px 14px 16px" : "18px 20px"}>
      <article aria-labelledby={`adc-c-${r.comment_id}`}>
        <div style={{ ...meta, marginBottom: 8 }}>
          <CategoryTag family={FAMILY[r.category]} size={13}>{CATEGORY_LABEL[r.category]}</CategoryTag>
          {" · "}{name}{" · "}<When iso={r.commented_at} now={now} />
        </div>
        {/* Plain text on purpose: a link inside a spam comment must not be clickable. */}
        <div
          id={`adc-c-${r.comment_id}`}
          style={{ font: "400 16px/1.5 var(--font-ui)", color: "var(--ink)", marginBottom: 12, whiteSpace: "pre-wrap", maxWidth: "68ch", ...anywhere }}
        >
          {r.comment_text}
        </div>
        <div style={{ ...body, marginBottom: 4 }}>
          <span style={{ fontWeight: 600 }}>Why it&apos;s here:</span> {adCommentWhy(r)}
        </div>
        <div style={{ ...meta, marginBottom: 16, ...anywhere }}>
          Ad: {r.ad_name}{moreAds(r.ad_count)} · {spendWord(r.spend_7d)}
        </div>

        {suggestedAction(r.category) === "reply" && r.draft ? (
          <div style={{ background: "var(--surface-2)", borderRadius: 12, padding: "12px 14px", maxWidth: "68ch", marginBottom: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <span style={{ font: "600 12.5px var(--font-ui)", color: "var(--ink-3)" }}>Suggested reply</span>
              <Button variant="ghost" size="sm" icon={<Icons.Copy aria-hidden="true" />} onClick={copyOnly}>
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <div style={{ font: "400 14.5px/1.5 var(--font-ui)", color: "var(--ink)", whiteSpace: "pre-wrap" }}>{r.draft}</div>
          </div>
        ) : (
          <div style={{ ...body, marginBottom: 16 }}>
            <span style={{ fontWeight: 600 }}>Suggested:</span>{" "}
            {suggestedAction(r.category) === "hide" ? "hide it." : "reply in your own words."}
            <span style={{ color: "var(--ink-3)" }}>
              {r.category === "misleading"
                ? " No reply, because a reply shows the claim to more people."
                : suggestedAction(r.category) === "reply" ? " There's no draft for this one." : ""}
            </span>
          </div>
        )}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", ...(isMobile ? { flexDirection: "column", alignItems: "stretch" } : { alignItems: "center" }) }}>
          {r.link ? (
            <LinkButton
              id={mainId}
              href={r.link}
              label={r.draft ? `Copy reply and open on ${name}` : `Open on ${name}`}
              primary={mainFirst}
              onClick={use}
            />
          ) : r.draft ? (
            <Button variant={mainFirst ? "primary" : "secondary"} onClick={() => { copyOnly(); onOpened(); }}>Copy reply</Button>
          ) : null}
          <Button
            variant={mainFirst ? "secondary" : "primary"}
            disabled={busy}
            title="Takes it off this list. Nothing is sent to Facebook or Instagram."
            onClick={onDone}
          >
            Done
          </Button>
        </div>

        {error ? (
          <div role="alert" style={{ ...meta, color: "var(--danger-text)", marginTop: 8 }}>
            {error === "changed" ? (
              <>This comment changed a moment ago. <button type="button" style={textButton} onClick={onReload}>Reload</button></>
            ) : "Couldn't save that. Try again."}
          </div>
        ) : helper ? (
          <div style={{ ...meta, marginTop: 8, maxWidth: "68ch" }}>{helper}</div>
        ) : null}
      </article>
    </Card>
  );
}

function UndoButton({ row, id, onUndo, style }: { row: AdCommentRow; id?: string; onUndo: () => void; style?: React.CSSProperties }) {
  return (
    <button
      type="button"
      id={id}
      onClick={onUndo}
      aria-label={`Undo done: ${clip(row.comment_text, 40)}`}
      style={{ flex: "none", background: "transparent", border: "none", borderRadius: 10, padding: "6px 12px", font: "600 12px var(--font-ui)", color: "var(--ink-2)", cursor: "pointer", ...style }}
    >
      Undo
    </button>
  );
}

/** What a card becomes after Done, until the next load. */
function DoneLine({ row, isMobile, onUndo }: { row: AdCommentRow; isMobile: boolean; onUndo: () => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: isMobile ? "10px 14px" : "10px 20px" }}>
      <span style={{ ...body, color: "var(--ink-3)", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        Done · {clip(row.comment_text, 80)}
      </span>
      <UndoButton row={row} id={`adc-undo-${row.comment_id}`} onUndo={onUndo} />
    </div>
  );
}

// ---- how the check went ----

function CheckLine({ check, now }: { check: CheckRow; now: number }) {
  const { comments, posts } = check.stats;
  const read = comments == null ? "" : ` · ${plural(comments, "comment", "comments")} read${posts == null ? "" : ` on ${plural(posts, "ad post", "ad posts")}`}`;
  return (
    <div style={{ ...meta, marginBottom: 16 }} title={fullTime(check.ran_at)}>
      Checked {checkedWhen(check.ran_at, now)}{read}
    </div>
  );
}

function Notice({ family, children }: { family: "danger" | "warning"; children: React.ReactNode }) {
  return (
    <div role="status" style={{ background: fam(family).soft, color: fam(family).text, padding: "10px 14px", borderRadius: 10, font: "400 13.5px/1.5 var(--font-ui)", display: "grid", gap: 4 }}>
      {children}
    </div>
  );
}

function Notices({ check, stale, now, onNavigate }: { check: CheckRow | null; stale: boolean; now: number; onNavigate: (id: DashId) => void }) {
  if (!check) return null;
  const out: React.ReactNode[] = [];
  if (!check.ok) {
    const failed = [...new Set(check.unreadable.filter((u) => u.where === "read_failed").map((u) => u.ad_name))];
    out.push(
      <Notice key="failed" family="danger">
        <strong style={{ fontWeight: 600 }}>The last check, {checkedWhen(check.ran_at, now)}, didn&apos;t finish. This list may be missing new comments.</strong>
        {check.error && <span style={anywhere}>{check.error}</span>}
        {failed.length > 0 && (
          <span style={anywhere}>Couldn&apos;t read: {failed.slice(0, 5).join(", ")}{failed.length > 5 ? ` and ${failed.length - 5} more` : ""}.</span>
        )}
        <span>The check runs again within a day. You&apos;ve had one email about this.</span>
      </Notice>,
    );
  } else if (stale) {
    out.push(
      <Notice key="stale" family="warning">
        <strong style={{ fontWeight: 600 }}>No check since {dateTime(check.ran_at, now)}. This list may be missing new comments.</strong>
      </Notice>,
    );
  }
  if (check.access_ends && Date.parse(check.access_ends) - now <= ACCESS_SHOW_DAYS * DAY) {
    const ended = Date.parse(check.access_ends) <= now;
    const days = Math.round((new Date(check.access_ends).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY);
    const when = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
    out.push(
      <Notice key="access" family={ended ? "danger" : "warning"}>
        <span>
          <strong style={{ fontWeight: 600 }}>
            {ended ? `Meta access ended on ${dateWord(check.access_ends, now)}.` : `Meta access ends ${when}, on ${dateWord(check.access_ends, now)}.`}
          </strong>
          {ended ? " Reconnect Meta so comments can be read again." : " After that the check can't read comments."}
        </span>
        <button type="button" style={{ ...textButton, fontWeight: 600, justifySelf: "start" }} onClick={() => onNavigate("integrations")}>
          Open Integrations
        </button>
      </Notice>,
    );
  }
  const unsorted = check.stats.unsorted ?? 0;
  if (!stale && unsorted > 0) {
    out.push(
      <Notice key="unsorted" family="warning">
        <span>
          <strong style={{ fontWeight: 600 }}>{plural(unsorted, "comment wasn't", "comments weren't")} sorted in the last check.</strong>
          {" "}The next check tries {unsorted === 1 ? "it" : "them"} again.
        </span>
      </Notice>,
    );
  }
  return out.length ? <div style={{ display: "grid", gap: 8, marginBottom: 16 }}>{out}</div> : null;
}

function Empty({ check, stale, now }: { check: CheckRow | null; stale: boolean; now: number }) {
  let text: string;
  let good = false;
  if (!check) text = "The daily check hasn't run yet. After the first one, comments that need you show up here and in an email.";
  else if (!check.ok) text = "Nothing on the list, but the last check didn't finish.";
  else if (stale) text = `Nothing on the list, but it hasn't been checked since ${checkedWhen(check.ran_at, now)}.`;
  else if ((check.stats.unsorted ?? 0) > 0) {
    text = `Nothing on the list yet, but ${plural(check.stats.unsorted, "comment is", "comments are")} still unsorted.`;
  } else {
    good = true;
    text = check.stats.comments
      ? `Nothing needs you. ${plural(check.stats.comments, "comment", "comments")} read ${checkedWhen(check.ran_at, now)}, on every ad post we can open.`
      : `Nothing needs you. No comments to read ${checkedWhen(check.ran_at, now)}.`;
  }
  return (
    <Card pad="16px 18px">
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start", font: "500 13.5px/1.5 var(--font-ui)", color: good ? fam("success").text : "var(--ink-2)" }}>
        {good && <span aria-hidden="true" style={{ flex: "none", marginTop: 3, display: "flex" }}><Icons.Check size={14} stroke="currentColor" /></span>}
        <span>{text}</span>
      </div>
    </Card>
  );
}

// ---- folded lists ----

function Fold({ id, label, count, extra, intro, isMobile, children }: {
  id: string;
  label: string;
  count: React.ReactNode;
  extra?: React.ReactNode;
  intro: string;
  isMobile: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const Chevron = open ? Icons.ChevronDown : Icons.ChevronRight;
  return (
    <section>
      <h2 style={{ margin: 0 }}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "12px 0", background: "none", border: "none", borderTop: "1px solid var(--line)", textAlign: "left", font: "600 14px var(--font-ui)", color: "var(--ink)", cursor: "pointer" }}
        >
          <span aria-hidden="true" style={{ flex: "none", display: "flex" }}><Chevron size={14} stroke="var(--ink-3)" /></span>
          <span>
            {label}
            <span style={{ fontWeight: 400, color: "var(--ink-3)", fontVariantNumeric: "tabular-nums" }}> · {count}</span>
            {extra}
          </span>
        </button>
      </h2>
      <div id={id} hidden={!open} style={{ padding: isMobile ? "4px 0 20px" : "4px 0 20px 22px" }}>
        <p style={{ ...meta, margin: "0 0 8px", maxWidth: "68ch" }}>{intro}</p>
        {children}
      </div>
    </section>
  );
}

const list: React.CSSProperties = { listStyle: "none", margin: 0, padding: 0 };
const listRow: React.CSSProperties = { padding: "10px 0", minWidth: 0 };

function Unreadable({ check, isMobile }: { check: CheckRow | null; isMobile: boolean }) {
  const ads = (check?.unreadable ?? []).filter((u: UnreadableAd) => u.where !== "read_failed");
  const withComments = ads.filter((u) => u.comments > 0).sort((a, b) => b.spend_7d - a.spend_7d);
  const silent = ads.length - withComments.length;
  const fresh = check?.stats.unreadable_new ?? 0;
  if (!withComments.length) return null;
  return (
    <Fold
      id="adc-unreadable"
      label="Ads with comments we can't read here"
      count={withComments.length}
      extra={fresh > 0 && <span style={{ color: fam("attention").text }}> · new comments on {fresh} since the last check</span>}
      intro="These run on a creator's own Facebook post or on Threads, which our Meta login can't open. Meta's count is every comment since the ad started, not just new ones. Open the ad to read them."
      isMobile={isMobile}
    >
      <ul style={list}>
        {withComments.map((u) => (
          <li key={`${u.ad_id}:${u.where}`} style={listRow}>
            <div style={{ ...body, color: "var(--ink)", ...anywhere }}>{u.ad_name}</div>
            <div style={meta}>
              {u.where === "threads" ? "Threads" : "Creator's Facebook post"} · {plural(u.comments, "comment", "comments")} · {spendWord(u.spend_7d)}
              {u.link && <> · <a href={u.link} target="_blank" rel="noreferrer" style={textLink}>Open the ad</a></>}
            </div>
          </li>
        ))}
      </ul>
      {silent > 0 && <div style={meta}>{plural(silent, "more ad like this has", "more ads like this have")} no comments.</div>}
    </Fold>
  );
}

const OpenLink = ({ href }: { href: string | null }) =>
  href ? <> · <a href={href} target="_blank" rel="noreferrer" style={textLink}>Open</a></> : null;

function Handled({ rows, now, isMobile, onUndo }: { rows: AdCommentRow[]; now: number; isMobile: boolean; onUndo: (r: AdCommentRow) => void }) {
  if (!rows.length) return null;
  return (
    <Fold
      id="adc-done"
      label="Done in the last 14 days"
      count={rows.length >= 30 ? "latest 30" : rows.length}
      intro="Comments you pressed Done on. Ones you replied to or hid leave by themselves and aren't listed."
      isMobile={isMobile}
    >
      <ul style={list}>
        {rows.map((r) => (
          <li key={r.comment_id} style={{ ...listRow, display: "flex", gap: isMobile ? 4 : 12, alignItems: "flex-start", flexDirection: isMobile ? "column" : "row" }}>
            <div style={{ flex: 1, minWidth: 0, ...anywhere }}>
              <div title={r.comment_text} style={{ ...body, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                {r.comment_text}
              </div>
              <div style={meta}>
                {CATEGORY_LABEL[r.category]} · {platformName(r.platform)} · Ad: {r.ad_name}
                {r.done_at ? ` · done ${dateWord(r.done_at, now)}` : ""}
                <OpenLink href={r.link} />
              </div>
            </div>
            <UndoButton row={r} onUndo={() => onUndo(r)} style={isMobile ? { padding: 0 } : undefined} />
          </li>
        ))}
      </ul>
    </Fold>
  );
}

function Quiet({ rows, now, isMobile }: { rows: AdCommentRow[]; now: number; isMobile: boolean }) {
  if (!rows.length) return null;
  return (
    <Fold
      id="adc-quiet"
      label="Read, needs nothing"
      count={rows.length === 100 ? "latest 100" : rows.length}
      intro="The newest comments the check read and left alone. Look here if you think it missed one."
      isMobile={isMobile}
    >
      <ul style={list}>{rows.map((r) => <QuietRow key={r.comment_id} row={r} now={now} />)}</ul>
    </Fold>
  );
}

function QuietRow({ row: r, now }: { row: AdCommentRow; now: number }) {
  const [more, setMore] = React.useState(false);
  const long = r.comment_text.length > 220;
  return (
    <li style={listRow}>
      <div style={{ ...body, whiteSpace: "pre-wrap", ...anywhere }}>
        {long && !more ? `${r.comment_text.slice(0, 220)}…` : r.comment_text}
      </div>
      {long && (
        <button type="button" aria-expanded={more} onClick={() => setMore((m) => !m)} style={{ ...textButton, font: "500 12.5px var(--font-ui)", color: "var(--ink-3)" }}>
          {more ? "Less" : "More"}
        </button>
      )}
      <div style={meta}>
        {CATEGORY_LABEL[r.category]} · {platformName(r.platform)} · <When iso={r.commented_at} now={now} />
        {r.state === "answered" ? " · you replied" : ""}
        <OpenLink href={r.link} />
      </div>
    </li>
  );
}

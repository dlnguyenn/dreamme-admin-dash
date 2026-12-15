"use client";

/**
 * Ad comments: the few comments on our Meta ads that need Dan, from the daily check
 * (src/lib/ad-comments-run.ts). Hide and Send reply act on Facebook or Instagram at once,
 * as DreamMe (src/lib/ad-comments-act.ts). Done only takes a comment off the list.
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
import { Button } from "./ui";

/** What a button does. "done" and "undone" stay on the dashboard; the rest change Meta. */
type Press = "done" | "undone" | "hide" | "unhide" | "reply";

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
  const [data, setData] = React.useState<Data | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [justDone, setJustDone] = React.useState<ReadonlyMap<string, AdCommentRow>>(new Map());
  const [busy, setBusy] = React.useState<ReadonlyMap<string, Press>>(new Map());
  const [rowError, setRowError] = React.useState<ReadonlyMap<string, RowError>>(new Map());
  const [live, setLive] = React.useState("");
  const [now, setNow] = React.useState(() => Date.now());
  const focusNext = React.useRef<string | null>(null);
  const inFlight = React.useRef(new Set<string>());

  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/ad-comments", { cache: "no-store" });
      const b = (await res.json().catch(() => null)) as (Data & { ok?: boolean; error?: string }) | null;
      if (!b?.ok) throw new Error(b?.error ?? `The server answered ${res.status}.`);
      setData({ needsYou: b.needsYou, handled: b.handled, quiet: b.quiet, check: b.check });
      setJustDone(new Map());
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

  const press = async (row: AdCommentRow, what: Press, text?: string) => {
    const id = row.comment_id;
    if (inFlight.current.has(id)) return; // state is a render late for a fast double press
    inFlight.current.add(id);
    const closing = what !== "undone" && what !== "unhide";
    setBusy((m) => new Map(m).set(id, what));
    setRowError((m) => {
      const next = new Map(m);
      next.delete(id);
      return next;
    });
    let failure: RowError | null = null;
    try {
      const local = what === "done" || what === "undone";
      const res = await fetch(local ? "/api/ad-comments" : "/api/ad-comments/act", {
        method: local ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment_id: id, ...(local ? { done: closing } : { action: what, text }) }),
      });
      const b = (await res.json().catch(() => null)) as { ok?: boolean; comment?: AdCommentRow; error?: string } | null;
      if (!b?.ok || !b.comment) {
        failure = res.status === 409 ? { changed: true, text: "This comment changed a moment ago." }
          // 504 is our server saying Meta never confirmed, so a reply may be up already.
          : what === "reply" && (!b?.error || res.status === 504) ? { unsure: true, text: "" }
          : { text: b?.error && !local ? b.error : fallback(what) };
      } else {
        const saved = b.comment;
        setData((d) => {
          if (!d) return d;
          const handled = d.handled.filter((r) => r.comment_id !== id);
          const listed = d.needsYou.some((r) => r.comment_id === id);
          return closing
            ? { ...d, handled: [saved, ...handled] }
            : { ...d, handled, needsYou: listed ? d.needsYou : sortForDan([...d.needsYou, saved]) };
        });
        setJustDone((m) => {
          const next = new Map(m);
          if (closing) next.set(id, saved);
          else next.delete(id);
          return next;
        });
        focusNext.current = closing ? `adc-line-${id}` : `adc-main-${id}`;
        setLive(what === "hide" ? `Hidden on ${platformName(row.platform)}.` : what === "reply" ? "Reply sent." : what === "done" ? "Marked done."
          : what === "unhide" ? `Showing again on ${platformName(row.platform)}.` : "Back on the list.");
      }
    } catch {
      failure = what === "reply" ? { unsure: true, text: "" } : { text: fallback(what) };
    }
    inFlight.current.delete(id);
    setBusy((m) => {
      const next = new Map(m);
      next.delete(id);
      return next;
    });
    if (failure) setRowError((m) => new Map(m).set(id, failure));
  };
  const undo = (r: AdCommentRow) => void press(r, r.state === "hidden" ? "unhide" : "undone");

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
        subtitle="Comments on our Facebook and Instagram ads that need you. Hide or reply right here."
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
                      <DoneLine row={justDone.get(r.comment_id)!} isMobile={isMobile} busy={busy.has(r.comment_id)} error={rowError.get(r.comment_id)} onReload={() => void load()} onUndo={undo} />
                    ) : (
                      <Item
                        row={r}
                        now={now}
                        isMobile={isMobile}
                        busy={busy.get(r.comment_id) ?? null}
                        error={rowError.get(r.comment_id)}
                        onPress={(what, text) => void press(r, what, text)}
                        onReload={() => void load()}
                      />
                    )}
                  </li>
                ))}
              </ol>
              <p style={{ ...meta, margin: "12px 0 0" }}>
                Hide takes a comment off the ad for everyone except its writer and, on Facebook, their friends. A reply is public and comes from DreamMe. Done only takes it off this list.
              </p>
            </>
          )}
          <div style={{ marginTop: 32 }}>
            <Unreadable check={check} isMobile={isMobile} />
            <Handled rows={data.handled} now={now} isMobile={isMobile} busy={busy} errors={rowError} onReload={() => void load()} onUndo={undo} />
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

interface RowError {
  text: string;
  /** Someone or something else moved it: offer a reload. */
  changed?: boolean;
  /** A reply that may or may not be up. Send stays off until a reload, so it can't go out twice. */
  unsure?: boolean;
}

const fallback = (what: Press) =>
  what === "unhide" ? "Couldn't show it again. Try again." : what === "hide" ? "Couldn't hide it. Try again." : "Couldn't save that. Try again.";

function RowProblem({ row, error, onReload }: { row: AdCommentRow; error: RowError | undefined; onReload: () => void }) {
  if (!error) return null;
  const name = platformName(row.platform);
  const reload = <button type="button" style={textButton} onClick={onReload}>Reload</button>;
  return (
    <div role="alert" style={{ ...meta, color: "var(--danger-text)", marginTop: 8, maxWidth: "68ch", ...anywhere }}>
      {error.unsure
        ? <>We can&apos;t tell if the reply was posted. Look {row.link ? "" : "under the ad's post "}on {name} first, then press {reload}.</>
        : <>{error.text}{error.changed && <> {reload}</>}</>}
    </div>
  );
}

/** A link with a phone-sized target. */
const TapLink = ({ href, isMobile, children }: { href: string; isMobile: boolean; children: React.ReactNode }) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    style={{ ...textLink, whiteSpace: "nowrap", ...(isMobile ? { display: "inline-flex", alignItems: "center", minHeight: 44 } : {}) }}
  >
    {children}
  </a>
);

const MAX_REPLY = 1000;

function Item({
  row: r, now, isMobile, busy, error, onPress, onReload,
}: {
  row: AdCommentRow;
  now: number;
  isMobile: boolean;
  busy: Press | null;
  error: RowError | undefined;
  onPress: (what: Press, text?: string) => void;
  onReload: () => void;
}) {
  const [text, setText] = React.useState(r.draft ?? "");
  const name = platformName(r.platform);
  const reply = suggestedAction(r.category) === "reply";
  const openLabel = r.platform === "ig" ? "Open the post on Instagram" : "Open on Facebook";
  // A reply is public and can't be undone here, so Send asks first. Focus goes to the
  // question, not a button, so a double tap or a second Enter posts nothing.
  const [confirming, setConfirming] = React.useState(false);
  const group = React.useRef<HTMLDivElement>(null);
  const box = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => {
    if (confirming) group.current?.focus();
  }, [confirming]);
  React.useEffect(() => {
    if (error) setConfirming(false);
  }, [error]);
  const keepEditing = () => {
    if (busy) return;
    setConfirming(false);
    box.current?.focus();
  };
  const askId = `adc-ask-${r.comment_id}`;
  const wide: React.CSSProperties | undefined = isMobile ? { flex: "1 0 100%" } : undefined;
  return (
    <Card pad={isMobile ? "14px 14px 16px" : "18px 20px"}>
      <article id={`adc-main-${r.comment_id}`} tabIndex={-1} aria-labelledby={`adc-c-${r.comment_id}`} aria-busy={!!busy}>
        <div style={{ ...meta, marginBottom: 8 }}>
          <CategoryTag family={FAMILY[r.category]} size={13}>{CATEGORY_LABEL[r.category]}</CategoryTag>
          {" · "}{name}{" · "}<When iso={r.commented_at} now={now} />
          {!isMobile && r.link && <> · <TapLink href={r.link} isMobile={false}>{openLabel}</TapLink></>}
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
        <div style={{ ...meta, marginBottom: isMobile && r.link ? 4 : 16, ...anywhere }}>
          Ad: {r.ad_name}{moreAds(r.ad_count)} · {spendWord(r.spend_7d)}
        </div>
        {isMobile && r.link && <div style={{ ...meta, marginBottom: 4 }}><TapLink href={r.link} isMobile>{openLabel}</TapLink></div>}

        {reply ? (
          <div style={{ maxWidth: "68ch", marginBottom: 12 }}>
            <label htmlFor={`adc-reply-${r.comment_id}`} style={{ display: "block", font: "600 12.5px var(--font-ui)", color: "var(--ink-3)", marginBottom: 4 }}>
              Reply as DreamMe
            </label>
            <textarea
              ref={box}
              id={`adc-reply-${r.comment_id}`}
              value={text}
              maxLength={MAX_REPLY}
              rows={isMobile ? 4 : 3}
              readOnly={!!busy || confirming || !!error?.unsure}
              aria-describedby={`adc-help-${r.comment_id}`}
              onChange={(e) => setText(e.target.value)}
              style={{
                display: "block", width: "100%", boxSizing: "border-box", resize: "vertical", padding: "10px 12px", borderRadius: 10,
                border: "1px solid var(--line-2)", background: "var(--surface)", color: "var(--ink)",
                font: `400 ${isMobile ? 16 : 14.5}px/1.5 var(--font-ui)`, // under 16 px an iPhone zooms in
              }}
            />
            <div id={`adc-help-${r.comment_id}`} style={{ ...meta, marginTop: 4 }}>
              Public on {name}. {r.draft ? "Change it if you like." : "No draft for this one, so write your own."}
            </div>
          </div>
        ) : (
          <div style={{ ...body, marginBottom: 16 }}>
            <span style={{ fontWeight: 600 }}>Suggested:</span> hide it.
            {r.category === "misleading" && (
              <span style={{ color: "var(--ink-3)" }}> No reply, because a reply shows the claim to more people.</span>
            )}
          </div>
        )}

        {confirming ? (
          <div
            id={`adc-confirm-${r.comment_id}`}
            ref={group}
            tabIndex={-1}
            role="group"
            aria-labelledby={askId}
            onKeyDown={(e) => { if (e.key === "Escape") keepEditing(); }}
          >
            <div id={askId} style={{ ...body, marginBottom: 8 }}>
              <span style={{ fontWeight: 600, color: "var(--ink)" }}>Post this on {name} as DreamMe?</span>
              {" "}Everyone can see it. It can&apos;t be undone from here.
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button style={wide} disabled={!!busy} onClick={keepEditing}>Keep editing</Button>
              <Button style={wide} variant="primary" disabled={!!busy} onClick={() => onPress("reply", text.trim())}>
                {busy === "reply" ? "Posting" : "Post publicly"}
              </Button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {reply && !error?.unsure && (
              <Button style={wide} variant="primary" disabled={!!busy || !text.trim()} title={`Posts publicly on ${name} as DreamMe.`} onClick={() => setConfirming(true)}>
                Send reply
              </Button>
            )}
            <Button
              style={reply && isMobile ? { flex: 1 } : wide}
              variant={reply ? "secondary" : "primary"}
              disabled={!!busy}
              title={`Hides it on ${name}. You can undo it.`}
              onClick={() => onPress("hide")}
            >
              {busy === "hide" ? "Hiding" : "Hide"}
            </Button>
            <Button
              style={isMobile ? { flex: 1 } : { marginLeft: "auto" }}
              variant="ghost"
              disabled={!!busy}
              title={`Takes it off this list. Nothing changes on ${name}.`}
              onClick={() => onPress("done")}
            >
              {busy === "done" ? "Saving" : "Done"}
            </Button>
          </div>
        )}
        <RowProblem row={r} error={error} onReload={onReload} />
      </article>
    </Card>
  );
}

const handledWord = (r: AdCommentRow) =>
  r.state === "hidden" ? `Hidden on ${platformName(r.platform)}` : r.state === "answered" ? "Reply sent" : "Done";

/** Puts a done comment back, or shows a hidden one again. A sent reply can only be deleted on Meta. */
function UndoButton({ row, busy, onUndo, style }: { row: AdCommentRow; busy: boolean; onUndo: (r: AdCommentRow) => void; style?: React.CSSProperties }) {
  if (row.state === "answered") return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => onUndo(row)}
      aria-label={`${row.state === "hidden" ? "Undo hide" : "Undo done"}: ${clip(row.comment_text, 40)}`}
      style={{ flex: "none", background: "transparent", border: "none", borderRadius: 10, padding: "6px 12px", font: "600 12px var(--font-ui)", color: "var(--ink-2)", cursor: "pointer", ...style }}
    >
      Undo
    </button>
  );
}

/** What a card becomes after a button worked, until the next load. */
function DoneLine({ row, isMobile, busy, error, onReload, onUndo }: {
  row: AdCommentRow; isMobile: boolean; busy: boolean; error: RowError | undefined; onReload: () => void; onUndo: (r: AdCommentRow) => void;
}) {
  return (
    <div id={`adc-line-${row.comment_id}`} tabIndex={-1} style={{ padding: isMobile ? "10px 14px" : "10px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ ...body, color: "var(--ink-3)", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {handledWord(row)} · {clip(row.comment_text, 80)}
        </span>
        {row.state === "answered" && row.link && (
          <span style={meta}><TapLink href={row.link} isMobile={isMobile}>See it on {platformName(row.platform)}</TapLink></span>
        )}
        <UndoButton row={row} busy={busy} onUndo={onUndo} />
      </div>
      <RowProblem row={row} error={error} onReload={onReload} />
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

function Handled({ rows, now, isMobile, busy, errors, onReload, onUndo }: {
  rows: AdCommentRow[]; now: number; isMobile: boolean; busy: ReadonlyMap<string, Press>;
  errors: ReadonlyMap<string, RowError>; onReload: () => void; onUndo: (r: AdCommentRow) => void;
}) {
  if (!rows.length) return null;
  return (
    <Fold
      id="adc-done"
      label="Handled in the last 14 days"
      count={rows.length >= 30 ? "latest 30" : rows.length}
      intro="Comments you hid, answered or marked done here. Undo on a hidden one shows it again. To take back a reply, open it and delete it there."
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
                {r.done_at ? ` · ${handledWord(r).toLowerCase().replace(/facebook|instagram/, platformName(r.platform))} ${dateWord(r.done_at, now)}` : ""}
                <OpenLink href={r.link} />
              </div>
              <RowProblem row={r} error={errors.get(r.comment_id)} onReload={onReload} />
            </div>
            <UndoButton row={r} busy={busy.has(r.comment_id)} onUndo={onUndo} style={isMobile ? { padding: 0 } : undefined} />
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

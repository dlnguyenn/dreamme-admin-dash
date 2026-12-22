"use client";

/** "Ready to post" on the Organic Pipeline tab: which accounts have something going out, day by day. */

import * as React from "react";
import { Icons } from "./Icons";
import { Card } from "./porcelain";
import { Badge, day, dayOf, ellipsis, platformName, plural, small } from "./OrganicParts";
import type { AccountReady, ReadyDay } from "@/lib/organic-readiness";

const weekday = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

function status(a: AccountReady): { text: string; bg: string; fg: string } {
  if (a.state === "late") return { text: a.late ? `${plural(a.late, "post")} stuck since ${day(a.late_since as string)}` : `${a.unconfirmed} waiting for HumanPost to confirm`, bg: "var(--attention-soft)", fg: "var(--attention-text)" };
  if (a.state === "empty") return { text: a.through ? "Nothing after today" : "Nothing queued", bg: "var(--danger-soft)", fg: "var(--danger-text)" };
  if (a.state === "gap") return { text: a.through ? "Nothing tomorrow" : "Nothing today", bg: "var(--attention-soft)", fg: "var(--attention-text)" };
  return { text: `Ready through ${weekday(a.through as string)}`, bg: "var(--success-soft)", fg: "var(--success-text)" };
}

const said = (d: ReadyDay) =>
  `${weekday(d.day)} ${dayOf(d.day)}: ${d.state === "posted" ? "posted" : d.state === "booked" ? `booked for ${time(d.at as string)}` : d.state === "queued" ? "one waiting, no set time" : "nothing"}`;

function DayCell({ d }: { d: ReadyDay }) {
  const look: React.CSSProperties =
    d.state === "posted" ? { background: "var(--accent)", color: "var(--surface)" }
    : d.state === "empty" ? { border: "1.5px dashed var(--line-2)" }
    : { background: "var(--accent-soft)", color: "var(--accent)" };
  return (
    <span title={said(d)} style={{ height: 28, borderRadius: 7, boxSizing: "border-box", display: "grid", placeItems: "center", ...look }}>
      {d.state === "posted" ? <Icons.Check size={14} /> : d.state === "empty" ? null : <Icons.Clock size={14} />}
    </span>
  );
}

export function OrganicReadiness({ accounts, isPhone, titleStyle }: { accounts: AccountReady[]; isPhone: boolean; titleStyle: React.CSSProperties }) {
  if (!accounts.length) return null;
  const short = accounts.filter((a) => a.state !== "ready").length;
  const strip: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 5 };
  const row: React.CSSProperties = isPhone
    ? { display: "grid", gap: 10, padding: "14px 0" }
    : { display: "grid", gridTemplateColumns: "minmax(0, 1.1fr) minmax(250px, 1fr) minmax(170px, 0.8fr)", gap: 20, alignItems: "center", padding: "11px 0" };
  const names = (
    <div aria-hidden style={{ ...strip, textAlign: "center" }}>
      {accounts[0].days.map((d, i) => <span key={d.day} style={{ ...small, color: i === 0 ? "var(--ink)" : "var(--ink-3)", fontWeight: i === 0 ? 600 : 400 }}>{i === 0 ? "Today" : weekday(d.day)}</span>)}
    </div>
  );
  return (
    <section style={{ marginTop: 32 }}>
      <h2 style={titleStyle}>Ready to post</h2>
      <div style={{ ...small, margin: "4px 0 14px" }}>
        {short ? `${short} of ${plural(accounts.length, "account")} ${short === 1 ? "needs" : "need"} posts for today or tomorrow.` : "Every account has a post for today and tomorrow."}
      </div>
      <Card pad={isPhone ? "12px 16px 4px" : "12px 20px 6px"}>
        {isPhone ? names : <div style={{ ...row, padding: "0 0 8px" }}><span />{names}<span /></div>}
        {accounts.map((a) => (
          <div key={a.account_id} style={{ ...row, borderTop: "1px solid var(--line)" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ font: "600 14px/1.35 var(--font-ui)", color: "var(--ink)", ...ellipsis }}>{a.account_name}</div>
              <div style={small}>{[platformName(a.platform), a.tool].filter(Boolean).join(" · ")}</div>
            </div>
            <div role="img" aria-label={a.days.map(said).join(", ")} style={strip}>{a.days.map((d) => <DayCell key={d.day} d={d} />)}</div>
            <div>
              <Badge {...status(a)} wrap />
              <div style={{ ...small, marginTop: 4 }}>
                {[a.drafts ? plural(a.drafts, "draft") : "No drafts", a.last_posted && `last post ${day(a.last_posted)}`].filter(Boolean).join(" · ")}
              </div>
            </div>
          </div>
        ))}
      </Card>
      <div style={{ ...small, marginTop: 10, maxWidth: "72ch" }}>HumanPost picks its own posting times, so its waiting posts are counted one a day.</div>
    </section>
  );
}

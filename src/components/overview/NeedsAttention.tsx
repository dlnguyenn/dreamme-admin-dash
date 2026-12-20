"use client";

/**
 * "Needs you": urgent problems from anywhere in the DAD (see
 * src/lib/overview-alerts.ts for what qualifies) plus the counts the app
 * already polls (support, creator videos and inbox, experiments), as one
 * numbered list, most urgent first (src/lib/overview-first-screen.ts). Not
 * hideable from the Sections menu on purpose: an urgent alert you've hidden
 * isn't an alert.
 *
 * An item can be dismissed. The dismissal is keyed on the item's fingerprint,
 * so it comes back by itself when the problem changes (a new rejected ad, a
 * pipeline that breaks again after recovering, a count that moves).
 */

import * as React from "react";
import type { UrgentAlert } from "@/lib/overview-alerts";
import { PATTERN_ALERT_PREFIX } from "@/lib/overview-ads";
import {
  actionWord,
  mergeNeedsYou,
  NEEDS_YOU_MAX,
  type NeedsYouCounts,
} from "@/lib/overview-first-screen";
import type { DashId } from "../Shell";
import { Icons } from "../Icons";
import { Card, fam } from "../porcelain";

const DISMISSED_KEY = "dad.overview.dismissed.v1";

function readDismissed(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

const quietButton: React.CSSProperties = {
  background: "none",
  border: "none",
  padding: 0,
  minHeight: 0,
  font: "500 12.5px var(--font-ui)",
  color: "var(--ink-3)",
  textDecoration: "underline",
  cursor: "pointer",
};

export function NeedsAttention({
  alerts,
  counts,
  onNavigate,
  style,
}: {
  /** null = the urgent checks failed to load. */
  alerts: UrgentAlert[] | null;
  counts?: NeedsYouCounts;
  onNavigate: (id: DashId) => void;
  style?: React.CSSProperties;
}) {
  const [dismissed, setDismissed] = React.useState<Record<string, string>>({});
  const [showDismissed, setShowDismissed] = React.useState(false);
  const [showAll, setShowAll] = React.useState(false);
  React.useEffect(() => setDismissed(readDismissed()), []);

  const items = mergeNeedsYou(alerts, counts ?? {});
  const isDismissed = (a: UrgentAlert) => dismissed[a.id] === a.fingerprint;
  const active = items.filter((a) => !isDismissed(a));
  const hidden = items.filter(isDismissed);
  const list = showDismissed ? items : active;
  const shown = showAll ? list : list.slice(0, NEEDS_YOU_MAX);

  const setDismissal = (a: UrgentAlert, on: boolean) => {
    setDismissed((prev) => {
      const next = { ...prev };
      if (on) next[a.id] = a.fingerprint;
      else delete next[a.id];
      // Drop entries for items that no longer exist so the map can't grow
      // forever. Only when the alerts loaded: a failed load lists none of them.
      // Ad patterns load on their own, so a missing one may just not be here yet.
      if (alerts != null) {
        for (const id of Object.keys(next)) {
          if (!id.startsWith(PATTERN_ALERT_PREFIX) && !items.some((x) => x.id === id)) delete next[id];
        }
      }
      try {
        localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
      } catch {
        // not persisted; still applies this visit
      }
      return next;
    });
  };

  const criticalCount = active.filter((a) => a.level === "critical").length;

  return (
    <Card pad="16px 18px 10px" style={{ minWidth: 0, ...style }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
        <h3 style={{ font: "650 16px var(--font-ui)", margin: 0, color: "var(--ink)" }}>
          Needs you{active.length > 0 ? ` · ${active.length}` : ""}
        </h3>
        {criticalCount > 0 && (
          <span style={{ font: "600 13px var(--font-ui)", color: fam("danger").text }}>{criticalCount} urgent</span>
        )}
        {hidden.length > 0 && (
          <button onClick={() => setShowDismissed((s) => !s)} style={{ ...quietButton, marginLeft: "auto" }}>
            {showDismissed ? "Hide dismissed" : `${hidden.length} dismissed`}
          </button>
        )}
      </div>

      {alerts == null && (
        <div style={{ font: "400 13px/1.45 var(--font-ui)", color: fam("warning").text, padding: "6px 0" }}>
          Couldn&apos;t check for urgent problems. Any counts below are still current.
        </div>
      )}

      {alerts != null && active.length === 0 && !showDismissed && hidden.length > 0 && (
        <div style={{ padding: "14px 0 12px", font: "500 13.5px var(--font-ui)", color: "var(--ink-2)" }}>
          Nothing new since you dismissed the rest.
        </div>
      )}

      {alerts != null && items.length === 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "14px 0 12px",
            font: "500 13.5px var(--font-ui)",
            color: fam("success").text,
          }}
        >
          <Icons.Check size={14} stroke="currentColor" />
          Nothing urgent. Pipelines, Meta, trials and support all look normal.
        </div>
      )}

      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {shown.map((a, i) => (
          <NeedsRow
            key={a.id}
            n={i + 1}
            alert={a}
            first={i === 0}
            off={isDismissed(a)}
            onNavigate={onNavigate}
            onDismiss={() => setDismissal(a, !isDismissed(a))}
          />
        ))}
      </ol>

      {list.length > NEEDS_YOU_MAX && (
        <div style={{ padding: "8px 0 6px", borderTop: "1px solid var(--line)" }}>
          <button onClick={() => setShowAll((s) => !s)} style={quietButton}>
            {showAll ? "Show fewer" : `Show all ${list.length}`}
          </button>
        </div>
      )}
    </Card>
  );
}

function NeedsRow({
  n,
  alert: a,
  first,
  off,
  onNavigate,
  onDismiss,
}: {
  n: number;
  alert: UrgentAlert;
  first: boolean;
  off: boolean;
  onNavigate: (id: DashId) => void;
  onDismiss: () => void;
}) {
  const [hover, setHover] = React.useState(false);
  const word = actionWord(a);
  const tone = a.level === "critical" ? fam("danger").text : "var(--accent-text)";
  const body = (
    <>
      <span
        style={{
          flex: "none",
          width: 18,
          font: "500 13px/20px var(--font-ui)",
          color: "var(--ink-3)",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {n}
      </span>
      <span style={{ minWidth: 0, flex: 1, display: "grid", gap: 1 }}>
        <span
          title={a.title}
          style={{
            font: "600 13.5px/20px var(--font-ui)",
            color: "var(--ink)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          <span style={{ color: tone, marginRight: 6 }}>{word}</span>
          {a.title}
        </span>
        {a.detail && <span
          title={a.detail}
          style={{
            font: "400 12.5px/18px var(--font-ui)",
            color: "var(--ink-2)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {a.detail}
        </span>}
      </span>
    </>
  );
  const rowStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "flex-start",
    gap: 10,
    flex: 1,
    minWidth: 0,
    padding: "9px 6px",
    borderRadius: 10,
    background: hover ? "var(--surface-2)" : "transparent",
    border: "none",
    textAlign: "left",
    textDecoration: "none",
    color: "inherit",
    font: "inherit",
    cursor: a.link ? "pointer" : "default",
  };
  const hoverProps = { onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false) };
  return (
    <li
      style={{
        display: "flex",
        alignItems: "center",
        gap: 4,
        borderTop: first ? "none" : "1px solid var(--line)",
        opacity: off ? 0.55 : 1,
      }}
    >
      {a.link && "tab" in a.link ? (
        <button
          type="button"
          onClick={() => onNavigate((a.link as { tab: DashId }).tab)}
          title={`Open ${a.link.label}`}
          style={rowStyle}
          {...hoverProps}
        >
          {body}
        </button>
      ) : a.link ? (
        <a href={a.link.href} target="_blank" rel="noreferrer" title={`Open ${a.link.label}`} style={rowStyle} {...hoverProps}>
          {body}
        </a>
      ) : (
        <div style={rowStyle}>{body}</div>
      )}
      <button
        type="button"
        onClick={onDismiss}
        title={off ? "Bring back" : "Dismiss until this changes"}
        aria-label={off ? "Bring back" : `Dismiss: ${a.title}`}
        style={{
          flex: "none",
          minWidth: 30,
          height: 30,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          background: "none",
          border: "none",
          borderRadius: 8,
          padding: "0 4px",
          minHeight: 0,
          color: "var(--ink-3)",
          cursor: "pointer",
          font: "500 12px var(--font-ui)",
        }}
      >
        {off ? "Undo" : <Icons.Close size={14} stroke="currentColor" />}
      </button>
    </li>
  );
}

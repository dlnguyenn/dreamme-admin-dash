"use client";

import * as React from "react";
import { Icons, type IconName } from "./Icons";
import { useIsMobile } from "@/lib/useIsMobile";
import { canSeeTab, type DadRole } from "@/lib/dad-roles";
import {
  groupNavItems,
  groupSlug,
  isGroupFolded,
  itemsToShow,
  searchNavItems,
  UNGROUPED,
  useNavOpenGroups,
  waitingNavItems,
} from "@/lib/nav-groups";

export type DashId =
  | "overview"
  | "knowledge"
  | "waiting"
  | "content"
  | "captions"
  | "analytics"
  | "comments"
  | "hooks"
  | "spy"
  | "viral-slideshows"
  | "our-slideshows"
  | "poster"
  | "resources"
  | "spend"
  | "growth"
  | "marketing"
  | "mmp"
  | "apple-ads"
  | "aso"
  | "competitor-ads"
  | "plan"
  | "stepdown"
  | "trial-emails"
  | "creatives"
  | "roadmap"
  | "requests"
  | "experiments"
  | "app-analytics"
  | "errors"
  | "web-quiz"
  | "synthid-research"
  | "image-studio"
  | "accessory-studio"
  | "backgrounds"
  | "integrations"
  | "mcp-connectors"
  | "clippers"
  | "creators"
  | "creator-pipeline"
  | "creator-performance"
  | "organic-pipeline"
  | "support"
  | "reviews";

export interface NavItem {
  id: DashId;
  label: string;
  icon: IconName;
  status: "live" | "soon";
  desc: string;
  adminOnly?: boolean;
  /** Only the owner (DAD_OWNER_EMAILS) sees it, and only in the admin view. */
  ownerOnly?: boolean;
  /** Porcelain: quiet group label rendered above this item */
  group?: string;
}

export const NAV_ITEMS: NavItem[] = [
  // adminOnly because it surfaces revenue and ad spend — which also means the
  // visibleNavItems/allowed[0] bounce in App.tsx sends viewers to Content
  // Pipeline with no extra branching.
  { id: "overview", label: "Overview", icon: "Sparkles", status: "live", desc: "Everything at a glance", adminOnly: true },
  // adminOnly, and its API routes also check a passphrase of their own (the vault holds private notes).
  { id: "knowledge", label: "Knowledge", icon: "BookmarkFilled", status: "live", desc: "Playbooks, research and notes from the vault", adminOnly: true },
  // ownerOnly: the owner's own to-do list, pushed daily from the vault (src/lib/waiting-on-you.ts).
  { id: "waiting", label: "Waiting on you", icon: "Clock", status: "live", desc: "Everything that waits for your answer, in one list", adminOnly: true, ownerOnly: true },
  { id: "spend", label: "Spend", icon: "Dollar", status: "live", desc: "AI + business expenses", adminOnly: true, group: "Money and ads" },
  { id: "marketing", label: "Marketing Efficiency", icon: "Trend", status: "live", desc: "Blended CAC / MER · paid vs revenue", adminOnly: true },
  { id: "mmp", label: "MMP", icon: "Link", status: "live", desc: "In-house AppsFlyer: what it does, what we have, what's left", adminOnly: true },
  // adminOnly: ad spend. Read-only toward Apple Ads.
  { id: "apple-ads", label: "Apple Ads", icon: "Search", status: "live", desc: "Search ads: spend, trials, keywords, the drug-name test", adminOnly: true },
  { id: "aso", label: "App Store", icon: "Star", status: "live", desc: "Search downloads and conversion, ranks vs MeAgain and Shotsy, ratings, ASO plan", adminOnly: true },
  // id kept as "stepdown" so old ?tab=stepdown links still land here.
  { id: "stepdown", label: "Meta Switchback", icon: "Flask", status: "live", desc: "Meta holdout: spend vs plan, cost per extra trial", adminOnly: true },
  { id: "competitor-ads", label: "Competitor ads", icon: "Search", status: "live", desc: "What MeAgain, Shotsy and other GLP-1 apps run on Meta: delivery ranks, breakouts, creators, store pages, hooks", adminOnly: true },
  { id: "creatives", label: "Creatives", icon: "Image", status: "live", desc: "Meta ad performance + qualified CPA", adminOnly: true },
  // adminOnly: ad names, and who bought what plan. No names or answers in it (src/lib/web-quiz/visits.ts).
  { id: "web-quiz", label: "Web quiz", icon: "Layers", status: "live", desc: "Who goes through the web quiz, how long each screen takes and where they leave", adminOnly: true },
  { id: "growth", label: "Growth AI", icon: "Spark", status: "live", desc: "Creative analytics + AI marketing brain", adminOnly: true },
  { id: "trial-emails", label: "Trial Emails", icon: "Send", status: "live", desc: "Day-0 and day-1 trialist emails, half held back", adminOnly: true },
  { id: "plan", label: "April Plan", icon: "Chart", status: "live", desc: "Scorecard, value per trial, clippers, experiments, P&L", adminOnly: true },
  // adminOnly: creator names and their videos. Was "creator-leads" (the Instagram + TikTok database) until
  // Dec 10, 2026; that is now a view of the Creator Pipeline and old links are sent there (src/lib/creator-tabs.ts).
  { id: "creators", label: "Creators", icon: "UserOutline", status: "live", desc: "Videos creators sent you to review, and your paid ads and UGC team", adminOnly: true, group: "Creators" },
  // adminOnly: creator names and emails.
  { id: "creator-pipeline", label: "Creator Pipeline", icon: "Film", status: "live", desc: "Creator calls, applicants, inbox, and the Instagram + TikTok creator database", adminOnly: true },
  { id: "creator-performance", label: "Creator Performance", icon: "Trend", status: "live", desc: "How each creator's videos are doing across Sideshift, Trybe and Kora", adminOnly: true },
  // adminOnly: names of the accounts we post from, and their numbers.
  { id: "organic-pipeline", label: "Organic Pipeline", icon: "Send", status: "live", desc: "Posts you make yourself: drafts going out, where they go, and how they do", adminOnly: true },
  { id: "clippers", label: "Clippers", icon: "Scissors", status: "live", desc: "Rev-share: videos, conversions, payouts", adminOnly: true },
  { id: "content", label: "Content Pipeline", icon: "Sun", status: "live", desc: "Daily 3-persona output", group: "Content" },
  { id: "captions", label: "Caption Library", icon: "Chat", status: "live", desc: "All captions, searchable" },
  { id: "spy", label: "Spy Tool", icon: "Search", status: "live", desc: "What's going viral in GLP-1", adminOnly: true },
  { id: "viral-slideshows", label: "Viral Slideshows", icon: "Film", status: "live", desc: "Collect TikTok slideshow images for analysis", adminOnly: true },
  { id: "our-slideshows", label: "Our Slideshows", icon: "Layers", status: "live", desc: "Text-card decks we generate daily", adminOnly: true },
  { id: "hooks", label: "Hook Analytics", icon: "Music", status: "live", desc: "What's stopping the scroll" },
  { id: "resources", label: "Resources", icon: "Bookmark", status: "live", desc: "Creator toolkit & references" },
  { id: "roadmap", label: "Roadmap", icon: "Grid", status: "live", desc: "What we're building now, next and later", adminOnly: true, group: "Product" },
  { id: "requests", label: "Feature Requests", icon: "Flag", status: "live", desc: "User-submitted product asks", adminOnly: true },
  { id: "experiments", label: "Experiments", icon: "Flask", status: "live", desc: "Every test and shipped change: hypothesis, result, decision", adminOnly: true },
  // adminOnly: conversion rates and revenue shares by plan.
  { id: "app-analytics", label: "App Analytics", icon: "UserOutline", status: "live", desc: "How people use the app, what keeps them and why they cancel", adminOnly: true },
  // adminOnly: samples carry app user ids.
  { id: "errors", label: "Errors", icon: "TriAlert", status: "live", desc: "App crashes and errors, grouped (our own Sentry)", adminOnly: true },
  { id: "image-studio", label: "Image Studio", icon: "Aperture", status: "live", desc: "Generate images + self-hosted MCP for Claude", adminOnly: true },
  { id: "accessory-studio", label: "Accessory Studio", icon: "Star", status: "live", desc: "New fish accessories as lootbox-style SVGs", adminOnly: true },
  { id: "backgrounds", label: "Backgrounds", icon: "Moon", status: "live", desc: "Shop home-screen backgrounds for Sushi", adminOnly: true },
  { id: "integrations", label: "Integrations", icon: "Grid", status: "live", desc: "Connect Meta (Login with Facebook) for the Ads MCP", adminOnly: true },
  // adminOnly: shows who is connected, by email.
  { id: "mcp-connectors", label: "MCP connectors", icon: "Webhook", status: "live", desc: "Let Claude look things up here", adminOnly: true },
  { id: "support", label: "Support Inbox", icon: "Inbox", status: "live", desc: "help@ email + in-app feedback triage", adminOnly: true, group: "Support" },
  { id: "reviews", label: "Store Reviews", icon: "Star", status: "live", desc: "App Store + Google Play reviews that need a reply", adminOnly: true },
  // adminOnly: ad names and spend.
  { id: "comments", label: "Ad comments", icon: "ChatLines", status: "live", desc: "Comments on our Meta ads that need a reply or hiding", adminOnly: true },
];

/** owner: the signed-in person is the owner (see /api/auth/me). Owner-only tabs need it and the admin view. */
export function visibleNavItems(viewAs: DadRole, owner = false): NavItem[] {
  return NAV_ITEMS.filter((n) => canSeeTab(viewAs, n) && (!n.ownerOnly || (owner && viewAs === "admin")));
}

/** Count pill on a nav row or group heading, capped at 99+. */
function CountPill({ n, onDark, title }: { n: number; onDark?: boolean; title?: string }) {
  return (
    <span
      title={title}
      style={{
        minWidth: 20,
        height: 19,
        padding: "0 6px",
        borderRadius: 999,
        // On the selected (dark) row, FilterPill's selected badge treatment.
        background: onDark ? "var(--surface)" : "var(--accent)",
        color: onDark ? "var(--ink)" : "var(--on-accent)",
        font: "650 12px var(--font-ui)",
        fontVariantNumeric: "tabular-nums",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

/** Quiet label above a block of the menu ("Waiting on you"). */
function NavCaption({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "14px 10px 4px", font: "500 12px var(--font-ui)", color: "var(--ink-3)" }}>
      {children}
    </div>
  );
}

/**
 * Group heading in the sidebar: a button that folds its tabs away. A folded
 * group still shows the tab you're on (see itemsToShow in lib/nav-groups).
 */
function NavGroupHeading({
  label,
  expanded,
  controls,
  hiddenBadges,
  onToggle,
}: {
  label: string;
  expanded: boolean;
  controls: string;
  /** count pills on tabs hidden by the fold, summed */
  hiddenBadges: number;
  /** null: the group can't fold (it is the only one visible), so a plain label */
  onToggle: (() => void) | null;
}) {
  if (!onToggle) return <NavCaption>{label}</NavCaption>;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      aria-controls={controls}
      title={expanded ? `Collapse ${label}` : `Expand ${label}`}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        minHeight: 34,
        padding: "0 10px",
        background: "transparent",
        border: "none",
        borderRadius: 10,
        // Capitals in the main ink: a category, not another tab row.
        font: "700 12px var(--font-ui)",
        letterSpacing: "0.07em",
        textTransform: "uppercase",
        color: "var(--ink)",
        textAlign: "left",
        transition: "background 140ms ease",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--neutral-soft)")}
      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
    >
      <span style={{ flex: 1 }}>{label}</span>
      {!expanded && hiddenBadges > 0 && (
        <CountPill n={hiddenBadges} title={`${hiddenBadges} waiting in ${label}`} />
      )}
      <Icons.ChevronDown
        size={14}
        stroke="var(--ink-3)"
        style={{
          transform: expanded ? "none" : "rotate(-90deg)",
          transition: "transform 160ms ease",
          flexShrink: 0,
        }}
      />
    </button>
  );
}

/** "Find a tab": filters the tabs this view can see. Enter opens the first hit. */
function NavSearch({
  query,
  setQuery,
  onSubmit,
}: {
  query: string;
  setQuery: (q: string) => void;
  onSubmit: () => void;
}) {
  const [focused, setFocused] = React.useState(false);
  return (
    <label
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        height: 34,
        padding: "0 10px",
        margin: "0 0 6px",
        borderRadius: 10,
        background: "var(--bg-2)",
        outline: focused ? "2px solid var(--accent)" : "2px solid transparent",
        cursor: "text",
      }}
    >
      <Icons.Search size={15} stroke="var(--ink-3)" />
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onSubmit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            setQuery("");
          }
        }}
        placeholder="Find a tab"
        aria-label="Find a tab"
        autoComplete="off"
        spellCheck={false}
        style={{
          flex: 1,
          minWidth: 0,
          border: "none",
          outline: "none",
          background: "transparent",
          font: "500 13.5px var(--font-ui)",
          color: "var(--ink)",
          padding: 0,
        }}
      />
    </label>
  );
}

/** Logo mark: a flat accent tile with the "d". No gradient, no serif (2026-11-11). */
export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: 10,
        background: "var(--accent)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        font: `700 ${Math.round(size * 0.56)}px var(--font-ui)`,
        color: "var(--on-accent)",
        flexShrink: 0,
      }}
    >
      d
    </div>
  );
}

export function Sidebar({
  current,
  setCurrent,
  onLogout,
  collapsed,
  setCollapsed,
  role,
  viewAs,
  setViewAs,
  badges,
  alerts,
  owner = false,
}: {
  current: DashId;
  setCurrent: (id: DashId) => void;
  onLogout: () => void;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  role: DadRole;
  viewAs: DadRole;
  setViewAs: (v: DadRole) => void;
  /** optional per-tab count pills (e.g. unread support threads) */
  badges?: Partial<Record<DashId, number>>;
  /**
   * Tabs that need action now (e.g. a support thread unanswered >24h). They
   * get a red "!" and lead the "Waiting on you" block until cleared.
   */
  alerts?: Partial<Record<DashId, boolean>>;
  /** The owner is signed in: shows the owner-only tabs. */
  owner?: boolean;
}) {
  const w = collapsed ? 76 : 236;
  const visible = visibleNavItems(viewAs, owner);
  const [query, setQuery] = React.useState("");
  const searching = !collapsed && query.trim() !== "";
  const results = searching ? searchNavItems(visible, query) : [];
  const waiting = waitingNavItems(visible, badges, alerts);
  // Ungrouped tabs (Overview, Knowledge) come back as the UNGROUPED bucket.
  const groups = groupNavItems(visible, NAV_ITEMS);
  const top = groups.find((g) => g.group === UNGROUPED)?.items ?? [];
  const named = groups.filter((g) => g.group !== UNGROUPED);
  const { open, toggle } = useNavOpenGroups();
  const go = (id: DashId) => {
    setCurrent(id);
    setQuery("");
  };
  const renderItem = (item: NavItem) => {
    const active = current === item.id;
    const IconComp = Icons[item.icon];
    const count = badges?.[item.id] ?? 0;
    return (
        <button
        key={item.id}
          onClick={() => go(item.id)}
          title={collapsed ? item.label : undefined}
          aria-current={active ? "page" : undefined}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            minHeight: collapsed ? undefined : 32,
            padding: collapsed ? "9px" : "6px 10px",
            justifyContent: collapsed ? "center" : "flex-start",
            // Selected: a filled dark pill, as FilterPill's selected state.
            background: active ? "var(--ink)" : "transparent",
            border: "none",
            borderRadius: 10,
            fontFamily: "var(--font-ui)",
            fontSize: 13.5,
            fontWeight: active ? 650 : 500,
            color: active ? "var(--bg)" : "var(--ink-2)",
            textAlign: "left",
            transition: "background 140ms ease, color 140ms ease",
            position: "relative",
          }}
          onMouseEnter={(e) => {
            if (!active)
              e.currentTarget.style.background = "var(--neutral-soft)";
          }}
          onMouseLeave={(e) => {
            if (!active)
              e.currentTarget.style.background = "transparent";
          }}
        >
          <IconComp
            size={16}
            stroke={active ? "var(--bg)" : "var(--ink-3)"}
          />
          {!collapsed && (
            <>
              <span
                style={{
                  flex: 1,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {item.label}
              </span>
              {alerts?.[item.id] && (
                <span
                  aria-label="Needs attention"
                  title={item.id === "comments" ? "The last daily check failed or is over 36 hours old" : "A thread has gone more than 24h without a reply"}
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 999,
                    background: "var(--danger)",
                    color: "var(--on-solid)",
                    font: "800 12px var(--font-ui)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  !
                </span>
              )}
              {count > 0 && <CountPill n={count} onDark={active} />}
              {item.status === "soon" && (
                <span
                  style={{
                    font: "500 12px var(--font-ui)",
                    color: active ? "var(--bg)" : "var(--ink-3)",
                  }}
                >
                  Soon
                </span>
              )}
            </>
          )}
          {collapsed && (alerts?.[item.id] || count > 0) && (
            <span
              style={{
                position: "absolute",
                top: 6,
                right: 6,
                width: 8,
                height: 8,
                borderRadius: "50%",
                background: alerts?.[item.id] ? "var(--danger)" : "var(--accent)",
              }}
            />
          )}
          {collapsed && item.status === "soon" && (
            <span
              style={{
                position: "absolute",
                top: 6,
                right: 6,
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: "var(--ink-4)",
              }}
            />
          )}
        </button>
    );
  };
  const column = { display: "flex", flexDirection: "column", gap: 2 } as const;

  return (
    <aside
      style={{
        width: w,
        minWidth: w,
        height: "100vh",
        position: "sticky",
        top: 0,
        background: "var(--bg)",
        borderRight: "1px solid var(--line)",
        display: "flex",
        flexDirection: "column",
        padding: "20px 12px 16px",
        transition:
          "width 240ms cubic-bezier(.4,0,.2,1), min-width 240ms cubic-bezier(.4,0,.2,1)",
        zIndex: 10,
        overflowY: "auto",
      }}
    >
      {/* Brand */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: collapsed ? "0 0 16px" : "0 10px 14px",
          justifyContent: collapsed ? "center" : "flex-start",
          cursor: "pointer",
        }}
        onClick={() => {
          setQuery("");
          setCollapsed(!collapsed);
        }}
      >
        <LogoMark />
        {!collapsed && (
          <div style={{ overflow: "hidden" }}>
            <div
              style={{
                font: "650 15px var(--font-ui)",
                color: "var(--ink)",
                whiteSpace: "nowrap",
              }}
            >
              DreamMe
            </div>
            <div
              style={{
                font: "500 12px var(--font-ui)",
                color: "var(--ink-3)",
              }}
            >
              Internal
            </div>
          </div>
        )}
      </div>

      {!collapsed && (
        <NavSearch
          query={query}
          setQuery={setQuery}
          onSubmit={() => {
            if (results[0]) go(results[0].id);
          }}
        />
      )}

      <nav style={{ ...column, flex: 1 }}>
        {collapsed ? (
          // The 76px icon rail has no headings or Waiting block: every tab
          // once, alerted ones first so a red dot is never scrolled away.
          [...visible.filter((n) => alerts?.[n.id]), ...visible.filter((n) => !alerts?.[n.id])].map(renderItem)
        ) : searching ? (
          results.length > 0 ? (
            <div style={column}>{results.map(renderItem)}</div>
          ) : (
            <div style={{ padding: "8px 10px", font: "500 13px var(--font-ui)", color: "var(--ink-3)" }}>
              No tab called that
            </div>
          )
        ) : (
          <>
            {top.length > 0 && <div style={column}>{top.map(renderItem)}</div>}
            {waiting.length > 0 && (
              <>
                <NavCaption>Waiting on you</NavCaption>
                <div style={column}>{waiting.map(renderItem)}</div>
              </>
            )}
            {named.map(({ group, items }) => {
              const folded = viewAs !== "manager" && isGroupFolded(group, open, named.length);
              const shown = itemsToShow(items, folded, current);
              const hiddenBadges = folded
                ? items
                    .filter((i) => i.id !== current)
                    .reduce((n, i) => n + (badges?.[i.id] ?? 0), 0)
                : 0;
              const listId = `nav-group-${groupSlug(group)}`;
              return (
                <div
                  key={group}
                  style={{ ...column, marginTop: 4, paddingTop: 4, borderTop: "1px solid var(--line)" }}
                >
                  <NavGroupHeading
                    label={group}
                    expanded={!folded}
                    controls={listId}
                    hiddenBadges={hiddenBadges}
                    onToggle={named.length > 1 ? () => toggle(group) : null}
                  />
                  <div
                    id={listId}
                    style={{
                      ...column,
                      marginLeft: 15,
                      paddingLeft: 5,
                      borderLeft: shown.length > 0 ? "1px solid var(--line-2)" : "none",
                      marginBottom: shown.length > 0 ? 4 : 0,
                    }}
                  >
                    {shown.map(renderItem)}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </nav>

      <div
        style={{
          marginTop: "auto",
          padding: collapsed ? "14px 0 0" : "14px 4px 0",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        {role === "admin" && (
          <>
            {!collapsed ? (
              <div
                style={{
                  display: "flex",
                  background: "var(--bg-2)",
                  borderRadius: 10,
                  padding: 3,
                  gap: 2,
                }}
                title="Switch between admin and regular-user view"
              >
                <ViewToggleButton
                  label="Admin"
                  active={viewAs === "admin"}
                  onClick={() => setViewAs("admin")}
                />
                <ViewToggleButton
                  label="User"
                  active={viewAs === "user"}
                  onClick={() => setViewAs("user")}
                />
              </div>
            ) : (
              <button
                onClick={() =>
                  setViewAs(viewAs === "admin" ? "user" : "admin")
                }
                title={`View: ${viewAs}. Click to toggle.`}
                style={{
                  width: "100%",
                  padding: "7px 0",
                  background: "var(--bg-2)",
                  border: "none",
                  borderRadius: 10,
                  font: "650 12px var(--font-ui)",
                  color: "var(--ink)",
                  cursor: "pointer",
                }}
              >
                {viewAs === "admin" ? "A" : "U"}
              </button>
            )}
          </>
        )}
        <button
          onClick={onLogout}
          title={collapsed ? "Sign out" : undefined}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: collapsed ? "6px 0" : "2px 8px",
            justifyContent: collapsed ? "center" : "flex-start",
            width: "100%",
            background: "transparent",
            border: "none",
            font: "500 13px var(--font-ui)",
            color: "var(--ink-3)",
            textAlign: "left",
            cursor: "pointer",
            transition: "color 140ms ease",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "var(--ink-2)")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "var(--ink-3)")}
        >
          <Icons.SignOut size={15} />
          {!collapsed && "Sign out"}
        </button>
      </div>
    </aside>
  );
}

function ViewToggleButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        flex: 1,
        textAlign: "center",
        padding: "5px 0",
        border: "none",
        borderRadius: 8,
        background: active ? "var(--surface)" : "transparent",
        boxShadow: active ? "var(--shadow-xs)" : "none",
        font: `${active ? 650 : 500} 12px var(--font-ui)`,
        color: active ? "var(--ink)" : "var(--ink-3)",
        cursor: "pointer",
        transition: "background 140ms ease, color 140ms ease",
      }}
      onMouseEnter={(e) => {
        if (!active) e.currentTarget.style.color = "var(--ink-2)";
      }}
      onMouseLeave={(e) => {
        if (!active) e.currentTarget.style.color = "var(--ink-3)";
      }}
    >
      {label}
    </button>
  );
}

const SHOW_EYEBROW = false;

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  tint,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  /** deprecated — Porcelain has no background aura; kept for call-site compat */
  tint?: string;
}) {
  void tint;
  const isMobile = useIsMobile();
  return (
    <div style={{ marginBottom: isMobile ? 20 : 26 }}>
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: isMobile ? 12 : 24,
          flexWrap: "wrap",
        }}
      >
        <div style={{ minWidth: 0, flex: isMobile ? "1 1 100%" : undefined }}>
          {/* No small label above a page title (design checklist, 2026-11-11);
              the prop stays so the 27 callers don't have to change. */}
          {SHOW_EYEBROW && eyebrow && (
            <div
              style={{
                font: "500 12px var(--font-ui)",
                color: "var(--ink-3)",
              }}
            >
              {eyebrow}
            </div>
          )}
          <h1
            style={{
              font: `700 ${isMobile ? 28 : 38}px/1.08 var(--font-display)`,
              margin: "7px 0 10px",
              color: "var(--ink)",
            }}
          >
            {title}
          </h1>
          {subtitle && !isMobile && (
            <p
              style={{
                font: "400 14px/1.55 var(--font-ui)",
                color: "var(--ink-2)",
                maxWidth: 600,
                margin: 0,
              }}
            >
              {subtitle}
            </p>
          )}
        </div>
        {actions && (
          <div
            style={{
              display: "flex",
              gap: isMobile ? 8 : 10,
              alignItems: "center",
              flexWrap: "wrap",
              width: isMobile ? "100%" : undefined,
            }}
          >
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}

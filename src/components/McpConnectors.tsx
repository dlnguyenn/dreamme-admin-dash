"use client";

/**
 * MCP connectors tab: connect Claude to the DAD and the vault, see who is connected and what they can
 * read, and look up every other connector we use. Data: /api/mcp-connections. The other connectors are
 * a hand-kept list (src/lib/mcp-directory.ts), so nothing here claims to know whether one is working.
 */

import * as React from "react";
import { NAV_ITEMS, PageHeader, type DashId } from "./Shell";
import { Icons } from "./Icons";
import { Card, ErrorBanner, FilterPill, Segmented, thStyle } from "./porcelain";
import { Button } from "./ui";
import { ConfirmDialog } from "./ConfirmDialog";
import { useIsMobile } from "@/lib/useIsMobile";
import type { ConnectionLevel } from "@/lib/dad-mcp-access";
import { canSeeTab, type DadRole } from "@/lib/dad-roles";
import { lookupGroups } from "@/lib/dad-mcp/groups";
import { ACCESS_LABEL, DIRECTORY, WHERE_LABEL, filterDirectory, type Access, type DirectoryRow } from "@/lib/mcp-directory";

interface AppRow {
  id: string;
  account_email: string;
  client_name: string | null;
  created_at: string;
  last_used_at: string | null;
  level: ConnectionLevel | null;
}
interface KeyRow {
  id: string;
  label: string;
  created_at: string;
  last_used_at: string | null;
}
interface Vault {
  finished_at: string | null;
  files: number;
  readable: number;
  private_files: number;
}
type Part<T> = { data: T; error: null } | { data: null; error: string };
interface Data {
  url: string;
  connections: Part<AppRow[]>;
  keys: Part<KeyRow[]>;
  vault: Part<Vault | null>;
  tools: string[];
  /** The person looking is a campaign manager: only their own connections, and a smaller set of lookups. */
  manager: boolean;
  owner_set: boolean;
  can_disconnect: boolean;
}

interface Connected {
  kind: "app" | "key";
  id: string;
  name: string;
  who: string;
  reads: string;
  blocked: boolean;
  used: string | null;
}

const MIN = 60_000;
const DAY = 86_400_000;
/** The vault is copied on every change and again each Monday, so over 8 days means a copy failed. */
const STALE_MS = 8 * DAY;
/** Connections listed before "Show all", so the card stays level with the one beside it. */
const SHOWN = 5;

const READS: Record<ConnectionLevel, string> = {
  owner: "The whole vault",
  admin: "Vault without private pages",
  manager: "Creators, competitors, ads and our guides",
};

const ago = (iso: string | null, now: number) => {
  if (!iso) return "not used yet";
  const ms = now - Date.parse(iso);
  if (ms < 2 * MIN) return "used just now";
  if (ms < 60 * MIN) return `used ${Math.round(ms / MIN)} min ago`;
  if (ms < DAY) return `used ${Math.round(ms / (60 * MIN))} h ago`;
  const days = Math.round(ms / DAY);
  return days === 1 ? "used yesterday" : `used ${days} days ago`;
};
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const heading: React.CSSProperties = { margin: 0, font: "650 17px/1.3 var(--font-ui)", color: "var(--ink)" };
const strong: React.CSSProperties = { font: "600 14px/1.45 var(--font-ui)", color: "var(--ink)" };
const body: React.CSSProperties = { margin: 0, font: "400 14px/1.5 var(--font-ui)", color: "var(--ink-3)", overflowWrap: "anywhere" };
const warn: React.CSSProperties = { ...body, color: "var(--warning-text)" };
const td: React.CSSProperties = { padding: "11px 16px", font: "400 14px/1.45 var(--font-ui)", color: "var(--ink-3)", borderBottom: "1px solid var(--line)", verticalAlign: "top" };
const mono = "13px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace";
const textButton: React.CSSProperties = { border: 0, background: "none", padding: 0, font: "600 14px/1.45 var(--font-ui)", color: "var(--link)", cursor: "pointer", textAlign: "left" };

export function McpConnectors({ role, onNavigate }: { role: DadRole; onNavigate: (id: DashId) => void }) {
  const isPhone = useIsMobile(760);
  const [data, setData] = React.useState<Data | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const [leaving, setLeaving] = React.useState<Connected | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/mcp-connections", { cache: "no-store" });
      const j = (await res.json().catch(() => null)) as (Data & { ok?: boolean; error?: string }) | null;
      if (!j?.ok) throw new Error(j?.error ?? `The server answered ${res.status}.`);
      setData(j);
      setError(null);
      setNow(Date.now());
    } catch (e) {
      setError(`Couldn't load the connections: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, []);

  // Connecting happens in Claude, so look again when this page comes back into view.
  React.useEffect(() => {
    void load();
    const again = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [load]);

  const disconnect = async () => {
    if (!leaving || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/mcp-connections?kind=${leaving.kind}&id=${encodeURIComponent(leaving.id)}`, { method: "DELETE" });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      // Already gone counts as done: the reload below shows the truth either way.
      if (!j?.ok && res.status !== 404) throw new Error(j?.error ?? `The server answered ${res.status}.`);
      await load();
    } catch (e) {
      setError(`${leaving.name} is still connected: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
      setLeaving(null);
    }
  };

  return (
    <div>
      <PageHeader title="MCP connectors" subtitle={role === "manager" ? "Let Claude look up creators, competitors, ads and our guides" : "Let Claude look things up in the DAD and the vault"} />
      {error && <ErrorBanner>{error}</ErrorBanner>}
      {!data && !error && <p style={{ ...body, padding: "24px 2px" }}>Loading…</p>}
      {data && (
        <div style={{ display: "grid", gridTemplateColumns: isPhone ? "minmax(0, 1fr)" : "minmax(0, 1fr) minmax(0, 1fr)", gap: 16, alignItems: "stretch" }}>
          <Connect url={data.url} isPhone={isPhone} />
          <ConnectedList data={data} now={now} isPhone={isPhone} onDisconnect={setLeaving} />
        </div>
      )}
      {data && <Lookups data={data} now={now} isPhone={isPhone} />}
      <Directory isPhone={isPhone} role={role} onNavigate={onNavigate} />
      {leaving && (
        <ConfirmDialog
          title={`Disconnect ${leaving.name}?`}
          message={
            leaving.kind === "key"
              ? "Claude on that computer stops reading the DAD within 30 seconds. To undo it, that computer needs a new key."
              : `It stops reading the DAD within 30 seconds. ${role === "manager" ? "You" : leaving.who} can connect it again from Claude.`
          }
          confirmLabel="Disconnect"
          busyLabel="Disconnecting…"
          destructive
          busy={busy}
          onConfirm={() => void disconnect()}
          onCancel={() => !busy && setLeaving(null)}
        />
      )}
    </div>
  );
}

function Connect({ url, isPhone }: { url: string; isPhone: boolean }) {
  const [app, setApp] = React.useState<"claude" | "code">("claude");
  const [copied, setCopied] = React.useState(false);
  const field = React.useRef<HTMLInputElement>(null);
  const text = app === "claude" ? url : `claude mcp add --transport http dad --scope user ${url}`;

  React.useEffect(() => setCopied(false), [app]);
  React.useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      field.current?.select(); // no clipboard access: leave it selected for Ctrl+C
    }
  };

  const steps =
    app === "claude"
      ? [
          <>
            In Claude, open{" "}
            <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer" style={{ color: "var(--link)", fontWeight: 600 }}>
              Connectors
            </a>
            , then Add and Add custom connector.
          </>,
          <>Paste the link. If it asks how to sign in, pick OAuth and Automatic registration.</>,
          <>Sign in with your DreamMe Google account and press Connect.</>,
        ]
      : [<>Paste the command into a terminal.</>, <>In Claude Code, type /mcp and pick dad.</>, <>Sign in with your DreamMe Google account and press Connect.</>];

  return (
    <Card pad="20px">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        <h2 style={heading}>Connect Claude</h2>
        <Segmented size="sm" value={app} onChange={(v) => setApp(v as "claude" | "code")} options={[{ value: "claude", label: "Claude" }, { value: "code", label: "Claude Code" }]} />
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input
          ref={field}
          readOnly
          value={text}
          aria-label={app === "claude" ? "Connector link" : "Command for Claude Code"}
          onFocus={(e) => e.currentTarget.select()}
          style={{ flex: "1 1 220px", minWidth: 0, height: 44, padding: "0 12px", borderRadius: 10, border: "1px solid var(--line-2)", background: "var(--surface-2)", color: "var(--ink)", font: mono, textOverflow: "ellipsis" }}
        />
        <Button variant="primary" onClick={() => void copy()} icon={copied ? <Icons.Check /> : <Icons.Copy />} style={{ flex: isPhone ? "1 1 100%" : "none", height: 44, minWidth: 132, justifyContent: "center" }}>
          {copied ? "Copied" : app === "claude" ? "Copy link" : "Copy command"}
        </Button>
      </div>
      <ol style={{ margin: "16px 0 0", padding: "0 0 0 20px", display: "grid", gap: 8 }}>
        {steps.map((s, i) => (
          <li key={i} style={{ ...body, color: "var(--ink-2)" }}>
            {s}
          </li>
        ))}
      </ol>
      <p style={{ ...body, marginTop: 16 }}>Claude can read and search. It can&apos;t change anything here.</p>
    </Card>
  );
}

function ConnectedList({ data, now, isPhone, onDisconnect }: { data: Data; now: number; isPhone: boolean; onDisconnect: (c: Connected) => void }) {
  const [all, setAll] = React.useState(false);
  const rows: Connected[] = [
    ...(data.connections.data ?? []).map((c) => ({
      kind: "app" as const,
      id: c.id,
      name: c.client_name || "Claude",
      who: c.account_email,
      reads: c.level ? READS[c.level] : "No access: this account was taken off the list",
      blocked: !c.level,
      used: c.last_used_at,
    })),
    ...(data.keys.data ?? []).map((k) => ({ kind: "key" as const, id: k.id, name: k.label, who: "Computer key", reads: "Vault without private pages", blocked: false, used: k.last_used_at })),
  ].sort((a, b) => (b.used ?? "").localeCompare(a.used ?? ""));
  const failed = data.connections.error || data.keys.error;
  return (
    <Card pad="20px">
      <h2 style={{ ...heading, marginBottom: 16, minHeight: 32, display: "flex", alignItems: "center" }}>Connected</h2>
      {failed && <p style={{ ...warn, marginBottom: 12 }}>Some connections couldn&apos;t be loaded, so this list may be short.</p>}
      {!rows.length && !failed && <p style={body}>Nothing is connected yet. Copy the link to add Claude.</p>}
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 16 }}>
        {(all ? rows : rows.slice(0, SHOWN)).map((r) => (
          <li key={`${r.kind}-${r.id}`} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={body}>
                <span style={{ ...strong, marginRight: 8 }}>{r.name}</span> {ago(r.used, now)}
              </div>
              <div style={r.blocked ? warn : body}>
                {!data.manager && (
                  <>
                    {r.who}
                    {isPhone ? <br /> : ". "}
                  </>
                )}
                {r.reads}
              </div>
            </div>
            {data.can_disconnect && (
              <Button variant="ghost" onClick={() => onDisconnect(r)} title={`Disconnect ${r.name}`} style={{ minHeight: 44, marginTop: -8, marginRight: -10 }}>
                Disconnect
              </Button>
            )}
          </li>
        ))}
      </ul>
      {rows.length > SHOWN && (
        <button type="button" style={{ ...textButton, marginTop: 16, minHeight: 24 }} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
      {rows.some((r) => r.kind === "key") && <p style={{ ...body, marginTop: 16 }}>A computer key never reads private pages. The owner can, by connecting with the link.</p>}
      {!data.owner_set && <p style={{ ...warn, marginTop: 16 }}>Private pages are off for everyone until DAD_OWNER_EMAILS is set in Vercel.</p>}
    </Card>
  );
}

function vaultLine(v: Data["vault"], now: number, manager: boolean): { text: string; bad: boolean } {
  if (v.error !== null) return { text: "Couldn't check the vault copy. Vault searches may not work right now.", bad: true };
  if (manager && !v.data?.finished_at) return { text: "Our guides haven't been copied here yet, so Claude can't read them. Everything else works.", bad: true };
  if (!v.data?.finished_at) return { text: "The full vault hasn't been copied here yet. Until then Claude finds wiki pages only, without the private ones.", bad: true };
  const { files, readable, private_files, finished_at } = v.data;
  const n = (x: number) => x.toLocaleString("en-US");
  if (manager) return { text: `${n(files)} guides from the vault, copied ${when(finished_at)}. Confidential parts are cut, and Claude says where.`, bad: false };
  const line = `${n(files)} files, ${n(private_files)} of them private. Claude can read the text of ${n(readable)}; the rest are mostly pictures and video. Copied ${when(finished_at)}.`;
  return now - Date.parse(finished_at) > STALE_MS ? { text: `${line} That is over a week old, so a copy may have failed.`, bad: true } : { text: line, bad: false };
}

function Lookups({ data, now, isPhone }: { data: Data; now: number; isPhone: boolean }) {
  const vault = vaultLine(data.vault, now, data.manager);
  return (
    <section style={{ marginTop: 32 }}>
      <h2 style={{ ...heading, marginBottom: 12 }}>What Claude can look up</h2>
      <Card pad="20px">
        <div style={{ display: "grid", gridTemplateColumns: isPhone ? "minmax(0, 1fr)" : "repeat(3, minmax(0, 1fr))", gap: "24px 32px" }}>
          {lookupGroups(data.tools, data.manager).map((g) => (
            <div key={g.title}>
              <h3 style={{ ...strong, margin: "0 0 2px" }}>{g.title}</h3>
              <p style={body}>{g.covers}</p>
              {g.ask && <p style={{ ...body, color: "var(--ink-2)", marginTop: 6 }}>&ldquo;{g.ask}&rdquo;</p>}
            </div>
          ))}
        </div>
        <p style={{ ...(vault.bad ? warn : body), marginTop: 24 }}>{vault.text}</p>
      </Card>
    </section>
  );
}

const FILTERS: (Access | "all")[] = ["all", "read", "change", "act"];

function Directory({ isPhone, role, onNavigate }: { isPhone: boolean; role: DadRole; onNavigate: (id: DashId) => void }) {
  const [q, setQ] = React.useState("");
  const [access, setAccess] = React.useState<Access | "all">("all");
  const rows = filterDirectory(DIRECTORY, q, access);
  const opens = (tab: DashId) => NAV_ITEMS.some((d) => d.id === tab && canSeeTab(role, d));
  const name = (r: DirectoryRow) =>
    r.tab && opens(r.tab) ? (
      <button type="button" onClick={() => onNavigate(r.tab!)} style={textButton}>
        {r.name}
      </button>
    ) : (
      <span style={strong}>{r.name}</span>
    );
  return (
    <section style={{ marginTop: 32 }}>
      <h2 style={{ ...heading, marginBottom: 2 }}>Our other connectors</h2>
      <p style={{ ...body, marginBottom: 14 }}>We keep this list by hand. The DAD can&apos;t see whether each one is signed in.</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search connectors"
          aria-label="Search connectors"
          style={{ flex: isPhone ? "1 1 100%" : "0 1 260px", height: isPhone ? 44 : 34, padding: "0 12px", borderRadius: 10, border: "1px solid var(--line-2)", background: "var(--surface)", color: "var(--ink)", font: `400 ${isPhone ? 16 : 14}px var(--font-ui)` }}
        />
        {FILTERS.map((f) => (
          <FilterPill key={f} label={f === "all" ? "All" : ACCESS_LABEL[f]} selected={access === f} onClick={() => setAccess(f)} />
        ))}
      </div>
      <Card pad={isPhone ? "20px" : "4px 4px 0"}>
        {!rows.length ? (
          <div style={{ padding: isPhone ? 0 : 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
            <p style={body}>No connector matches that.</p>
            <button type="button" style={textButton} onClick={() => { setQ(""); setAccess("all"); }}>
              Show all
            </button>
          </div>
        ) : isPhone ? (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 18 }}>
            {rows.map((r) => (
              <li key={r.name}>
                {name(r)}
                <div style={body}>{r.use}</div>
                <div style={body}>
                  {ACCESS_LABEL[r.access]}. {WHERE_LABEL[r.where]}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {["Connector", "What it's for", "Area", "What it can do", "Set up in"].map((h) => (
                  <th key={h} scope="col" style={thStyle("left")}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const cell = i === rows.length - 1 ? { ...td, borderBottom: "none" } : td;
                return (
                  <tr key={r.name}>
                    <td style={cell}>{name(r)}</td>
                    <td style={cell}>{r.use}</td>
                    <td style={{ ...cell, whiteSpace: "nowrap" }}>{r.area}</td>
                    <td style={{ ...cell, color: "var(--ink-2)", whiteSpace: "nowrap" }}>{ACCESS_LABEL[r.access]}</td>
                    <td style={cell}>{WHERE_LABEL[r.where]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </section>
  );
}

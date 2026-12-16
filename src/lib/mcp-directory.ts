/**
 * The other connectors we use with Claude, kept by hand: the DAD can't see whether one is signed in.
 * This repo is public, so a row is a product name and what it is for. Never an id, email or path.
 */
import type { DashId } from "@/components/Shell";

export type Access = "read" | "change" | "act";
export type Where = "account" | "computer" | "both";

export interface DirectoryRow {
  name: string;
  use: string;
  area: string;
  access: Access;
  where: Where;
  /** The DAD tab that sets this one up. */
  tab?: DashId;
}

export const ACCESS_LABEL: Record<Access, string> = {
  read: "Read only",
  change: "Can make changes",
  act: "Can send, post or spend",
};
export const WHERE_LABEL: Record<Where, string> = {
  account: "Claude account",
  computer: "Dan's computer",
  both: "Claude account and computer",
};

const row = (area: string, name: string, use: string, access: Access, where: Where = "account", tab?: DashId): DirectoryRow => ({ area, name, use, access, where, ...(tab ? { tab } : {}) });

export const DIRECTORY: DirectoryRow[] = [
  row("Ads", "DreamMe Ads", "Read and manage our Meta ads", "act", "computer", "integrations"),
  row("Ads", "Facebook Ad Library", "See any brand's live Meta ads", "read", "computer"),
  row("Ads", "Foreplay", "Saved ads, competitor ads and ad reports", "read"),
  row("Ads", "Singular", "Where installs and trials came from", "read"),
  row("Creators", "JoinBrands", "Creator jobs, chats and content", "act"),
  row("Creators", "Kora", "Creator ads, videos, chats and bonuses", "act"),
  row("Creators", "SideShift", "Creator campaigns, contracts and payouts", "act"),
  row("Creators", "Trybe", "Creator videos, messages and ad launches", "act"),
  row("Content", "Doublespeed", "Make and post slideshows and videos", "act"),
  row("Content", "Higgsfield", "Make images, video and audio", "act"),
  row("Content", "HumanPost", "Schedule and publish organic posts", "act"),
  row("Content", "Image Studio", "Make images with our own server", "act", "account", "image-studio"),
  row("Content", "Pamba", "Make and post avatar videos", "act"),
  row("Content", "VolumeReel", "Find and download reaction clips", "read", "computer"),
  row("Research", "App Store Tracker", "App rankings, reviews, paywalls and revenue estimates", "change", "computer"),
  row("Research", "Appllama", "Screens and flows from top iPhone apps", "read"),
  row("Research", "Growth Gems", "Expert advice on growing apps", "read"),
  row("Research", "GrowthMentor", "Past mentor calls, and booking new ones", "act", "computer"),
  row("Research", "Lightreel", "Ask questions about TikTok, Instagram and Meta ads", "read", "computer"),
  row("Research", "SpyTok", "TikTok formats that worked for other apps", "read"),
  row("App and data", "App Store Connect", "App versions, testers and store reports", "change", "computer"),
  row("App and data", "Mixpanel", "App events, reports and dashboards", "change"),
  row("App and data", "RevenueCat", "Subscriptions, offers and revenue charts", "read"),
  row("App and data", "Supabase", "Our databases", "change"),
  row("Design", "Blender", "3D scenes and renders", "change", "computer"),
  row("Design", "Figma", "Read designs", "change", "computer"),
  row("Design", "Miro", "Boards and diagrams", "change"),
  row("Design", "Rive", "App animations", "change", "computer"),
  row("Everyday work", "Calendly", "Booking links and meetings", "act"),
  row("Everyday work", "Gmail", "Read, draft and send email", "act", "both"),
  row("Everyday work", "GoDaddy", "Check which web addresses are free", "read"),
  row("Everyday work", "Google Calendar", "Events and invites", "act"),
  row("Everyday work", "Google Docs, Sheets and Slides", "Read and edit files", "change"),
  row("Everyday work", "Google Drive", "Find, add and share files", "change", "both"),
  row("Everyday work", "n8n", "Build automations", "change", "computer"),
  row("Everyday work", "Obsidian vault", "Read and edit the vault's files directly", "change", "computer"),
  row("Everyday work", "Slack", "Read and send messages", "act"),
  row("Everyday work", "Trello", "Boards and cards", "change"),
];

export const AREAS = [...new Set(DIRECTORY.map((r) => r.area))];

export function filterDirectory(rows: DirectoryRow[], q: string, access: Access | "all"): DirectoryRow[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    const text = `${r.name} ${r.use} ${r.area} ${ACCESS_LABEL[r.access]} ${WHERE_LABEL[r.where]}`.toLowerCase();
    return (access === "all" || r.access === access) && words.every((w) => text.includes(w));
  });
}

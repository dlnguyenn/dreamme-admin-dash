/**
 * Screenshots for the drafting model (Dan, 2026-12-21): a draft asked someone
 * for a screenshot they had already attached, because the model was never told
 * about attachments. In-app feedback screenshots are shown to it. Email
 * attachments are not stored, so for those it only learns that one came in.
 *
 * Every failure here means "draft without the picture", never "no draft".
 */
import type { AttachmentInfo, SupportMessageRow } from "./types";

type WithAttachments = Pick<SupportMessageRow, "direction"> & { attachments?: AttachmentInfo[] | null };

const MAX_IMAGES = 3;
/** The API takes 5 MB per image after base64, which adds a third. */
const MAX_BYTES = 3_500_000;
const FETCH_TIMEOUT_MS = 8_000;

/**
 * Only our own feedback bucket. The links come from rows the app writes, so the
 * server must not fetch whatever address a row happens to hold. Pure, unit-tested.
 */
export function isFeedbackImageUrl(url: string, base = process.env.CONSUMER_SUPABASE_URL ?? ""): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.origin === new URL(base).origin && u.pathname.startsWith("/storage/v1/object/public/feedback-images/");
  } catch {
    return false;
  }
}

/** The type from the bytes: a wrong stored type would make the API refuse the call. Pure, unit-tested. */
export function imageType(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.toString("latin1", 0, 4) === "GIF8") return "image/gif";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** What the transcript says about one message's attachments, or "". Pure, unit-tested. */
export function attachmentNote(m: WithAttachments): string {
  if (m.direction !== "inbound") return "";
  const all = m.attachments ?? [];
  const shots = all.filter((a) => a.url).length;
  const emailed = all.filter((a) => !a.url && a.contentType?.startsWith("image/")).length;
  return [
    shots ? `[They attached ${shots} screenshot(s) in the app.]` : "",
    emailed ? `[This email came with ${emailed} image(s) you can't see. They may only be a signature logo.]` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function load(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    const type = imageType(bytes);
    if (!type || bytes.length > MAX_BYTES) return null;
    return { type: "image", source: { type: "base64", media_type: type, data: bytes.toString("base64") } };
  } catch {
    return null;
  }
}

/** The newest in-app screenshots, oldest first, as image blocks for callClaude. */
export async function screenshotBlocks(messages: WithAttachments[]): Promise<Record<string, unknown>[]> {
  const urls = messages
    .filter((m) => m.direction === "inbound")
    .flatMap((m) => m.attachments ?? [])
    .map((a) => a.url)
    .filter((u): u is string => !!u && isFeedbackImageUrl(u))
    .slice(-MAX_IMAGES);
  return (await Promise.all(urls.map(load))).filter((b) => b !== null);
}

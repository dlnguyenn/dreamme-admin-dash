import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Block = { type: string; text?: string };
const model = vi.hoisted(() => ({ calls: [] as { system: string; content: { type: string; text?: string }[] }[], draft: "", queue: [] as object[] }));
vi.mock("@/lib/anthropic", () => ({
  anthropicConfigured: () => true,
  callClaude: async (p: { system?: string; content: Block[] }) => {
    model.calls.push({ system: p.system ?? "", content: p.content });
    if (model.queue.length) return JSON.stringify(model.queue.shift());
    return JSON.stringify({ classification: "question", summary: "s", drafts: [model.draft, model.draft] });
  },
  firstJson: (raw: string) => JSON.parse(raw),
}));

import { aiTells } from "@/lib/support/humanize";
import { attachmentNote, imageType, isFeedbackImageUrl } from "@/lib/support/screenshots";
import { appStepsGuidance, ATTACHMENT_GUIDANCE, cleanDraft, DELETE_ACCOUNT_GUIDANCE, reopensMoney, triageThread } from "@/lib/support/triage";
import type { UserContext } from "@/lib/support/types";

const SIGNOFF = "Dan, co-founder of DreamMe";
const BASE = "https://example.supabase.co";
const SHOT = `${BASE}/storage/v1/object/public/feedback-images/u1/1.jpg`;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);

const run = (attachments: object[] | null, platform?: string) =>
  triageThread({
    subject: "Help", fromEmail: "jo@example.com", fromName: "Jo", source: "feedback", userContext: null, platform,
    messages: [{ direction: "inbound", body_text: "See my picture", body_html: null, sent_at: "2026-12-01T00:00:00Z", attachments }],
  });

beforeEach(() => {
  model.calls = [];
  model.queue = [];
  model.draft = `Hi Jo! All set.\n\n${SIGNOFF}`;
  vi.stubEnv("CONSUMER_SUPABASE_URL", BASE);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("screenshots reach the drafting model", () => {
  it("shows an in-app screenshot and says one was attached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JPEG)));
    await run([{ url: SHOT }]);
    const [first, last] = model.calls[0].content;
    expect(first).toMatchObject({ type: "image", source: { media_type: "image/jpeg", data: JPEG.toString("base64") } });
    expect(last.text).toContain("They attached 1 screenshot(s)");
    expect(model.calls[0].system).toContain(ATTACHMENT_GUIDANCE);
  });

  it("still drafts when the picture can't be used", async () => {
    const bad = [async () => { throw new Error("down"); }, async () => new Response("no", { status: 404 }), async () => new Response("<html>not a picture</html>")];
    for (const f of bad) {
      model.calls = [];
      vi.stubGlobal("fetch", vi.fn(f));
      expect((await run([{ url: SHOT }])).drafts).toHaveLength(2);
      expect(model.calls[0].content).toHaveLength(1);
      expect(model.calls[0].content[0].text).toContain("They attached 1 screenshot(s)");
    }
  });

  it("never fetches an address outside our feedback bucket", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    for (const url of ["http://169.254.169.254/latest", "https://evil.example/storage/v1/object/public/feedback-images/a.jpg", `${BASE}/storage/v1/object/public/feedback-images/../private/a.jpg`, `${BASE}/rest/v1/profiles`]) {
      expect(isFeedbackImageUrl(url)).toBe(false);
      await run([{ url }]);
    }
    expect(f).not.toHaveBeenCalled();
    expect(isFeedbackImageUrl(SHOT)).toBe(true);
    expect(isFeedbackImageUrl(SHOT, "")).toBe(false);
  });

  it("only mentions emailed images, and says nothing without attachments", () => {
    expect(attachmentNote({ direction: "inbound", attachments: [{ contentType: "image/png" }] })).toContain("you can't see");
    expect(attachmentNote({ direction: "inbound", attachments: [{ contentType: "text/calendar" }] })).toBe("");
    expect(attachmentNote({ direction: "inbound", attachments: null })).toBe("");
    expect(attachmentNote({ direction: "outbound", attachments: [{ url: SHOT }] })).toBe("");
    expect(imageType(Buffer.from("hello there, not an image"))).toBeNull();
  });
});

describe("steps in the app", () => {
  it("gives only the steps it was told, and the iPhone ones not to Android", async () => {
    expect(appStepsGuidance("ios")).toContain("Per-App Settings");
    expect(appStepsGuidance(null)).toContain("Per-App Settings");
    expect(appStepsGuidance("android")).not.toContain("Per-App Settings");
    expect(appStepsGuidance("android")).toContain("never guess a button");
    await run(null, "android");
    expect(model.calls[0].system).toContain(appStepsGuidance("android"));
  });
});

describe("weights before joining (2026-12-29)", () => {
  it("knows the starting weight fix and that past days can be logged, on both phones", async () => {
    for (const p of ["ios", "android", null] as const) {
      const g = appStepsGuidance(p);
      expect(g).toContain("Change Starting Weight to what they weighed when they started");
      expect(g).toContain("Logging a weight for a past day works");
      expect(g).toContain("tap Keep it. (Only someone who typed the wrong weight");
      expect(g.indexOf("counted from Starting Weight")).toBeLessThan(g.indexOf("Logging a weight for a past day"));
    }
  });
  it("may not claim the app can't do something, or ask for what is already saved", async () => {
    await run(null);
    const { system } = model.calls[0];
    expect(system).toContain("Never say the app doesn't have something");
    expect(system).toContain("Never ask for something already saved in their account");
    expect(system).not.toContain("Could you send me your starting weight");
  });
});

describe("ideas, app facts and deletions (Dan, 2026-12-22)", () => {
  it("answers an idea with we'll see, never noted", async () => {
    await run(null);
    expect(model.calls[0].system).toContain("we'll see if we can make this work!");
    expect(model.calls[0].system).not.toContain("say he'll think about it");
    expect(aiTells("Love it, I've noted the idea")).toHaveLength(1);
    expect(aiTells("We'll see if we can make this work!")).toHaveLength(0);
  });
  it("tells Android nothing about carbs and fat yet", () => {
    expect(appStepsGuidance("ios")).toContain("Show carbs and fat");
    expect(appStepsGuidance(null)).toContain("say it's on iPhone");
    expect(appStepsGuidance("android")).not.toContain("Show carbs and fat");
    expect(appStepsGuidance("android")).toContain("Doctor Visit Report");
  });
  it("gives the deletion steps only when no account matched", async () => {
    await run(null);
    expect(model.calls[0].system).toContain(DELETE_ACCOUNT_GUIDANCE);
    model.calls = [];
    await triageThread({
      subject: "Help", fromEmail: "jo@example.com", fromName: "Jo", source: "email",
      userContext: { name: "Jo", email: "jo@example.com", subscriptions: [], totalSpentUsd: 0 } as unknown as UserContext,
      messages: [{ direction: "inbound", body_text: "Delete my account", body_html: null, sent_at: "2026-12-01T00:00:00Z" }],
    });
    expect(model.calls[0].system).not.toContain(DELETE_ACCOUNT_GUIDANCE);
  });
});

describe("one signature", () => {
  it("replaces Dan's own sign-off instead of signing twice", () => {
    for (const sign of ["Dan", "Dan\nDreamMe Co-founder", "Dan,\nco-founder of DreamMe"]) {
      expect(cleanDraft(`Hi Jo! Enjoy the year.\n\n${sign}`)).toBe(`Hi Jo! Enjoy the year.\n\n${SIGNOFF}`);
    }
  });
  it("keeps a last line that only mentions Dan", () => {
    expect(cleanDraft("Hi Jo!\n\nAsk for Dan")).toBe(`Hi Jo!\n\nAsk for Dan\n\n${SIGNOFF}`);
  });
});

describe("someone lets it go", () => {
  const thread = [
    { direction: "inbound" as const, body_text: "I paid more than I expected", body_html: null, sent_at: "2026-12-01T00:00:00Z" },
    { direction: "outbound" as const, body_text: "Hi Jo, I can send you $5. PayPal or Venmo?", body_html: null, sent_at: "2026-12-02T00:00:00Z" },
    { direction: "inbound" as const, body_text: "It's fine, I was just surprised", body_html: null, sent_at: "2026-12-03T00:00:00Z" },
  ];
  const go = () => triageThread({ subject: "Hi", fromEmail: "jo@example.com", fromName: "Jo", source: "email", userContext: null, messages: thread });
  const pushy = { classification: "other", let_it_go: true, drafts: ["Hi Jo! The $5 still stands, just send your Venmo.", "Hi Jo! Want the refund?"] };
  const kind = `Hi Jo, totally get it! Thanks for being so nice about it.\n\n${SIGNOFF}`;

  it("writes the drafts again when they bring the money back up", async () => {
    model.queue = [pushy, { drafts: [kind, kind] }, { drafts: [kind, kind] }];
    expect((await go()).drafts).toEqual([kind, kind]);
    expect(model.calls[1].content[0].text).toContain("They have let this go");
    expect(model.calls[2].system).toContain("This is a follow-up in a conversation");
    expect(model.calls[2].system).not.toContain("Dan wants it in every reply");
  });
  it("asks once only, and leaves a real money question alone", async () => {
    model.queue = [pushy, pushy, {}];
    expect((await go()).drafts).toHaveLength(2);
    expect(model.calls).toHaveLength(3);
    model.calls = [];
    model.queue = [{ ...pushy, let_it_go: false }, {}];
    await go();
    expect(model.calls).toHaveLength(2);
  });
  it("knows what counts as bringing it up", () => {
    expect(reopensMoney("I'll send the $26 over")).toBe(true);
    expect(reopensMoney("Reply with your PayPal")).toBe(true);
    expect(reopensMoney(kind)).toBe(false);
  });
  it("treats a double hyphen as a dash", () => {
    expect(cleanDraft("Hi Jo! It's saved -- all of it.")).toContain("It's saved, all of it.");
  });
});

describe("form lines", () => {
  it("flags thanks for being understanding", () => {
    expect(aiTells("Thanks for being so understanding about it")).toHaveLength(1);
    expect(aiTells("Thank you for your understanding")).toHaveLength(1);
  });
});

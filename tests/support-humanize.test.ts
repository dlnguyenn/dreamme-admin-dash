import { beforeEach, describe, expect, it, vi } from "vitest";

// The model, scripted per call: the triage call first, then the humanizer.
const model = vi.hoisted(() => ({ answers: [] as unknown[], prompts: [] as { system: string; user: string }[] }));
vi.mock("@/lib/anthropic", () => ({
  anthropicConfigured: () => true,
  callClaude: async (p: { system?: string; content: { text?: string }[] }) => {
    model.prompts.push({ system: p.system ?? "", user: p.content[0]?.text ?? "" });
    const next = model.answers.shift();
    if (next instanceof Error) throw next;
    return JSON.stringify(next ?? {});
  },
  firstJson: (raw: string) => JSON.parse(raw),
}));

import { aiTells, factTokens, HUMANIZER_GUIDE, keepsFacts, pickDrafts } from "@/lib/support/humanize";
import { addPriceOffer, addReviewAsk, alreadyAskedForReview, cleanDraft, dropExitQuestion, dropPersonalLine, ensurePersonalLine, EXIT_QUESTION, EXIT_QUESTION_GUIDANCE, FOLLOW_UP_GUIDANCE, hasEnthusiasm, hasPersonalLine, PERSONAL_LINES, priceOfferFit, REVIEW_LINKS, reviewPlatform, triageThread, VOICE_EXAMPLES } from "@/lib/support/triage";

const SIGNOFF = "Dan, co-founder of DreamMe";

// Made up, in the style Dan called "so AI" on 2026-12-02.
const BOTTY =
  "Hi Jo! Ha, you’re absolutely right to call that out, 45 and 43 are not the same number! This sounds like a calculation bug on our end, and I'd love to dig into it for you. Really appreciate you catching this!\n\nDan, co-founder of DreamMe";
const HUMAN =
  "Hi Jo! Those should match, so something's off. Could you send me your starting weight and the last weight you logged? I'll check what the app is doing with 45 and 43 & get it fixed.\n\nDan, co-founder of DreamMe";

beforeEach(() => {
  model.answers = [];
  model.prompts = [];
});

describe("aiTells", () => {
  it("finds the support-bot phrases, curly apostrophes included", () => {
    expect(aiTells(BOTTY)).toEqual(["absolutely right", "right to call that out", "i'd love to", "really appreciate", "appreciate you ", "dig into", "on our end", "sounds like a"]);
  });

  it("leaves a human reply alone, including Dan's own 'thanks for reaching out'", () => {
    expect(aiTells(HUMAN)).toEqual([]);
    expect(aiTells("Thanks so much for reaching out, and sorry about the hassle!")).toEqual([]);
  });

  it("the voice examples pass their own checks", () => {
    const examples = VOICE_EXAMPLES.split("\n").map((l) => l.replace(/^"|"$/g, ""));
    expect(examples).toHaveLength(3);
    for (const e of examples) {
      expect(aiTells(e)).toEqual([]);
      expect(hasPersonalLine(e)).toBe(true);
      expect(hasEnthusiasm(e)).toBe(true);
      expect(e).not.toMatch(/[—–]/);
    }
  });

  it("the guide keeps the skill's em dash rule and its false-positive warning", () => {
    expect(HUMANIZER_GUIDE).toMatch(/no em or en dashes/);
    expect(HUMANIZER_GUIDE).toMatch(/Do NOT flatten what is human/);
  });
});

describe("keepsFacts", () => {
  it("collects links, amounts and numbers", () => {
    expect(factTokens("Refunded $69.99 on Dec 3, see https://reportaproblem.apple.com.")).toEqual(["https://reportaproblem.apple.com", "$69.99", "3"]);
  });

  it("rejects a rewrite that drops an amount, a link or a step", () => {
    const orig = "Hi Jo! I've refunded $69.99.\n1. Open Settings\n2. Tap Subscriptions\nhttps://reportaproblem.apple.com";
    expect(keepsFacts(orig, orig.replace("$69.99", "the charge"))).toBe(false);
    expect(keepsFacts(orig, orig.replace("https://reportaproblem.apple.com", "Apple's site"))).toBe(false);
    expect(keepsFacts(orig, orig.replace("2. Tap Subscriptions", ""))).toBe(false);
    expect(keepsFacts(orig, orig.replace("I've refunded", "Done, I refunded"))).toBe(true);
  });
});

describe("pickDrafts", () => {
  it("takes each usable rewrite and keeps the original where the rewrite fails", () => {
    const out = pickDrafts([BOTTY, HUMAN], { drafts: [HUMAN, ""] }, SIGNOFF);
    expect(out).toEqual([HUMAN, HUMAN]);
  });

  it("keeps the original when the rewrite loses the sign-off, a fact, or most of the reply", () => {
    expect(pickDrafts([HUMAN], { drafts: [HUMAN.replace(SIGNOFF, "Dan")] }, SIGNOFF)).toEqual([HUMAN]);
    expect(pickDrafts([HUMAN], { drafts: [HUMAN.replace("45 and 43", "the numbers")] }, SIGNOFF)).toEqual([HUMAN]);
    expect(pickDrafts([HUMAN], { drafts: [`Hi Jo! 45 43\n\n${SIGNOFF}`] }, SIGNOFF)).toEqual([HUMAN]);
  });

  it("keeps the originals on nonsense output", () => {
    expect(pickDrafts([HUMAN], null, SIGNOFF)).toEqual([HUMAN]);
    expect(pickDrafts([HUMAN], { drafts: "nope" }, SIGNOFF)).toEqual([HUMAN]);
  });
});

describe("triageThread runs every draft through the humanizer", () => {
  const run = () =>
    triageThread({
      subject: "Weight loss number is wrong",
      fromEmail: "jo@example.com",
      fromName: "Jo",
      source: "email",
      messages: [{ direction: "inbound", body_text: "It says I lost 45 lb but my log says 43.", body_html: null, sent_at: "2026-12-02T15:00:00Z" }],
      userContext: null,
    });
  const triageAnswer = { is_spam: false, classification: "question", urgency: "normal", bug_report: true, summary: "Weight total mismatch", drafts: [BOTTY, BOTTY.replace("Hi Jo!", "Hi Jo,")] };

  it("sends both drafts with the tells it found and the customer's message, and uses the result", async () => {
    model.answers = [triageAnswer, { audit: [["sycophantic"], ["sycophantic"]], drafts: [HUMAN, HUMAN.replace("Those should", "Those two should")] }];
    const out = await run();
    expect(model.prompts).toHaveLength(2);
    const h = model.prompts[1];
    expect(h.system).toContain("Signs of AI writing");
    expect(h.system).toContain("Hi Jo! I've cancelled your trial");
    expect(h.user).toContain('contains: "absolutely right"');
    expect(h.user).toContain("It says I lost 45 lb");
    expect(out.drafts).toEqual([ensurePersonalLine(HUMAN, 0), ensurePersonalLine(HUMAN.replace("Those should", "Those two should"), 1)]);
    // Every final draft carries the "I read every email myself" line, above the sign-off.
    for (const d of out.drafts) {
      expect(hasPersonalLine(d)).toBe(true);
      expect(d.trimEnd().endsWith(SIGNOFF)).toBe(true);
    }
  });

  it("keeps the model's drafts (cleaned) when the humanizer call fails", async () => {
    model.answers = [triageAnswer, new Error("overloaded")];
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const out = await run();
    spy.mockRestore();
    expect(out.drafts).toHaveLength(2);
    expect(out.drafts[0]).toContain("absolutely right");
    expect(out.triage.bug_report).toBe(true);
  });

  it("makes no humanizer call for spam", async () => {
    model.answers = [{ ...triageAnswer, is_spam: true, drafts: [] }];
    const out = await run();
    expect(model.prompts).toHaveLength(1);
    expect(out.drafts).toEqual([]);
  });

  it("the drafting prompt itself now lists the tells and the voice examples", async () => {
    model.answers = [triageAnswer, { drafts: [HUMAN, HUMAN] }];
    await run();
    expect(model.prompts[0].system).toContain('"absolutely right"');
    expect(model.prompts[0].system).not.toContain("BUBBLY");
  });
});

describe("the 'I read every email myself' line", () => {
  it("is added above the sign-off when a draft has none, different per draft", () => {
    const a = ensurePersonalLine(HUMAN, 0);
    const b = ensurePersonalLine(HUMAN, 1);
    expect(a).toContain(PERSONAL_LINES[0]);
    expect(b).toContain(PERSONAL_LINES[1]);
    expect(a.trimEnd().endsWith(SIGNOFF)).toBe(true);
    expect(a.indexOf(PERSONAL_LINES[0])).toBeLessThan(a.lastIndexOf(SIGNOFF));
  });

  it("is not added twice when the model already wrote its own version", () => {
    const own = `Hi Jo! Done. If anything else comes up, just message me, I read every one of these myself :)

${SIGNOFF}`;
    expect(hasPersonalLine(own)).toBe(true);
    expect(ensurePersonalLine(own, 0)).toBe(own);
    expect(hasPersonalLine("I personally read all of them!")).toBe(true);
  });

  it("does not mistake other uses of 'read' for it", () => {
    expect(hasPersonalLine(HUMAN)).toBe(false);
    expect(hasPersonalLine("Hi Jo! I read your message. I'll fix it myself.")).toBe(false);
  });

  it("the fixed versions are warm, dash-free and not on the AI phrase list", () => {
    for (const l of PERSONAL_LINES) {
      expect(aiTells(l)).toEqual([]);
      expect(hasEnthusiasm(l)).toBe(true);
      expect(hasPersonalLine(l)).toBe(true);
      expect(l).not.toMatch(/[—–]/);
    }
  });
});

describe("exit question in refund replies", () => {
  const reply = `Hi Jo, Apple handles this refund: https://reportaproblem.apple.com\n\n${EXIT_QUESTION}\n\nDan, co-founder of DreamMe`;

  it("passes the closing-line and cleanup guards untouched, so nothing is added after it", () => {
    expect(hasPersonalLine(reply)).toBe(true);
    expect(cleanDraft(ensurePersonalLine(reply, 0), 0)).toBe(reply);
    expect(aiTells(EXIT_QUESTION)).toEqual([]);
  });

  it("is taken out when the user already gave a reason, and the normal closer goes in", async () => {
    const run = async (extra: object) => {
      model.answers = [{ classification: "refund_request", summary: "s", drafts: [reply, reply], ...extra }, { drafts: [reply, reply] }];
      return (await triageThread({ subject: "Refund", fromEmail: "jo@example.com", fromName: "Jo", source: "email", messages: [], userContext: null })).drafts;
    };
    expect(await run({ ask_exit_question: true, exit_reason_given: "" })).toEqual([reply, reply]);
    for (const d of [...(await run({ ask_exit_question: false, exit_reason_given: "" })), ...(await run({ ask_exit_question: true, exit_reason_given: "too expensive" })), ...(await run({}))]) {
      expect(d).not.toMatch(/one thing we could improve|Your answers help/);
      expect(d).toContain("https://reportaproblem.apple.com");
      expect(hasPersonalLine(d)).toBe(true);
    }
  });

  it("removing it leaves the rest of the reply alone", () => {
    expect(dropExitQuestion(reply)).toBe("Hi Jo, Apple handles this refund: https://reportaproblem.apple.com\n\nDan, co-founder of DreamMe");
    expect(dropExitQuestion("Sorry about that. " + EXIT_QUESTION)).toBe("Sorry about that.");
    expect(dropExitQuestion(HUMAN)).toBe(HUMAN);
  });

  it("keeps the phrase the answers are searched by", () => {
    expect(EXIT_QUESTION).toContain("one thing we could improve");
    expect(EXIT_QUESTION_GUIDANCE).toContain(EXIT_QUESTION);
  });
});

describe("review ask on positive feedback", () => {
  const reply = "Hi Jo! That made my day. If you have any other feedback, message me anytime, I read every email myself :)\n\nDan, co-founder of DreamMe";
  const run = async (extra: object, more: object = {}) => {
    model.answers = [{ classification: "feedback", summary: "s", praise_quote: "I love it", ask_review: true, drafts: [reply, reply], ...extra }, { drafts: [reply, reply] }];
    return (await triageThread({ subject: "Hi", fromEmail: "jo@example.com", fromName: "Jo", source: "email", messages: [], userContext: null, ...more })).drafts;
  };
  const outbound = (body_text: string) => ({ messages: [{ direction: "outbound" as const, body_text, body_html: null, sent_at: "2026-12-01T00:00:00Z" }] });

  it("adds the ask and the right link above the sign-off", async () => {
    for (const d of await run({}, { platform: "ios" })) {
      expect(d).toContain("A quick review helps people just starting a GLP-1 find us");
      expect(d).toContain("One or two quick sentences is totally ok");
      expect(d).toContain(`\n\n${REVIEW_LINKS.ios}\n\nDan, co-founder of DreamMe`);
      expect(d).not.toContain(REVIEW_LINKS.android);
      expect(aiTells(d)).toEqual([]);
    }
    for (const d of await run({})) expect(d).toContain(`\n\niPhone: ${REVIEW_LINKS.ios}\n\nAndroid: ${REVIEW_LINKS.android}\n\n`);
  });

  it("is left out without praise, on a bug, refund or cancel, and when already asked", async () => {
    const without = [
      await run({ ask_review: false }),
      await run({ praise_quote: "" }),
      await run({ bug_report: true }),
      await run({ classification: "refund_request" }),
      await run({ classification: "cancel_trial" }),
      await run({}, outbound(addReviewAsk(reply, "android"))),
      await run({}, outbound("Would you mind leaving us a note? If so, please write a quick review!")),
      // Both wordings of the ask still count once the link is gone from the stored text.
      await run({}, outbound("Could I ask a small favor? A quick review helps people just starting a GLP-1 find us")),
      await run({}, outbound("If you have a minute, would you leave us a review?")),
    ];
    for (const d of without.flat()) expect(d).not.toContain("A quick review helps");
  });

  it("knows the store from the form first, then the subscription", () => {
    const ctx = (...stores: string[]) => ({ subscriptions: stores.map((store) => ({ store })) }) as never;
    expect(reviewPlatform(ctx("APP_STORE"), "android")).toBe("android");
    expect(reviewPlatform(ctx("APP_STORE"))).toBe("ios");
    expect(reviewPlatform(ctx("STRIPE", "PLAY_STORE"))).toBe("android");
    expect(reviewPlatform(ctx("APP_STORE", "PLAY_STORE"))).toBeNull();
    expect(reviewPlatform(ctx("STRIPE"))).toBeNull();
    expect(reviewPlatform(null)).toBeNull();
    expect(alreadyAskedForReview(["I'll review your account today."])).toBe(false);
  });
});

describe("price offer on refund requests", () => {
  const steps = "Hi Jo, sorry about the charge. You can ask Apple for the refund at https://reportaproblem.apple.com and they decide.";
  const reply = `${steps}\n\nIf you have any other feedback, message me anytime, I read every email myself :)\n\n${SIGNOFF}`;
  const sub = (o: object = {}) => ({ subscriptions: [{ store: "APP_STORE", isActive: true, productId: "yearly", totalPaidUsd: 69.99, ...o }] }) as never;
  const run = async (extra: object = {}, more: object = {}) => {
    model.answers = [{ classification: "refund_request", summary: "s", price_quote: "can't afford it", offer_lower_price: true, exit_reason_given: "can't afford it", drafts: [reply, reply], ...extra }, { drafts: [reply, reply] }];
    return (await triageThread({ subject: "Refund", fromEmail: "jo@example.com", fromName: "Jo", source: "email", messages: [], userContext: null, ...more })).drafts;
  };
  const message = (direction: "inbound" | "outbound", body_text: string) => ({ messages: [{ direction, body_text, body_html: null, sent_at: "2026-12-01T00:00:00Z" }] });

  it("keeps the refund steps first and swaps the closing line for the offer", async () => {
    const [d] = await run({}, message("inbound", "I can't afford it. Sent from my iPhone"));
    expect(d.startsWith(`${steps}\n\nIf price is the main thing and you'd still like to use DreamMe, I can give you your first year for $39.99 instead of $69.99. Once Apple confirms your refund,`)).toBe(true);
    expect(d.endsWith(`I read every reply myself.\n\n${SIGNOFF}`)).toBe(true);
    expect(d.match(/I read every/g)).toHaveLength(1);
    expect(aiTells(d)).toEqual([]);
    expect((await run())[0]).toContain("use DreamMe on your iPhone, I can");
  });

  it("is left out without a price reason, outside refunds, on a bug, and when already offered", async () => {
    const without = [
      await run({ offer_lower_price: false }),
      await run({ price_quote: "" }),
      await run({ classification: "cancel_trial" }),
      await run({ bug_report: true }),
      await run({}, message("outbound", addPriceOffer(reply, "yes"))),
    ];
    for (const d of without.flat()) expect(d).not.toContain("$39.99");
  });

  it("only goes to people who paid full price through Apple, or whose store is unknown", () => {
    const fit = (ctx: never | null, email = "jo@example.com") => priceOfferFit(ctx, email, []);
    expect(fit(sub())).toBe("yes");
    expect(fit(sub({ store: "PLAY_STORE" }))).toBe("no");
    expect(fit(sub({ store: "STRIPE" }))).toBe("no");
    expect(fit(sub({ totalPaidUsd: 0 }))).toBe("no");
    expect(fit(sub({ totalPaidUsd: 39.99 }))).toBe("no");
    expect(fit(sub({ productId: "DreamMeLifeSubscriptionYearlySpecial" }))).toBe("no");
    expect(fit(null)).toBe("maybe");
    expect(fit(null, "x1@privaterelay.appleid.com")).toBe("yes");
  });
});

describe("follow-ups after Dan has replied", () => {
  const personal = "Hi Jo! Glad it's sorted. Message me anytime, I read every email myself :)\n\n" + SIGNOFF;
  const sent = (body_text: string) => [
    { direction: "outbound" as const, body_text, body_html: null, sent_at: "2026-12-01T00:00:00Z" },
    { direction: "inbound" as const, body_text: "Thanks, all done. Sent from my iPhone", body_html: null, sent_at: "2026-12-02T00:00:00Z" },
  ];
  const run = async (messages: object[], draft: string, extra: object = {}) => {
    model.answers = [{ classification: "other", summary: "s", drafts: [draft, draft], ...extra }, { drafts: [draft, draft] }];
    return (await triageThread({ subject: "Hi", fromEmail: "jo@example.com", fromName: "Jo", source: "email", messages: messages as never, userContext: null })).drafts;
  };

  it("doesn't say again that Dan reads every email, and adds no closing line", async () => {
    for (const d of await run(sent("Hi Jo, done. I read every reply myself :)"), personal)) expect(d).toBe(`Hi Jo! Glad it's sorted.\n\n${SIGNOFF}`);
    for (const d of await run(sent("Hi Jo, done."), `Hi Jo! Glad it's sorted.\n\n${SIGNOFF}`)) expect(hasPersonalLine(d)).toBe(false);
    expect(dropPersonalLine(personal)).toBe(`Hi Jo! Glad it's sorted.\n\n${SIGNOFF}`);
  });

  it("doesn't ask the exit question twice", async () => {
    const d = await run(sent(`Hi Jo. ${EXIT_QUESTION}`), `Hi Jo! Done.\n\n${EXIT_QUESTION}\n\n${SIGNOFF}`, { classification: "refund_request", ask_exit_question: true });
    expect(d[0]).toBe(`Hi Jo! Done.\n\n${SIGNOFF}`);
  });

  it("gives only the offer, without the questions from the first reply", async () => {
    const [d] = await run(sent("Hi Jo, here are the steps."), personal, { classification: "cancel_trial", price_quote: "can't afford it", offer_lower_price: true });
    expect(d).toContain("$39.99 instead of $69.99");
    expect(d).not.toContain("right fit");
    expect(hasPersonalLine(d)).toBe(false);
  });

  it("puts the rule in the prompt only when Dan has replied", async () => {
    await run(sent("Hi Jo, done."), personal);
    expect(model.prompts[0].system).toContain(FOLLOW_UP_GUIDANCE);
    model.prompts = [];
    const [d] = await run([], personal);
    expect(model.prompts[0].system).not.toContain("FOLLOW-UP:");
    expect(hasPersonalLine(d)).toBe(true);
  });
});

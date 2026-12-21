/**
 * Whether a creator's message is only a thanks or a sign-off ("Thank you!", "Sounds good. Thanks!", "Have a great
 * night!"), so nobody has to answer it. Used by judge() in creator-needs.ts. It errs towards "needs a reply": the whole
 * message has to be made of the phrases below, so an answer ("yes", "no"), a status update ("sent", "posted"), a bare
 * greeting ("hi") or anything with a question, a handle, a number or a link still needs a look.
 */

const CORE = [
  "thank you", "thank u", "thanks", "thank you so much", "thanks so much", "thank you very much", "thanks a lot", "thanks again", "thank you again",
  "ty", "tysm", "thx",
  "ok", "okay", "okie", "kk", "k", "alright", "alrighty",
  "perfect", "great", "awesome", "amazing", "fabulous", "wonderful", "cool", "nice", "sweet", "lovely",
  "sounds good", "sounds great", "sounds perfect", "sounds good to me",
  "got it", "gotcha", "noted", "will do",
  "no problem", "no worries", "np", "you're welcome", "youre welcome", "of course",
  "appreciate it", "i appreciate it", "appreciate you", "much appreciated",
  ...["great", "good", "nice", "wonderful"].flatMap((a) => ["night", "day", "evening", "weekend", "week", "one"].map((b) => `have a ${a} ${b}`)),
  "you too", "same to you", "talk soon",
  "looking forward to it", "really looking forward to it", "can't wait", "cant wait", "so excited", "yay",
  "take care", "cheers", "bye",
];
/** Allowed around the phrases above, never enough on their own. */
const FILLER = [
  "so much", "very much", "again", "too", "as well", "really", "and", "lol", "haha", "hahaha", "hehe", "dan", "team", "girl", "love",
  "hi", "hey", "hello", "for the update", "for letting me know", "for the info",
];

const PHRASES = [...CORE.map((p) => ({ words: p.split(" "), core: true })), ...FILLER.map((p) => ({ words: p.split(" "), core: false }))];

export const NO_REPLY_MAX_CHARS = 80;

export function isNoReplyNeeded(text: string): boolean {
  if (text.length > NO_REPLY_MAX_CHARS || /[?@\d]|http|www\./i.test(text)) return false;
  const words = text
    .toLowerCase()
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/[^\p{L}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (!words.length) return false;
  // reach[i] = 0 unreached, 1 reached with fillers only, 2 reached with at least one core phrase.
  const reach = new Array<number>(words.length + 1).fill(0);
  reach[0] = 1;
  for (let i = 0; i < words.length; i++) {
    if (!reach[i]) continue;
    for (const p of PHRASES) {
      if (!p.words.every((w, k) => words[i + k] === w)) continue;
      const j = i + p.words.length;
      reach[j] = Math.max(reach[j], p.core ? 2 : reach[i]);
    }
  }
  return reach[words.length] === 2;
}

import { describe, expect, it } from "vitest";
import { isNoReplyNeeded } from "@/lib/no-reply-needed";

// Invented messages only: the repo is public.
describe("isNoReplyNeeded", () => {
  it("clears a thanks or a sign-off, whatever the punctuation, case or emoji", () => {
    const yes = [
      "Thank you", "Perfect!", "Sounds good. Thanks!", "Gotcha lol", "Ok", "Thanks! Have a great night!", "Fabulous! Thank you!!!",
      "Thanks so much! Really looking forward to it 🥰", "THANK YOU SO MUCH", "You’re welcome!", "ty", "k", "Awesome, thanks again team",
      "Thanks girl, have a good weekend", "okie", "Cheers and take care",
      "Hi! Thank you for the update!!", "Hey, thanks for letting me know", "Hello! Thanks for the info",
    ];
    expect(yes.filter((t) => !isNoReplyNeeded(t))).toEqual([]);
  });

  it("keeps anything that may need an answer", () => {
    const no = [
      "no", "yes", "Yep", "sure", "done", "Sent!", "posted", "Hi", "Hey", "Hello", "Hi!!", "hey hello", "for the update",
      "Thank you, I'm happy to be back", "can't do it", "😊", "🙏🙏", "", "   ", "!!!",
      "thanks, when do I get paid", "Thanks?", "thanks @someone", "Thanks for the 2 videos", "thanks https://example.com", "thanks www.example.com",
      "so much", "lol", "haha love", "dan", "ok but I need more time", "Thanks I will reshoot tomorrow",
    ];
    expect(no.filter((t) => isNoReplyNeeded(t))).toEqual([]);
  });

  it("only takes whole phrases, never single words out of them", () => {
    expect(isNoReplyNeeded("have a great night")).toBe(true);
    expect(isNoReplyNeeded("have a great")).toBe(false);
    expect(isNoReplyNeeded("no problem")).toBe(true);
    expect(isNoReplyNeeded("no")).toBe(false);
    expect(isNoReplyNeeded("looking forward")).toBe(false);
    expect(isNoReplyNeeded("sounds")).toBe(false);
  });

  it("gives up on long messages", () => {
    const long = "Thank you so much ".repeat(5);
    expect(long.length).toBeGreaterThan(80);
    expect(isNoReplyNeeded(long)).toBe(false);
    expect(isNoReplyNeeded("Thank you so much ".repeat(4))).toBe(true);
  });
});

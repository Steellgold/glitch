import { findEmojiTag } from "./emojis";
import { describe, expect, it } from "vitest";

describe("findEmojiTag", () => {
  it("returns the Discord tag of an exact name, static or animated", () => {
    expect(findEmojiTag("glitch_rire")).toBe("<:glitch_rire:1583992482000273488>");
    expect(findEmojiTag("glitch_slide")).toBe("<a:glitch_slide:1584013063412125886>");
  });

  it("recovers a missing underscore or a wrong prefix", () => {
    expect(findEmojiTag("glitch_auramoins")).toBe("<:glitch_aura_moins:1583991354869026846>");
    expect(findEmojiTag("meme_cringe")).toBe("<:glitch_cringe:1583991360112033936>");
  });

  it("returns nothing for a name that matches no emoji", () => {
    expect(findEmojiTag("meme_chaos")).toBe("");
  });
});

import { addLetterEmojis } from "./letter-emojis";
import { describe, expect, it } from "vitest";

const emojiPattern = /<:e_?[a-z0-9]+:\d+>/gu;

describe("addLetterEmojis", () => {
  it("changes nothing when no word can be spelled", () => {
    expect(addLetterEmojis("<@1> https://a.b", () => 0)).toBe("<@1> https://a.b");
  });

  it("spells a word with one emoji per character, keeping accents and unknown characters", () => {
    const result = addLetterEmojis("Été ?!", () => 0);
    expect(result.match(emojiPattern)?.length).toBe(5);
    expect(result).toContain("<:e_e1:1584179429180182648><:et:1584179392723026084><:ee1:1584179303111860304>");
  });

  it("leaves mentions, emojis and links alone", () => {
    const text = "<@123> <:glitch_oeil:1> https://a.b";
    expect(addLetterEmojis(text, () => 0)).toBe(text);
  });

  it("spells exactly one word", () => {
    const result = addLetterEmojis("ab cd ef gh ij", () => 0.5);
    expect(result.split(" ")).toEqual(["ab", "cd", "<:ee:1584179301622751262><:ef:1584179323999625286>", "gh", "ij"]);
  });

  it("never exceeds 2000 characters", () => {
    const text = Array.from({ length: 150 }, () => "abcdefgh").join(" ");
    expect(addLetterEmojis(text, () => 0).length).toBeLessThanOrEqual(2000);
  });
});

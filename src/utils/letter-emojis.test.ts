import { addLetterEmojis } from "./letter-emojis";
import { describe, expect, it } from "vitest";

const emojiPattern = /<:e_?[a-z0-9]+:\d+>/gu;

describe("addLetterEmojis", () => {
  it("changes nothing when the random draws never reach the chance", () => {
    expect(addLetterEmojis("salut toi", () => 0.99)).toBe("salut toi");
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

  it("converts about one word in five", () => {
    const draws = [0, 0.5, 0.5, 0.5, 0.5];
    const result = addLetterEmojis("ab cd ef gh ij", () => draws.shift() ?? 0.5);
    expect(result.split(" ")).toEqual(["<:ea:1584179272489373837><:eb:1584179283319062649>", "cd", "ef", "gh", "ij"]);
  });

  it("never exceeds 2000 characters", () => {
    const text = Array.from({ length: 150 }, () => "abcdefgh").join(" ");
    expect(addLetterEmojis(text, () => 0).length).toBeLessThanOrEqual(2000);
  });
});

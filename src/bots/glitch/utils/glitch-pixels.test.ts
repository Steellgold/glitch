import { addGlitchPixels } from "./glitch-pixels";
import { describe, expect, it } from "vitest";

const glitchPattern = /<a:glitch_[a-z_]+:\d+>/gu;

describe("addGlitchPixels", () => {
  it("keeps every word in order", () => {
    const result = addGlitchPixels("tu captes du réseau", () => 0.5)
      .replace(glitchPattern, "")
      .split(" ")
      .filter(Boolean);
    expect(result).toEqual(["tu", "captes", "du", "réseau"]);
  });

  it("adds nothing when the random draws never reach the chance", () => {
    expect(addGlitchPixels("salut toi", () => 0.99)).toBe("salut toi");
  });

  it("never exceeds 5 glitches nor 2000 characters, whatever the message", () => {
    const text = Array.from({ length: 300 }, () => "mot")
      .join(" ")
      .slice(0, 1500);
    const result = addGlitchPixels(text, () => 0);
    expect(result.length).toBeLessThanOrEqual(2000);
    expect(result.match(glitchPattern)?.length ?? 0).toBeLessThanOrEqual(5);
  });

  it("counts the glitches already written by the model", () => {
    const already = "<a:glitch_jitter:1584018603219619900>".repeat(5);
    const result = addGlitchPixels(`${already} a b c d`, () => 0);
    expect(result.match(glitchPattern)?.length ?? 0).toBe(5);
  });
});

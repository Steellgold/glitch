import { stripSpeakerLabel } from "./school-ai.client";
import { describe, expect, it } from "vitest";

describe("stripSpeakerLabel", () => {
  it("removes the speaker's own label only", () => {
    expect(stripSpeakerLabel("Mia : Salut tout le monde", ["Mia", "mia"])).toBe("Salut tout le monde");
    expect(stripSpeakerLabel("mia: ok", ["Mia"])).toBe("ok");
    expect(stripSpeakerLabel("Attention : ça brûle", ["Mia"])).toBe("Attention : ça brûle");
  });
});

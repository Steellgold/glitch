import { trimToLastSentence } from "./trim-sentence";
import { describe, expect, it } from "vitest";

describe("trimToLastSentence", () => {
  it("drops the unfinished end of a reply", () => {
    expect(trimToLastSentence("Je vais te faire un truc. Tu vas rire, tu")).toBe("Je vais te faire un truc.");
    expect(trimToLastSentence("Quoi ? Feur ! Et puis")).toBe("Quoi ? Feur !");
  });

  it("keeps a reply without any sentence end", () => {
    expect(trimToLastSentence("juste quelques mots")).toBe("juste quelques mots");
  });
});

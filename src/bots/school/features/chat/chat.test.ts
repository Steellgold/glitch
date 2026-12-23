import { endOnSentence } from "./chat";
import { describe, expect, it } from "vitest";

describe("endOnSentence", () => {
  it("cuts a reply after its last full sentence", () => {
    expect(endOnSentence("Bonjour. Je vais bien ! Et toi, dis-moi ce que")).toBe("Bonjour. Je vais bien !");
  });
  it("keeps a reply that ends well or has no full sentence", () => {
    expect(endOnSentence("Salut à tous.")).toBe("Salut à tous.");
    expect(endOnSentence("Salut à tous")).toBe("Salut à tous");
  });
});

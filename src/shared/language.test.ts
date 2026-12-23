import { assert, describe, it } from "@effect/vitest";
import { DEFAULT_OUTPUT_LANGUAGE, respondIn } from "#shared/language";

describe("language", () => {
  it("defaults to French output", () => {
    assert.strictEqual(DEFAULT_OUTPUT_LANGUAGE, "fr");
    assert.strictEqual(respondIn(), "Write every reply in French.");
  });

  it("names the selected output language", () => {
    assert.strictEqual(respondIn("en"), "Write every reply in English.");
  });
});

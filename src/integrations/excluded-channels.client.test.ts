import { assert, describe, it } from "@effect/vitest";
import { makeExcludedChannels } from "#/integrations/excluded-channels.client";
import { Effect } from "effect";

describe("ExcludedChannels", () => {
  it.effect("excludes a channel, then allows it again", () => Effect.gen(function* () {
    const channels = yield* makeExcludedChannels(":memory:");
    assert.isFalse(yield* channels.has("1"));
    assert.isTrue(yield* channels.toggle("1"));
    assert.isTrue(yield* channels.has("1"));
    assert.isFalse(yield* channels.has("2"));
    assert.isFalse(yield* channels.toggle("1"));
    assert.isFalse(yield* channels.has("1"));
  }).pipe(Effect.scoped));
});

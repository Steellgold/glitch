import { assert, describe, it } from "@effect/vitest";
import { makeExcludedChannels } from "#glitch/integrations/excluded-channels";
import { Effect } from "effect";

describe("ExcludedChannels", () => {
  it.effect("excludes a channel, then allows it again", () =>
    Effect.gen(function* () {
      const channels = yield* makeExcludedChannels(":memory:");
      assert.isFalse(yield* channels.has("1"));
      assert.isTrue(yield* channels.toggle("1"));
      assert.isTrue(yield* channels.has("1"));
      assert.isFalse(yield* channels.has("2"));
      assert.isFalse(yield* channels.toggle("1"));
      assert.isFalse(yield* channels.has("1"));
    }).pipe(Effect.scoped)
  );

  it.effect("lists the excluded channels and removes one", () =>
    Effect.gen(function* () {
      const channels = yield* makeExcludedChannels(":memory:");
      yield* channels.toggle("1");
      yield* channels.toggle("2");
      assert.deepStrictEqual(yield* channels.list(), ["1", "2"]);
      yield* channels.remove("1");
      assert.deepStrictEqual(yield* channels.list(), ["2"]);
      assert.isFalse(yield* channels.has("1"));
    }).pipe(Effect.scoped)
  );
});

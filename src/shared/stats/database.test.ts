import type { AiRequestRecord } from "#shared/stats/database";
import { assert, describe, it } from "@effect/vitest";
import { makeAiStats } from "#shared/stats/database";
import { Effect } from "effect";

const request = (overrides: Partial<AiRequestRecord>): AiRequestRecord => ({
  createdAt: Date.UTC(2026, 0, 1, 12),
  provider: "openrouter",
  sdk: "ai-sdk",
  model: "model-a",
  success: true,
  inputTokens: 100,
  outputTokens: 10,
  neurons: null,
  latencyMs: 200,
  error: null,
  ...overrides
});

describe("AiStats", () => {
  it.effect("groups requests and tokens by period and provider", () =>
    Effect.gen(function* () {
      const stats = yield* makeAiStats(":memory:");
      yield* stats.record(request({}));
      yield* stats.record(
        request({
          inputTokens: 300,
          outputTokens: 30,
          latencyMs: 400
        })
      );
      yield* stats.record(
        request({
          createdAt: Date.UTC(2026, 1, 3, 8),
          success: false,
          inputTokens: null,
          outputTokens: null,
          error: "HTTP 429"
        })
      );
      yield* stats.record(
        request({
          provider: "cloudflare",
          sdk: "fetch",
          model: "model-b",
          inputTokens: 50,
          outputTokens: 5,
          neurons: 12.5
        })
      );
      yield* stats.record(
        request({
          provider: "cloudflare",
          sdk: "fetch",
          model: "model-b",
          neurons: 7.5
        })
      );

      const total = yield* stats.summary({ period: "total" });
      const openRouter = total.find((row) => row.provider === "openrouter");
      assert.strictEqual(openRouter?.requests, 3);
      assert.strictEqual(openRouter?.failures, 1);
      assert.strictEqual(openRouter?.input_tokens, 400);
      assert.strictEqual(openRouter?.total_tokens, 440);

      const cloudflare = total.find((row) => row.provider === "cloudflare");
      assert.strictEqual(cloudflare?.neurons, 20);
      assert.strictEqual(openRouter?.neurons, 0);

      const months = yield* stats.summary({
        period: "month",
        provider: "openrouter"
      });
      assert.deepStrictEqual(
        months.map((row) => [row.period, row.requests]),
        [
          ["2026-02", 1],
          ["2026-01", 2]
        ]
      );

      const days = yield* stats.summary({ period: "day" });
      assert.deepStrictEqual([...new Set(days.map((row) => row.period))], ["2026-02-03", "2026-01-01"]);

      const years = yield* stats.summary({ period: "year" });
      assert.isTrue(years.every((row) => row.period === "2026"));
    }).pipe(Effect.scoped)
  );

  it.effect("lists individual requests, newest first, with an optional limit", () =>
    Effect.gen(function* () {
      const stats = yield* makeAiStats(":memory:");
      yield* stats.record(request({ model: "first" }));
      yield* stats.record(
        request({
          model: "second",
          success: false,
          error: "boom"
        })
      );

      const all = yield* stats.requests({});
      assert.deepStrictEqual(
        all.map((row) => row.model),
        ["second", "first"]
      );
      assert.strictEqual(all[0]?.error, "boom");
      assert.strictEqual(all[0]?.created_at, "2026-01-01T12:00:00Z");
      assert.lengthOf(yield* stats.requests({ limit: 1 }), 1);
    }).pipe(Effect.scoped)
  );

  it.effect("sums the neurons spent since a timestamp", () =>
    Effect.gen(function* () {
      const stats = yield* makeAiStats(":memory:");
      yield* stats.record(
        request({
          createdAt: Date.UTC(2026, 0, 1, 23),
          neurons: 5
        })
      );
      yield* stats.record(
        request({
          createdAt: Date.UTC(2026, 0, 2, 1),
          neurons: 12.5
        })
      );
      yield* stats.record(
        request({
          createdAt: Date.UTC(2026, 0, 2, 2),
          neurons: null
        })
      );

      assert.strictEqual(yield* stats.neuronsSince(Date.UTC(2026, 0, 2)), 12.5);
    }).pipe(Effect.scoped)
  );
});

import type { LanguageModel } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { env } from "#glitch/env";
import { OpenRouterQuota } from "#glitch/integrations/openrouter-quota";
import { Context, Effect, Layer, Redacted } from "effect";

export class AiModel extends Context.Service<AiModel, Exclude<LanguageModel, string>>()("discord-agent/integrations/AiModel") {
  public static readonly layer = Layer.effect(
    AiModel,
    Effect.gen(function* () {
      const OPENROUTER_API_KEY = yield* env.GLITCH_OPENROUTER_API_KEY;
      const OPENROUTER_MODEL = yield* env.GLITCH_OPENROUTER_MODEL;
      const quota = yield* OpenRouterQuota;
      const runFork = Effect.runForkWith(yield* Effect.context<never>());

      const openRouterProvider = createOpenRouter({
        apiKey: Redacted.value(OPENROUTER_API_KEY),
        // Report quota failures from model requests (the provider expects a fetch function):
        fetch: async (input, init) => {
          const response = await fetch(input, init);

          if (response.status === 429 || response.status === 402) {
            runFork(quota.reportFailure(response.status, response.headers.get("x-ratelimit-reset")));
          }

          return response;
        }
      });

      // Disable reasoning: replies are short jokes, and thinking tokens make the request slow and costly:
      return openRouterProvider(OPENROUTER_MODEL, {
        reasoning: { effort: "none" }
      });
    })
  );
}

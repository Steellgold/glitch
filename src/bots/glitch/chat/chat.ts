import type { AiRequestRecord } from "#shared/stats/database";
import { AiModel } from "#glitch/chat/model";
import { aiUsage } from "#glitch/chat/usage";
import { env } from "#glitch/env";
import { OpenRouterQuota } from "#glitch/integrations/openrouter-quota";
import { trimToLastSentence } from "#glitch/utils/trim-sentence";
import { CLOUDFLARE_MODELS } from "#shared/ai/cloudflare-models";
import { createNeuronBudget } from "#shared/ai/neuron-budget";
import { AiStats } from "#shared/stats/database";
import { generateText } from "ai";
import { Clock, Context, Effect, Layer, Option, Redacted, Schema } from "effect";

const BAZAARLINK_BASE_URL = "https://api.bazaarlink.ai/v1";
const BAZAARLINK_MODEL = "qwen/qwen3.7-flash:free";

// Limit what one Cloudflare call can cost: a short answer and only the end of the conversation (the latest message):
const CLOUDFLARE_MAX_OUTPUT_TOKENS = 200;
const CLOUDFLARE_MAX_CONVERSATION_CHARS = 2500;
// Cautious estimate of characters per token, to reserve neurons before a call:
const CHARS_PER_TOKEN_ESTIMATE = 3;

const REQUEST_TIMEOUT = "45 seconds";
// OpenRouter models may be slow, so it gets more time before falling back:
const OPENROUTER_TIMEOUT = "90 seconds";
// Pause a provider after a 429 or 402 without Retry-After, and after any other failure:
const QUOTA_COOLDOWN_MS = 5 * 60 * 1000;
const FAILURE_COOLDOWN_MS = 60 * 1000;

export class AiChatError extends Schema.TaggedError<AiChatError>()("AiChatError", {
  message: Schema.String,
  cause: Schema.Defect(),
  /** How long the failing provider is skipped */
  retryAfterMs: Schema.Number
}) {}

const ChatCompletion = Schema.Struct({
  choices: Schema.Array(
    Schema.Struct({
      message: Schema.Struct({ content: Schema.String }),
      finish_reason: Schema.optionalKey(Schema.NullOr(Schema.String))
    })
  ),
  usage: Schema.optionalKey(
    Schema.Struct({
      prompt_tokens: Schema.Number,
      completion_tokens: Schema.Number
    })
  )
});

type ChatInput = {
  instructions: string;
  conversation: string;
};
type ChatOutput = {
  text: string;
  /** True when the provider stopped the reply because of the token limit */ truncated: boolean;
  inputTokens: number | undefined;
  outputTokens: number | undefined;
  /** Neurons spent, when the provider bills in neurons */ neurons?: number;
  usage: string;
  /** Model that answered, when the provider chooses it for each call */ model?: string;
};
type Provider = {
  name: string;
  /** Library used to call the provider, for the statistics */
  sdk: string;
  model: string;
  /** Cheap check made before trying the provider */
  isAvailable: Effect.Effect<boolean>;
  generate: (input: ChatInput) => Effect.Effect<ChatOutput, AiChatError>;
};

/** Call an OpenAI-compatible chat completions endpoint and keep any failure as a typed error with its cooldown */
const callOpenAiCompatible = (request: { name: string; url: string; apiKey: string; body: Record<string, unknown> }) =>
  Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      try: (signal) =>
        fetch(request.url, {
          method: "POST",
          signal,
          headers: {
            authorization: `Bearer ${request.apiKey}`,
            "content-type": "application/json"
          },
          body: JSON.stringify(request.body)
        }),
      catch: (cause) =>
        new AiChatError({
          message: `${request.name} request failed`,
          cause,
          retryAfterMs: FAILURE_COOLDOWN_MS
        })
    });

    // Turn HTTP errors into typed failures, with a longer pause for quota errors:
    if (!response.ok) {
      const isQuotaError = response.status === 429 || response.status === 402;
      const retryAfterSeconds = Number(response.headers.get("retry-after"));
      const retryAfterMs = isQuotaError ? (retryAfterSeconds > 0 ? retryAfterSeconds * 1000 : QUOTA_COOLDOWN_MS) : FAILURE_COOLDOWN_MS;
      return yield* new AiChatError({
        message: `${request.name} answered HTTP ${String(response.status)}`,
        cause: new Error(`HTTP ${String(response.status)}`),
        retryAfterMs
      });
    }

    // Parse the body (some gateways answer HTTP 200 with an error object instead of a completion):
    const text = yield* Effect.tryPromise({
      try: () => response.text(),
      catch: (cause) =>
        new AiChatError({
          message: `${request.name} response unreadable`,
          cause,
          retryAfterMs: FAILURE_COOLDOWN_MS
        })
    });
    const completion = yield* Effect.try({
      try: () => JSON.parse(text) as unknown,
      catch: (cause) =>
        new AiChatError({
          message: `${request.name} returned invalid JSON`,
          cause,
          retryAfterMs: FAILURE_COOLDOWN_MS
        })
    }).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(ChatCompletion)),
      Effect.mapError((cause) =>
        cause instanceof AiChatError
          ? cause
          : new AiChatError({
              message: `${request.name} returned an unexpected response`,
              cause,
              retryAfterMs: FAILURE_COOLDOWN_MS
            })
      )
    );

    const content = completion.choices[0]?.message.content.trim() ?? "";

    if (content === "") return yield* new AiChatError({
      message: `${request.name} returned an empty reply`,
      cause: new Error("empty reply"),
      retryAfterMs: FAILURE_COOLDOWN_MS
    });

    const inputTokens = completion.usage?.prompt_tokens;
    const outputTokens = completion.usage?.completion_tokens;
    return {
      text: content,
      truncated: completion.choices[0]?.finish_reason === "length",
      inputTokens,
      outputTokens,
      usage: `${String(inputTokens ?? "n/a")} input tokens | ${String(outputTokens ?? "n/a")} output tokens`
    } satisfies ChatOutput;
  }).pipe(
    Effect.timeoutOrElse({
      duration: REQUEST_TIMEOUT,
      orElse: () =>
        Effect.fail(
          new AiChatError({
            message: `${request.name} request timed out`,
            cause: new Error("timeout"),
            retryAfterMs: FAILURE_COOLDOWN_MS
          })
        )
    })
  );

/**
 * Our own chat client: asks OpenRouter first, then BazaarLink, then Cloudflare Workers AI,
 * and skips every provider that is exhausted, paused after a failure or not configured
 */
export class AiChat extends Context.Service<
  AiChat,
  {
    /** True when at least one provider can currently be tried */
    readonly isAvailable: Effect.Effect<boolean>;
    /** Generate a reply with the first provider that works, and name the provider that answered */
    readonly generate: (input: ChatInput) => Effect.Effect<
      {
        text: string;
        provider: string;
        model: string;
        usage: string;
        inputTokens: number;
        outputTokens: number;
      },
      AiChatError
    >;
  }
>()("discord-agent/integrations/AiChat") {
  public static readonly layer = Layer.effect(
    AiChat,
    Effect.gen(function* () {
      const openRouterModel = yield* AiModel;
      const quota = yield* OpenRouterQuota;
      const stats = yield* AiStats;
      const BAZAARLINK_API_KEY = yield* env.GLITCH_BAZAARLINK_API_KEY;
      const CLOUDFLARE_ACCOUNT_ID = yield* env.CLOUDFLARE_ACCOUNT_ID;
      const CLOUDFLARE_API_TOKEN = yield* env.CLOUDFLARE_API_TOKEN;

      // Restore the neurons already spent today (UTC) from the statistics, so a restart does not reset the budget:
      const startedAt = yield* Clock.currentTimeMillis;
      const todayStart = startedAt - (startedAt % (24 * 60 * 60 * 1000));
      const neuronsSpentToday = yield* stats
        .neuronsSince(todayStart)
        .pipe(Effect.catch((error) => Effect.as(Effect.logWarning(`Could not restore the neurons spent today: ${error.message}`), 0)));
      const cloudflareBudget = createNeuronBudget(yield* env.GLITCH_CLOUDFLARE_DAILY_NEURON_BUDGET, startedAt, neuronsSpentToday);

      const providers: Provider[] = [];

      // 1. OpenRouter, through the AI SDK (its quota errors are already reported to the quota state by the provider fetch hook):
      providers.push({
        name: "openrouter",
        sdk: "ai-sdk",
        model: openRouterModel.modelId,
        isAvailable: Effect.map(quota.isExhausted, (exhausted) => !exhausted),
        generate: (input) =>
          Effect.tryPromise({
            try: (signal) =>
              generateText({
                model: openRouterModel,
                abortSignal: signal,
                instructions: input.instructions,
                messages: [
                  {
                    role: "user",
                    content: input.conversation
                  }
                ]
              }),
            catch: (cause) =>
              new AiChatError({
                message: "OpenRouter request failed",
                cause,
                retryAfterMs: FAILURE_COOLDOWN_MS
              })
          }).pipe(
            Effect.timeoutOrElse({
              duration: OPENROUTER_TIMEOUT,
              orElse: () =>
                Effect.fail(
                  new AiChatError({
                    message: "OpenRouter request timed out",
                    cause: new Error("timeout"),
                    retryAfterMs: FAILURE_COOLDOWN_MS
                  })
                )
            }),
            Effect.map((result) => ({
              text: result.text.trim(),
              truncated: result.finishReason === "length",
              inputTokens: result.usage.inputTokens,
              outputTokens: result.usage.outputTokens,
              usage: aiUsage.formatTokens(result.usage)
            }))
          )
      });

      // 2. BazaarLink, when its key is set:
      if (Option.isSome(BAZAARLINK_API_KEY)) {
        providers.push({
          name: "bazaarlink",
          sdk: "fetch",
          model: BAZAARLINK_MODEL,
          isAvailable: Effect.succeed(true),
          generate: (input) =>
            callOpenAiCompatible({
              name: "BazaarLink",
              url: `${BAZAARLINK_BASE_URL}/chat/completions`,
              apiKey: Redacted.value(BAZAARLINK_API_KEY.value),
              body: {
                model: BAZAARLINK_MODEL,
                messages: [
                  {
                    role: "system",
                    content: input.instructions
                  },
                  {
                    role: "user",
                    content: input.conversation
                  }
                ]
              }
            })
        });
      }

      // 3. Cloudflare Workers AI, when its keys are set, within a daily neuron budget:
      if (Option.isSome(CLOUDFLARE_ACCOUNT_ID) && Option.isSome(CLOUDFLARE_API_TOKEN)) {
        providers.push({
          name: "cloudflare",
          sdk: "fetch",
          model: CLOUDFLARE_MODELS[0].id,
          isAvailable: Effect.map(Clock.currentTimeMillis, (now) => cloudflareBudget.hasRoom(now)),
          generate: Effect.fn("AiChat.cloudflare")(function* (input) {
            // Keep only the end of the conversation:
            const conversation = input.conversation.slice(-CLOUDFLARE_MAX_CONVERSATION_CHARS);
            const estimatedInputTokens = Math.ceil((input.instructions.length + conversation.length) / CHARS_PER_TOKEN_ESTIMATE);

            // Try each model in order and move to the next one when it fails or answers nothing:
            let lastError: AiChatError | undefined;

            for (const cloudflareModel of CLOUDFLARE_MODELS) {
              // Reserve the worst-case cost before calling:
              const reservedNeurons =
                estimatedInputTokens * cloudflareModel.neuronsPerInputToken + CLOUDFLARE_MAX_OUTPUT_TOKENS * cloudflareModel.neuronsPerOutputToken;
              const reservedAt = yield* Clock.currentTimeMillis;

              if (!cloudflareBudget.reserve(reservedAt, reservedNeurons)) {
                return yield* new AiChatError({
                  message: "Cloudflare daily neuron budget reached",
                  cause: new Error("budget"),
                  retryAfterMs: FAILURE_COOLDOWN_MS
                });
              }

              // Call the model, then replace the reservation by the real cost (or release it on failure):
              const output = yield* callOpenAiCompatible({
                name: "Cloudflare",
                url: `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID.value}/ai/v1/chat/completions`,
                apiKey: Redacted.value(CLOUDFLARE_API_TOKEN.value),
                body: {
                  model: cloudflareModel.id,
                  max_tokens: CLOUDFLARE_MAX_OUTPUT_TOKENS,
                  messages: [
                    {
                      role: "system",
                      content: input.instructions
                    },
                    {
                      role: "user",
                      content: conversation
                    }
                  ]
                }
              }).pipe(
                Effect.onError(() => Effect.flatMap(Clock.currentTimeMillis, (now) => Effect.sync(() => cloudflareBudget.settle(now, reservedNeurons, 0)))),
                Effect.catch((error) =>
                  Effect.as(Effect.logWarning(`Cloudflare model ${cloudflareModel.id} failed, trying the next one: ${error.message}`), error)
                )
              );

              if (output instanceof AiChatError) {
                lastError = output;
                continue;
              }

              const actualNeurons =
                output.inputTokens === undefined || output.outputTokens === undefined
                  ? reservedNeurons
                  : output.inputTokens * cloudflareModel.neuronsPerInputToken + output.outputTokens * cloudflareModel.neuronsPerOutputToken;
              cloudflareBudget.settle(yield* Clock.currentTimeMillis, reservedNeurons, actualNeurons);
              yield* Effect.logInfo(`Cloudflare cost: about ${actualNeurons.toFixed(1)} neurons (${cloudflareModel.id})`);
              return {
                ...output,
                model: cloudflareModel.id,
                neurons: actualNeurons
              };
            }

            return yield* (
              lastError ??
              new AiChatError({
                message: "No Cloudflare model is available",
                cause: new Error("no model"),
                retryAfterMs: FAILURE_COOLDOWN_MS
              })
            );
          })
        });
      }

      // Providers paused after a failure, until this timestamp:
      const pausedUntil = new Map<string, number>();
      const isUsable = (provider: Provider, now: number) => (pausedUntil.get(provider.name) ?? 0) <= now;

      const isAvailable = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;

        for (const provider of providers) {
          if (isUsable(provider, now) && (yield* provider.isAvailable)) return true;
        }

        return false;
      });

      // Save the outcome of one provider attempt (a statistics failure never breaks a reply):
      const saveStats = (
        provider: Provider,
        model: string,
        startedAt: number,
        outcome: Pick<AiRequestRecord, "error" | "inputTokens" | "neurons" | "outputTokens" | "success">
      ) =>
        Effect.gen(function* () {
          const latencyMs = (yield* Clock.currentTimeMillis) - startedAt;
          yield* stats.record({
            createdAt: startedAt,
            provider: provider.name,
            sdk: provider.sdk,
            model,
            latencyMs,
            ...outcome
          });
        }).pipe(Effect.catch((error) => Effect.logWarning(`Could not save the AI request statistics: ${error.message}`)));

      const generate = Effect.fn("AiChat.generate")(function* (input: ChatInput) {
        for (const provider of providers) {
          // Skip providers that are paused or exhausted:
          const now = yield* Clock.currentTimeMillis;

          if (!isUsable(provider, now) || !(yield* provider.isAvailable)) continue;

          // Try the provider, and pause it after a failure before moving on to the next one:
          const output = yield* provider.generate(input).pipe(
            Effect.catch((error) =>
              Effect.gen(function* () {
                pausedUntil.set(provider.name, (yield* Clock.currentTimeMillis) + error.retryAfterMs);
                yield* Effect.logWarning(`AI provider ${provider.name} failed, paused for ${String(Math.round(error.retryAfterMs / 1000))}s: ${error.message}`);
                yield* saveStats(provider, provider.model, now, {
                  success: false,
                  inputTokens: null,
                  outputTokens: null,
                  neurons: null,
                  error: error.message.slice(0, 200)
                });
                return null;
              })
            )
          );

          if (output === null) continue;

          yield* saveStats(provider, output.model ?? provider.model, now, {
            success: true,
            inputTokens: output.inputTokens ?? null,
            outputTokens: output.outputTokens ?? null,
            neurons: output.neurons ?? null,
            error: null
          });
          // A reply cut by the token limit is trimmed back to its last complete sentence:
          return {
            text: output.truncated ? trimToLastSentence(output.text) : output.text,
            provider: provider.name,
            model: output.model ?? provider.model,
            usage: output.usage,
            inputTokens: output.inputTokens ?? 0,
            outputTokens: output.outputTokens ?? 0
          };
        }

        return yield* new AiChatError({
          message: "No AI provider is available",
          cause: new Error("all providers failed or unavailable"),
          retryAfterMs: FAILURE_COOLDOWN_MS
        });
      });

      return AiChat.of({ isAvailable, generate });
    })
  );
}

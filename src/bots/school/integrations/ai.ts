import type { SchoolDbError } from "#school/integrations/database";
import type { NpcTool, ToolServices } from "#school/npcs/definition";
import type { OutputLanguage } from "#shared/language";
import type { JSONSchema7, LanguageModel } from "ai";
import { schoolEnv } from "#school/env";
import { readConfig } from "#school/features/config/config";
import { SchoolDb } from "#school/integrations/database";
import { findNpc } from "#school/npcs/registry";
import { respondIn } from "#shared/language";
import { AiStats } from "#shared/stats/database";
import { createGateway, generateText, jsonSchema, NoObjectGeneratedError, Output, stepCountIs, tool } from "ai";
import { Clock, Context, Duration, Effect, Layer, Option, Redacted, Schema } from "effect";

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
const MAX_TOOL_STEPS = 4;

export class SchoolAiError extends Schema.TaggedError<SchoolAiError>()("SchoolAiError", {
  message: Schema.String,
  cause: Schema.Defect()
}) {}
/** Raised when the daily request budget of an NPC, or of the whole school, is spent */
export class SchoolAiBudgetError extends Schema.TaggedError<SchoolAiBudgetError>()("SchoolAiBudgetError", { message: Schema.String }) {}

export type SchoolAiResult = {
  text: string;
  inputTokens: number;
  outputTokens: number;
};

type GenerateInput = {
  npcId: string;
  instructions: string;
  conversation: string;
  tools?: readonly NpcTool[];
  /** Longest reply the model may write (a few sentences by default) */
  maxOutputTokens?: number;
  /** Skip Cloudflare and use the AI Gateway (a second try after a reply that was not usable) */
  gatewayOnly?: boolean;
  /** Language of the generated content (French by default) */
  outputLanguage?: OutputLanguage;
  /** Maximum time allowed for the model call (60 seconds by default) */
  timeoutMs?: number;
  /** Keep the model's reasoning enabled on the gateway (off by default for chat replies) */
  enableReasoning?: boolean;
};
type Failure = SchoolAiError | SchoolAiBudgetError | SchoolDbError;

// Cloudflare models of the school, tried in this order and priced in neurons per token (Workers AI pricing page, update both together).
// The plain, cheap and fast Llama first; glm-4.7-flash is a reasoning model (it thinks before answering, so it can be slow), so it only takes over when the Llama fails:
const SCHOOL_MODELS = [
  {
    id: "@cf/meta/llama-3.1-8b-instruct-fp8-fast",
    neuronsPerInputToken: 4119 / 1_000_000,
    neuronsPerOutputToken: 34_868 / 1_000_000
  },
  {
    id: "@cf/zai-org/glm-4.7-flash",
    neuronsPerInputToken: 5500 / 1_000_000,
    neuronsPerOutputToken: 36_400 / 1_000_000
  }
] as const;
const DEFAULT_MAX_OUTPUT_TOKENS = 400;
// Cautious estimate of characters per token, to check the neuron budget before a call:
const CHARS_PER_TOKEN_ESTIMATE = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

const today = (now: number) => new Date(now).toISOString().slice(0, 10);

const instructionsFor = (input: GenerateInput) => `${input.instructions}\n\n${respondIn(input.outputLanguage)} Never mix two languages in one message.`;

const requestTimeout = (input: GenerateInput) => Duration.millis(input.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS);

/** Keep the first JSON object of a model reply, which may be wrapped in a code fence or in prose */
/** Drop a speaker label the model writes in front of its own line ("Mia : Salut" becomes "Salut"), copying the conversation format */
export const stripSpeakerLabel = (text: string, names: readonly string[]) => {
  const escaped = names.map((name) => name.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)).join("|");
  return text.replace(new RegExp(String.raw`^\W{0,3}(?:${escaped})\W{0,3}\s*:\s*`, "iu"), "").trim();
};

export const extractJsonObject = (text: string) => {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  return start === -1 || end <= start ? text : text.slice(start, end + 1);
};

const ChatCompletion = Schema.Struct({
  choices: Schema.Array(
    Schema.Struct({
      message: Schema.Struct({
        content: Schema.optionalKey(Schema.NullOr(Schema.String)),
        tool_calls: Schema.optionalKey(
          Schema.Array(
            Schema.Struct({
              id: Schema.String,
              function: Schema.Struct({
                name: Schema.String,
                arguments: Schema.String
              })
            })
          )
        )
      })
    })
  ),
  usage: Schema.optionalKey(
    Schema.Struct({
      prompt_tokens: Schema.Number,
      completion_tokens: Schema.Number
    })
  )
});

/** The school's own AI client: Cloudflare Workers AI first (within a daily neuron budget), then the Vercel AI Gateway, with a daily request budget per NPC and for the whole school */
export class SchoolAi extends Context.Service<
  SchoolAi,
  {
    /** Generate text, letting the model call the given tools (at most a few steps) */
    readonly generate: (input: GenerateInput) => Effect.Effect<SchoolAiResult, Failure, ToolServices>;
    /** Generate one JSON object and decode it with a schema */
    readonly generateJson: <S extends Schema.Constraint>(
      input: Omit<GenerateInput, "tools"> & {
        schema: S;
      }
    ) => Effect.Effect<S["Type"], Failure, ToolServices>;
  }
>()("discord-agent/school/SchoolAi") {
  public static readonly layer = Layer.effect(
    SchoolAi,
    Effect.gen(function* () {
      const db = yield* SchoolDb;
      const stats = yield* AiStats;
      const disabled = yield* schoolEnv.SCHOOL_DISABLE_AI;
      const modelId = yield* schoolEnv.SCHOOL_AI_MODEL;
      const gatewayKey = yield* schoolEnv.SCHOOL_GATEWAY_API_KEY;
      const cloudflareAccount = yield* schoolEnv.CLOUDFLARE_ACCOUNT_ID;
      const cloudflareToken = yield* schoolEnv.CLOUDFLARE_API_TOKEN;

      // The Vercel AI Gateway (used when Cloudflare is not configured, spent or failing):
      const gatewayModel: LanguageModel | undefined = Option.isSome(gatewayKey)
        ? createGateway({ apiKey: Redacted.value(gatewayKey.value) })(modelId)
        : undefined;
      const cloudflareReady = Option.isSome(cloudflareAccount) && Option.isSome(cloudflareToken);

      // Refuse the request when a daily budget is spent, otherwise count it before calling the model:
      const takeBudget = Effect.fn("SchoolAi.takeBudget")(function* (npcId: string) {
        const { aiDailyPerNpc: perNpcLimit, aiDailyTotal: totalLimit } = yield* readConfig().pipe(Effect.provideService(SchoolDb, db));
        const day = today(yield* Clock.currentTimeMillis);
        const total = yield* db.get<{
          requests: number;
        }>("SELECT COALESCE(SUM(requests), 0) AS requests FROM ai_usage_school WHERE day = ?", day);

        if ((total?.requests ?? 0) >= totalLimit) return yield* new SchoolAiBudgetError({ message: "The daily AI budget of the school is spent" });

        const own = yield* db.get<{
          requests: number;
        }>("SELECT requests FROM ai_usage_school WHERE day = ? AND npc_id = ?", day, npcId);

        if ((own?.requests ?? 0) >= perNpcLimit) return yield* new SchoolAiBudgetError({ message: `The daily AI budget of ${npcId} is spent` });

        yield* db.run(
          "INSERT INTO ai_usage_school (day, npc_id, requests) VALUES (?, ?, 1) ON CONFLICT (day, npc_id) DO UPDATE SET requests = requests + 1",
          day,
          npcId
        );
        return day;
      });

      // Save the outcome of one attempt (a statistics failure never breaks a reply):
      const saveStats = (
        entry: {
          provider: string;
          sdk: string;
          model: string;
          startedAt: number;
        } & (
          | {
              success: false;
              error: string;
            }
          | {
              success: true;
              inputTokens: number;
              outputTokens: number;
              neurons: number | null;
            }
        )
      ) =>
        Effect.gen(function* () {
          const latencyMs = (yield* Clock.currentTimeMillis) - entry.startedAt;
          yield* stats.record({
            createdAt: entry.startedAt,
            provider: entry.provider,
            sdk: entry.sdk,
            model: entry.model,
            latencyMs,
            ...(entry.success
              ? { success: true, inputTokens: entry.inputTokens, outputTokens: entry.outputTokens, neurons: entry.neurons, error: null }
              : { success: false, inputTokens: null, outputTokens: null, neurons: null, error: entry.error.slice(0, 200) })
          });
        }).pipe(Effect.catch((error) => Effect.logWarning(`Could not save the AI request statistics: ${error.message}`)));

      // Cloudflare Workers AI: the first model that answers, the tools run in a few steps, the neurons counted from the token usage:
      const viaCloudflare = Effect.fn("SchoolAi.cloudflare")(function* (input: GenerateInput) {
        if (!cloudflareReady) return yield* new SchoolAiError({
          message: "Cloudflare is not configured",
          cause: new Error("no keys")
        });

        const { neuronsDaily } = yield* readConfig().pipe(Effect.provideService(SchoolDb, db));
        const maxOutputTokens = input.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
        const estimatedInputTokens = Math.ceil((input.instructions.length + input.conversation.length) / CHARS_PER_TOKEN_ESTIMATE);

        // Tools of the NPC, each run inside the application context:
        const context = yield* Effect.context<ToolServices>();
        const tools = input.tools ?? [];
        const toolDefinitions = tools.map((npcTool) => {
          const document = Schema.toJsonSchemaDocument(npcTool.parameters);
          const parameters = Object.keys(document.definitions).length > 0 ? { ...document.schema, $defs: document.definitions } : document.schema;
          return {
            type: "function",
            function: {
              name: npcTool.name,
              description: npcTool.description,
              parameters
            }
          };
        });

        let lastError: SchoolAiError | undefined;
        let budgetError: SchoolAiBudgetError | undefined;

        for (const model of SCHOOL_MODELS) {
          // Stop when the neurons of the day (counted by every school process in the statistics) would pass the cap:
          const startedAt = yield* Clock.currentTimeMillis;
          const spent = yield* stats.neuronsSince(startedAt - (startedAt % DAY_MS)).pipe(Effect.catch(() => Effect.succeed(0)));
          const worstCase = estimatedInputTokens * model.neuronsPerInputToken + maxOutputTokens * model.neuronsPerOutputToken;

          if (spent + worstCase > neuronsDaily) {
            budgetError = new SchoolAiBudgetError({ message: "The daily Cloudflare neuron budget of the school is reached" });
            continue;
          }

          const messages: Record<string, unknown>[] = [
            {
              role: "system",
              content: instructionsFor(input)
            },
            {
              role: "user",
              content: input.conversation
            }
          ];
          let inputTokens = 0;
          let outputTokens = 0;
          const attempt = Effect.gen(function* () {
            for (let step = 0; step < MAX_TOOL_STEPS; step += 1) {
              const response = yield* Effect.tryPromise({
                try: (signal) =>
                  fetch(`https://api.cloudflare.com/client/v4/accounts/${cloudflareAccount.value}/ai/v1/chat/completions`, {
                    method: "POST",
                    signal,
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: `Bearer ${Redacted.value(cloudflareToken.value)}`
                    },
                    body: JSON.stringify({
                      model: model.id,
                      max_tokens: maxOutputTokens,
                      messages,
                      ...(toolDefinitions.length > 0 && step < MAX_TOOL_STEPS - 1 ? { tools: toolDefinitions } : {})
                    })
                  }),
                catch: (cause) =>
                  new SchoolAiError({
                    message: "Cloudflare request failed",
                    cause
                  })
              });

              if (!response.ok) return yield* new SchoolAiError({
                message: `Cloudflare answered HTTP ${String(response.status)}`,
                cause: new Error(`HTTP ${String(response.status)}`)
              });

              const completion = yield* Effect.tryPromise({
                try: () => response.json(),
                catch: (cause) =>
                  new SchoolAiError({
                    message: "Cloudflare response unreadable",
                    cause
                  })
              }).pipe(
                Effect.flatMap(Schema.decodeUnknownEffect(ChatCompletion)),
                Effect.mapError((cause) =>
                  cause instanceof SchoolAiError
                    ? cause
                    : new SchoolAiError({
                        message: "Cloudflare returned an unexpected response",
                        cause
                      })
                )
              );
              inputTokens += completion.usage?.prompt_tokens ?? 0;
              outputTokens += completion.usage?.completion_tokens ?? 0;
              const message = completion.choices[0]?.message;
              const calls = message?.tool_calls ?? [];

              // No tool call: this is the final reply:
              if (calls.length === 0) {
                const text = (message?.content ?? "").trim();

                if (text === "") return yield* new SchoolAiError({
                  message: "Cloudflare returned an empty reply",
                  cause: new Error("empty reply")
                });

                return text;
              }

              // Run each requested tool and give the results back to the model:
              messages.push({
                role: "assistant",
                content: message?.content ?? null,
                tool_calls: calls.map((call) => ({
                  id: call.id,
                  type: "function",
                  function: call.function
                }))
              });

              for (const call of calls) {
                const npcTool = tools.find((candidate) => candidate.name === call.function.name);
                const result =
                  npcTool === undefined
                    ? Effect.succeed(`Unknown tool: ${call.function.name}`)
                    : (Effect.try({
                        try: () => JSON.parse(call.function.arguments) as unknown,
                        catch: (cause) => cause
                      }).pipe(
                        Effect.flatMap((args) => Schema.decodeUnknownEffect(npcTool.parameters)(args)),
                        Effect.flatMap((decoded) => npcTool.execute(decoded, { npcId: input.npcId })),
                        Effect.catch((error) => Effect.succeed(`Tool error: ${error instanceof Error ? error.message : String(error)}`))
                      ) as Effect.Effect<string, never, ToolServices>);
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content: yield* result.pipe(Effect.provideContext(context))
                });
              }
            }

            return yield* new SchoolAiError({
              message: "Cloudflare used every tool step without a reply",
              cause: new Error("tool loop")
            });
          }).pipe(
            Effect.timeoutOrElse({
              duration: requestTimeout(input),
              orElse: () =>
                Effect.fail(
                  new SchoolAiError({
                    message: "Cloudflare request timed out",
                    cause: new Error("timeout")
                  })
                )
            })
          );

          const outcome = yield* Effect.result(attempt);
          const neurons = inputTokens * model.neuronsPerInputToken + outputTokens * model.neuronsPerOutputToken;

          if (outcome._tag === "Failure") {
            lastError = outcome.failure;
            yield* saveStats({
              provider: "cloudflare",
              sdk: "fetch",
              model: model.id,
              startedAt,
              success: false,
              error: outcome.failure.message
            });
            yield* Effect.logWarning(`Cloudflare model ${model.id} failed, trying the next one: ${outcome.failure.message}`);
            continue;
          }

          yield* saveStats({
            provider: "cloudflare",
            sdk: "fetch",
            model: model.id,
            startedAt,
            success: true,
            inputTokens,
            outputTokens,
            neurons
          });
          return {
            text: outcome.success,
            inputTokens,
            outputTokens
          } satisfies SchoolAiResult;
        }

        return yield* (
          lastError ??
          budgetError ??
          new SchoolAiError({
            message: "No Cloudflare model is available",
            cause: new Error("no model")
          })
        );
      });

      // The Vercel AI Gateway, with the tools run by the AI SDK:
      const viaGateway = Effect.fn("SchoolAi.gateway")(function* (input: GenerateInput) {
        if (gatewayModel === undefined) return yield* new SchoolAiError({
          message: "SCHOOL_GATEWAY_API_KEY is not set",
          cause: new Error("no key")
        });

        const startedAt = yield* Clock.currentTimeMillis;
        const context = yield* Effect.context<ToolServices>();
        const run = Effect.runPromiseWith(context);
        const tools = Object.fromEntries(
          (input.tools ?? []).map((npcTool) => {
            const document = Schema.toJsonSchemaDocument(npcTool.parameters);
            const parameters = Object.keys(document.definitions).length > 0 ? { ...document.schema, $defs: document.definitions } : document.schema;
            return [
              npcTool.name,
              tool({
                description: npcTool.description,
                inputSchema: jsonSchema(parameters as JSONSchema7),
                execute: (args: unknown) =>
                  run(
                    Schema.decodeUnknownEffect(npcTool.parameters)(args).pipe(
                      Effect.flatMap((decoded) => npcTool.execute(decoded, { npcId: input.npcId })),
                      Effect.catch((error) => Effect.succeed(`Tool error: ${error instanceof Error ? error.message : String(error)}`))
                    ) as Effect.Effect<string, never, never>
                  )
              })
            ];
          })
        );

        const outcome = yield* Effect.result(
          Effect.tryPromise({
            try: (signal) =>
              generateText({
                model: gatewayModel,
                abortSignal: signal,
                instructions: instructionsFor(input),
                messages: [
                  {
                    role: "user",
                    content: input.conversation
                  }
                ],
                ...(input.enableReasoning === true ? {} : { reasoning: "none" as const }),
                ...(Object.keys(tools).length > 0 ? { tools, stopWhen: stepCountIs(MAX_TOOL_STEPS) } : {})
              }),
            catch: (cause) =>
              new SchoolAiError({
                message: "School AI request failed",
                cause
              })
          }).pipe(
            Effect.timeoutOrElse({
              duration: requestTimeout(input),
              orElse: () =>
                Effect.fail(
                  new SchoolAiError({
                    message: "School AI request timed out",
                    cause: new Error("timeout")
                  })
                )
            })
          )
        );

        if (outcome._tag === "Failure") {
          yield* saveStats({
            provider: "gateway",
            sdk: "ai-sdk",
            model: modelId,
            startedAt,
            success: false,
            error: outcome.failure.message
          });
          return yield* outcome.failure;
        }

        const inputTokens = outcome.success.usage.inputTokens ?? 0;
        const outputTokens = outcome.success.usage.outputTokens ?? 0;
        yield* saveStats({
          provider: "gateway",
          sdk: "ai-sdk",
          model: modelId,
          startedAt,
          success: true,
          inputTokens,
          outputTokens,
          neurons: null
        });
        return {
          text: outcome.success.text.trim(),
          inputTokens,
          outputTokens
        } satisfies SchoolAiResult;
      });

      const cleanLabel = (npcId: string, result: SchoolAiResult) => {
        const npc = findNpc(npcId);
        return npc === undefined ? result : { ...result, text: stripSpeakerLabel(result.text, [npc.displayName, npc.id]) };
      };

      const generate = Effect.fn("SchoolAi.generate")(function* (input: GenerateInput) {
        if (disabled) return {
          text: "(IA désactivée)",
          inputTokens: 0,
          outputTokens: 0
        } satisfies SchoolAiResult;
        if (!cloudflareReady && gatewayModel === undefined) return yield* new SchoolAiError({
          message: "Neither Cloudflare nor SCHOOL_GATEWAY_API_KEY is set: the school has no AI model",
          cause: new Error("no key")
        });

        yield* takeBudget(input.npcId);

        // Cloudflare first, then the gateway when Cloudflare is missing, spent or failing:
        if (cloudflareReady && input.gatewayOnly !== true) {
          const cloudflare = yield* Effect.result(viaCloudflare(input));

          if (cloudflare._tag === "Success") return cleanLabel(input.npcId, cloudflare.success);
          if (gatewayModel === undefined) return yield* cloudflare.failure;

          yield* Effect.logWarning(`Cloudflare unavailable, using the AI Gateway: ${cloudflare.failure.message}`);
        }

        return cleanLabel(input.npcId, yield* viaGateway(input));
      });

      const generateJson = Effect.fn("SchoolAi.generateJson")(function* <S extends Schema.Constraint>(
        input: Omit<GenerateInput, "tools"> & {
          schema: S;
        }
      ) {
        // Structured output through the AI Gateway: the model is forced to follow the JSON schema, then the reply is checked again with the schema:
        const structured = Effect.fn("SchoolAi.generateJson.structured")(function* () {
          if (gatewayModel === undefined) return yield* new SchoolAiError({
            message: "SCHOOL_GATEWAY_API_KEY is not set",
            cause: new Error("no key")
          });

          yield* takeBudget(input.npcId);
          const startedAt = yield* Clock.currentTimeMillis;
          const document = Schema.toJsonSchemaDocument(input.schema);
          const schema = Object.keys(document.definitions).length > 0 ? { ...document.schema, $defs: document.definitions } : document.schema;
          const outcome = yield* Effect.result(
            Effect.tryPromise({
              try: (signal) =>
                generateText({
                  model: gatewayModel,
                  abortSignal: signal,
                  instructions: instructionsFor(input),
                  messages: [
                    {
                      role: "user",
                      content: input.conversation
                    }
                  ],
                  maxOutputTokens: input.maxOutputTokens ?? 600,
                  ...(input.enableReasoning === true ? {} : { reasoning: "none" as const }),
                  output: Output.object({ schema: jsonSchema(schema as JSONSchema7) })
                }),
              catch: (cause) =>
                new SchoolAiError({
                  message: "School AI structured request failed",
                  cause
                })
            }).pipe(
              Effect.timeoutOrElse({
                duration: requestTimeout(input),
                orElse: () =>
                  Effect.fail(
                    new SchoolAiError({
                      message: "School AI request timed out",
                      cause: new Error("timeout")
                    })
                  )
              })
            )
          );

          if (outcome._tag === "Failure") {
            yield* saveStats({
              provider: "gateway",
              sdk: "ai-sdk",
              model: modelId,
              startedAt,
              success: false,
              error: outcome.failure.message
            });
            const cause = outcome.failure.cause;

            if (!NoObjectGeneratedError.isInstance(cause)) {
              yield* Effect.logWarning(`Structured output failed: ${String(cause).slice(0, 500)}`);
              return yield* outcome.failure;
            }
            // The model answered but the SDK could not parse it (a code fence, a text around, a cut reply): try to read the JSON out of the raw text:
            const raw = cause.text ?? "";
            yield* Effect.logWarning(
              `Structured output not parsed (finish: ${String(cause.finishReason)}, ${String(raw.length)} characters): start ${JSON.stringify(raw.slice(0, 200))} end ${JSON.stringify(raw.slice(-200))}`
            );
            return yield* (
              Schema.decodeUnknownEffect(Schema.fromJsonString(input.schema))(extractJsonObject(raw)) as Effect.Effect<S["Type"], Schema.SchemaError>
            ).pipe(
              Effect.tapError((error) => Effect.logWarning(`Raw reply refused by the schema: ${error.message.slice(0, 500)}`)),
              Effect.mapError(
                (error) =>
                  new SchoolAiError({
                    message: "The model reply does not match the schema",
                    cause: error
                  })
              )
            );
          }

          yield* saveStats({
            provider: "gateway",
            sdk: "ai-sdk",
            model: modelId,
            startedAt,
            success: true,
            inputTokens: outcome.success.usage.inputTokens ?? 0,
            outputTokens: outcome.success.usage.outputTokens ?? 0,
            neurons: null
          });
          return yield* (Schema.decodeUnknownEffect(input.schema)(outcome.success.output) as Effect.Effect<S["Type"], Schema.SchemaError>).pipe(
            Effect.tapError((cause) => Effect.logWarning(`Structured reply refused by the schema: ${cause.message.slice(0, 500)}`)),
            Effect.mapError(
              (cause) =>
                new SchoolAiError({
                  message: "The model reply does not match the schema",
                  cause
                })
            )
          );
        });

        // Plain text JSON from Cloudflare (cheap), unless the caller wants the structured output; a failure falls back on the structured output:
        const fromText = Effect.fn("SchoolAi.generateJson.text")(function* () {
          const result = yield* generate({
            ...input,
            maxOutputTokens: input.maxOutputTokens ?? 600,
            instructions: `${input.instructions}\n\nReply only with a valid JSON object, without any surrounding text or code fence.`
          });
          const json = extractJsonObject(result.text);
          return yield* (Schema.decodeUnknownEffect(Schema.fromJsonString(input.schema))(json) as Effect.Effect<S["Type"], Schema.SchemaError>).pipe(
            Effect.tapError((cause) => Effect.logWarning(`JSON reply refused: ${cause.message.slice(0, 500)} | start of the reply: ${json.slice(0, 200)}`)),
            Effect.mapError(
              (cause) =>
                new SchoolAiError({
                  message: "The model reply is not the expected JSON",
                  cause
                })
            )
          );
        });

        if (input.gatewayOnly === true) return yield* structured();

        return yield* fromText().pipe(Effect.catchTag("SchoolAiError", (error) => (gatewayModel === undefined ? Effect.fail(error) : structured())));
      });

      return SchoolAi.of({ generate, generateJson });
    })
  );
}

import type { SchoolDbError } from "#school/integrations/school-db.client";
import type { NpcTool, ToolServices } from "#school/sdk/npc";
import type { JSONSchema7, LanguageModel } from "ai";
import { schoolEnv } from "#school/env";
import { readConfig } from "#school/integrations/school-config";
import { SchoolDb } from "#school/integrations/school-db.client";
import { createGateway, generateText, jsonSchema, stepCountIs, tool } from "ai";
import { Clock, Context, Effect, Layer, Option, Redacted, Schema } from "effect";

const REQUEST_TIMEOUT = "60 seconds";
const MAX_TOOL_STEPS = 4;

export class SchoolAiError extends Schema.TaggedError<SchoolAiError>()("SchoolAiError", { message: Schema.String, cause: Schema.Defect() }) {}
/** Raised when the daily request budget of an NPC, or of the whole school, is spent */
export class SchoolAiBudgetError extends Schema.TaggedError<SchoolAiBudgetError>()("SchoolAiBudgetError", { message: Schema.String }) {}

export type SchoolAiResult = { text: string; inputTokens: number; outputTokens: number };

const today = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Keep the first JSON object of a model reply, which may be wrapped in a code fence or in prose */
export const extractJsonObject = (text: string) => {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  return start === -1 || end <= start ? text : text.slice(start, end + 1);
};

/** The school's own AI client: Vercel AI SDK, its own model, and a daily request budget per NPC and for the whole school */
export class SchoolAi extends Context.Service<SchoolAi, {
  /** Generate text, letting the model call the given tools (at most a few steps) */
  readonly generate: (input: { npcId: string; instructions: string; conversation: string; tools?: readonly NpcTool[] }) => Effect.Effect<SchoolAiResult, SchoolAiError | SchoolAiBudgetError | SchoolDbError, ToolServices>;
  /** Generate one JSON object and decode it with a schema */
  readonly generateJson: <S extends Schema.Constraint>(input: { npcId: string; instructions: string; conversation: string; schema: S }) => Effect.Effect<S["Type"], SchoolAiError | SchoolAiBudgetError | SchoolDbError, ToolServices>;
}>()("discord-agent/school/SchoolAi") {
  public static readonly layer = Layer.effect(SchoolAi, Effect.gen(function* () {
    const db = yield* SchoolDb;
    const disabled = yield* schoolEnv.SCHOOL_DISABLE_AI;
    const modelId = yield* schoolEnv.SCHOOL_AI_MODEL;
    const gatewayKey = yield* schoolEnv.AI_GATEWAY_API_KEY;

    // The Vercel AI Gateway (no model without its key, the calls then fail with a clear error):
    const model: LanguageModel | undefined = Option.isSome(gatewayKey) ? createGateway({ apiKey: Redacted.value(gatewayKey.value) })(modelId) : undefined;

    // Refuse the request when a daily budget is spent, otherwise count it before calling the model:
    const takeBudget = Effect.fn("SchoolAi.takeBudget")(function* (npcId: string) {
      const { aiDailyPerNpc: perNpcLimit, aiDailyTotal: totalLimit } = yield* readConfig().pipe(Effect.provideService(SchoolDb, db));
      const day = today(yield* Clock.currentTimeMillis);
      const total = yield* db.get<{ requests: number }>("SELECT COALESCE(SUM(requests), 0) AS requests FROM ai_usage_school WHERE day = ?", day);
      if ((total?.requests ?? 0) >= totalLimit) return yield* new SchoolAiBudgetError({ message: "The daily AI budget of the school is spent" });
      const own = yield* db.get<{ requests: number }>("SELECT requests FROM ai_usage_school WHERE day = ? AND npc_id = ?", day, npcId);
      if ((own?.requests ?? 0) >= perNpcLimit) return yield* new SchoolAiBudgetError({ message: `The daily AI budget of ${npcId} is spent` });
      yield* db.run("INSERT INTO ai_usage_school (day, npc_id, requests) VALUES (?, ?, 1) ON CONFLICT (day, npc_id) DO UPDATE SET requests = requests + 1", day, npcId);
      return day;
    });

    const generate = Effect.fn("SchoolAi.generate")(function* (input: { npcId: string; instructions: string; conversation: string; tools?: readonly NpcTool[] }) {
      if (disabled) return { text: "(IA désactivée)", inputTokens: 0, outputTokens: 0 } satisfies SchoolAiResult;
      if (model === undefined) return yield* new SchoolAiError({ message: "AI_GATEWAY_API_KEY is not set: the school has no AI model", cause: new Error("no key") });
      const day = yield* takeBudget(input.npcId);

      // Let the model call the tools of the NPC, each run inside the application context:
      const context = yield* Effect.context<ToolServices>();
      const run = Effect.runPromiseWith(context);
      const tools = Object.fromEntries((input.tools ?? []).map((npcTool) => {
        const document = Schema.toJsonSchemaDocument(npcTool.parameters);
        const parameters = Object.keys(document.definitions).length > 0 ? { ...document.schema, $defs: document.definitions } : document.schema;
        return [npcTool.name, tool({
          description: npcTool.description,
          inputSchema: jsonSchema(parameters as JSONSchema7),
          execute: (args: unknown) => run(Schema.decodeUnknownEffect(npcTool.parameters)(args).pipe(
            Effect.flatMap((decoded) => npcTool.execute(decoded, { npcId: input.npcId })),
            Effect.catch((error) => Effect.succeed(`Erreur de l'outil : ${error instanceof Error ? error.message : String(error)}`)),
          ) as Effect.Effect<string, never, never>),
        })];
      }));

      const result = yield* Effect.tryPromise({
        try: (signal) => generateText({
          model,
          abortSignal: signal,
          instructions: input.instructions,
          messages: [{ role: "user", content: input.conversation }],
          ...Object.keys(tools).length > 0 ? { tools, stopWhen: stepCountIs(MAX_TOOL_STEPS) } : {},
        }),
        catch: (cause) => new SchoolAiError({ message: "School AI request failed", cause }),
      }).pipe(Effect.timeoutOrElse({
        duration: REQUEST_TIMEOUT,
        orElse: () => Effect.fail(new SchoolAiError({ message: "School AI request timed out", cause: new Error("timeout") })),
      }));

      const inputTokens = result.usage.inputTokens ?? 0;
      const outputTokens = result.usage.outputTokens ?? 0;
      yield* db.run("UPDATE ai_usage_school SET input_tokens = input_tokens + ?, output_tokens = output_tokens + ? WHERE day = ? AND npc_id = ?", inputTokens, outputTokens, day, input.npcId);
      return { text: result.text.trim(), inputTokens, outputTokens } satisfies SchoolAiResult;
    });

    const generateJson = Effect.fn("SchoolAi.generateJson")(function* <S extends Schema.Constraint>(input: { npcId: string; instructions: string; conversation: string; schema: S }) {
      const result = yield* generate({ ...input, instructions: `${input.instructions}\n\nRéponds uniquement avec un objet JSON valide, sans texte autour ni bloc de code.` });
      return yield* (Schema.decodeUnknownEffect(Schema.fromJsonString(input.schema))(extractJsonObject(result.text)) as Effect.Effect<S["Type"], Schema.SchemaError>).pipe(
        Effect.mapError((cause) => new SchoolAiError({ message: "The model reply is not the expected JSON", cause })),
      );
    });

    return SchoolAi.of({ generate, generateJson });
  }));
}

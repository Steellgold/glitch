import type { Config } from "effect";
import { Context, Effect, Layer, Schema } from "effect";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export class StatsError extends Schema.TaggedError<StatsError>()("StatsError", {
  message: Schema.String,
  cause: Schema.Defect()
}) {}

/** Run a synchronous database call and keep its failure as a typed error */
const tryStats = <A>(label: string, call: () => A) =>
  Effect.try({
    try: call,
    catch: (cause) =>
      new StatsError({
        message: `Stats database failed to ${label}`,
        cause
      })
  });

/** One AI request, as stored (no message content, no user or channel information) */
export type AiRequestRecord = {
  /** Epoch milliseconds, UTC */
  createdAt: number;
  provider: string;
  /** Library used to call the provider ("ai-sdk" or "fetch") */
  sdk: string;
  model: string;
  success: boolean;
  /** Token counts, null when the provider did not report them or the request failed */
  inputTokens: number | null;
  outputTokens: number | null;
  /** Neurons spent (Cloudflare only, estimated from the token counts), null otherwise */
  neurons: number | null;
  latencyMs: number;
  /** Short failure description, null on success */
  error: string | null;
};

export const STATS_PERIODS = ["total", "day", "month", "year"] as const;

export type StatsPeriod = (typeof STATS_PERIODS)[number];

export type StatsSummaryRow = {
  period: string;
  provider: string;
  sdk: string;
  model: string;
  requests: number;
  successes: number;
  failures: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  neurons: number;
  avg_latency_ms: number;
};

export type StatsRequestRow = {
  created_at: string;
  provider: string;
  sdk: string;
  model: string;
  success: number;
  input_tokens: number | null;
  output_tokens: number | null;
  neurons: number | null;
  latency_ms: number;
  error: string | null;
};

// Fixed SQL expressions (never built from user input) that turn a timestamp into its period label:
const PERIOD_SQL: Record<StatsPeriod, string> = {
  total: "'total'",
  day: "strftime('%Y-%m-%d', created_at / 1000, 'unixepoch')",
  month: "strftime('%Y-%m', created_at / 1000, 'unixepoch')",
  year: "strftime('%Y', created_at / 1000, 'unixepoch')"
};

/** Open the statistics database (a SQLite file) and create its schema when needed */
export const makeAiStats = (path: string) =>
  Effect.acquireRelease(
    tryStats("open", () => {
      if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
      const database = new DatabaseSync(path);
      database.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS ai_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL,
        provider TEXT NOT NULL,
        sdk TEXT NOT NULL,
        model TEXT NOT NULL,
        success INTEGER NOT NULL,
        input_tokens INTEGER,
        output_tokens INTEGER,
        latency_ms INTEGER NOT NULL,
        error TEXT
      );
      CREATE INDEX IF NOT EXISTS ai_requests_created_at ON ai_requests (created_at);
      CREATE INDEX IF NOT EXISTS ai_requests_provider ON ai_requests (provider);
    `);
      // Add the neurons column to databases created before it existed:
      const columns = database.prepare("PRAGMA table_info(ai_requests)").all();
      if (!columns.some((column) => column.name === "neurons")) database.exec("ALTER TABLE ai_requests ADD COLUMN neurons REAL");
      return database;
    }),
    (database) => Effect.sync(() => database.close())
  ).pipe(
    Effect.map((database) =>
      AiStats.of({
        record: (entry) =>
          tryStats("record a request", () => {
            database
              .prepare(
                "INSERT INTO ai_requests (created_at, provider, sdk, model, success, input_tokens, output_tokens, neurons, latency_ms, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
              )
              .run(
                entry.createdAt,
                entry.provider,
                entry.sdk,
                entry.model,
                entry.success ? 1 : 0,
                entry.inputTokens,
                entry.outputTokens,
                entry.neurons,
                entry.latencyMs,
                entry.error
              );
          }),

        neuronsSince: (since) =>
          tryStats("read the neurons spent", () => {
            const row = database.prepare("SELECT COALESCE(SUM(neurons), 0) AS neurons FROM ai_requests WHERE created_at >= ?").get(since);
            return Number(row?.neurons ?? 0);
          }),

        summary: ({ period, provider }) =>
          tryStats("read the summary", () =>
            database
              .prepare(
                `
    SELECT
      ${PERIOD_SQL[period]} AS period,
      provider,
      sdk,
      model,
      COUNT(*) AS requests,
      SUM(success) AS successes,
      COUNT(*) - SUM(success) AS failures,
      COALESCE(SUM(input_tokens), 0) AS input_tokens,
      COALESCE(SUM(output_tokens), 0) AS output_tokens,
      COALESCE(SUM(input_tokens), 0) + COALESCE(SUM(output_tokens), 0) AS total_tokens,
      COALESCE(SUM(neurons), 0) AS neurons,
      CAST(AVG(latency_ms) AS INTEGER) AS avg_latency_ms
    FROM ai_requests
    WHERE (? IS NULL OR provider = ?)
    GROUP BY period, provider, sdk, model
    ORDER BY period DESC, provider
  `
              )
              .all(provider ?? null, provider ?? null)
              .map((row) => ({ ...row }) as unknown as StatsSummaryRow)
          ),

        requests: ({ provider, limit }) =>
          tryStats("read the requests", () =>
            database
              .prepare(
                `
    SELECT
      strftime('%Y-%m-%dT%H:%M:%SZ', created_at / 1000, 'unixepoch') AS created_at,
      provider, sdk, model, success, input_tokens, output_tokens, neurons, latency_ms, error
    FROM ai_requests
    WHERE (? IS NULL OR provider = ?)
    ORDER BY id DESC
    LIMIT ?
  `
              )
              .all(provider ?? null, provider ?? null, limit ?? -1)
              .map((row) => ({ ...row }) as unknown as StatsRequestRow)
          )
      })
    )
  );

/** Every AI request, saved for good in a SQLite file (put it on a persistent volume to keep it across deployments) */
export class AiStats extends Context.Service<
  AiStats,
  {
    /** Save one AI request */
    readonly record: (entry: AiRequestRecord) => Effect.Effect<void, StatsError>;
    /** Neurons spent by all requests since this epoch millisecond timestamp */
    readonly neuronsSince: (since: number) => Effect.Effect<number, StatsError>;
    /** Totals grouped by period (all time, day, month or year), provider, SDK and model, newest period first */
    readonly summary: (query: { period: StatsPeriod; provider?: string | undefined }) => Effect.Effect<StatsSummaryRow[], StatsError>;
    /** Individual requests, newest first (all of them without a limit) */
    readonly requests: (query: { provider?: string | undefined; limit?: number | undefined }) => Effect.Effect<StatsRequestRow[], StatsError>;
  }
>()("discord-agent/integrations/AiStats") {
  /** The statistics database stored in the SQLite file whose path is read from the configuration */
  public static readonly layerAt = (path: Config.Config<string>) =>
    Layer.effect(
      AiStats,
      Effect.gen(function* () {
        return yield* makeAiStats(yield* path);
      })
    );
}

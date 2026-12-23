import { env } from "#glitch/env";
import { Context, Effect, Layer, Schema } from "effect";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export class ExcludedChannelsError extends Schema.TaggedError<ExcludedChannelsError>()("ExcludedChannelsError", {
  message: Schema.String,
  cause: Schema.Defect()
}) {}

/** Run a synchronous database call and keep its failure as a typed error */
const tryDatabase = <A>(label: string, call: () => A) =>
  Effect.try({
    try: call,
    catch: (cause) =>
      new ExcludedChannelsError({
        message: `Excluded channels database failed to ${label}`,
        cause
      })
  });

/** Open the database (a SQLite file) and create its schema when needed */
export const makeExcludedChannels = (path: string) =>
  Effect.acquireRelease(
    tryDatabase("open", () => {
      if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
      const database = new DatabaseSync(path);
      database.exec("CREATE TABLE IF NOT EXISTS excluded_channels (channel_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);");
      return database;
    }),
    (database) => Effect.sync(() => database.close())
  ).pipe(
    Effect.map((database) =>
      ExcludedChannels.of({
        has: (channelId) =>
          tryDatabase("read a channel", () => database.prepare("SELECT 1 FROM excluded_channels WHERE channel_id = ?").get(channelId) !== undefined),
        toggle: (channelId) =>
          tryDatabase("toggle a channel", () => {
            const removed = database.prepare("DELETE FROM excluded_channels WHERE channel_id = ?").run(channelId);

            if (Number(removed.changes) > 0) return false;

            database.prepare("INSERT INTO excluded_channels (channel_id, created_at) VALUES (?, ?)").run(channelId, Date.now());
            return true;
          }),
        list: () =>
          tryDatabase("list the channels", () =>
            database
              .prepare("SELECT channel_id FROM excluded_channels ORDER BY created_at, rowid")
              .all()
              .map((row) => String(row.channel_id))
          ),
        remove: (channelId) =>
          tryDatabase("remove a channel", () => {
            database.prepare("DELETE FROM excluded_channels WHERE channel_id = ?").run(channelId);
          })
      })
    )
  );

/** Channels where the bot never answers nor acts, saved for good in the same SQLite file as the statistics (a persistent volume keeps it across deployments) */
export class ExcludedChannels extends Context.Service<
  ExcludedChannels,
  {
    /** Whether the bot must stay silent in this channel */
    readonly has: (channelId: string) => Effect.Effect<boolean, ExcludedChannelsError>;
    /** Exclude the channel, or allow it again when it was already excluded; returns whether it is now excluded */
    readonly toggle: (channelId: string) => Effect.Effect<boolean, ExcludedChannelsError>;
    /** Every excluded channel id, oldest exclusion first */
    readonly list: () => Effect.Effect<string[], ExcludedChannelsError>;
    /** Allow the channel again (nothing happens when it was not excluded) */
    readonly remove: (channelId: string) => Effect.Effect<void, ExcludedChannelsError>;
  }
>()("discord-agent/integrations/ExcludedChannels") {
  public static readonly layer = Layer.effect(
    ExcludedChannels,
    Effect.gen(function* () {
      return yield* makeExcludedChannels(yield* env.GLITCH_STATS_DB_PATH);
    })
  );
}

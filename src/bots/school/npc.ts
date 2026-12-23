import { NodeRuntime } from "@effect/platform-node";
import { npcEnv, schoolEnv } from "#school/env";
import { AgentCharter } from "#school/features/charter/charter";
import { messagesTrigger } from "#school/features/chat/messages";
import { spontaneousTrigger } from "#school/features/chat/spontaneous";
import { commandsTrigger } from "#school/features/commands/commands";
import { schoolStatsPalette } from "#school/features/commands/stats-theme";
import { ordersTrigger, verifyCourseChannel } from "#school/features/courses/orders";
import { VoicePlayer } from "#school/features/voice/voice-player";
import { VoiceTts } from "#school/features/voice/voice-tts";
import { SchoolAi } from "#school/integrations/ai";
import { SchoolDb } from "#school/integrations/database";
import { ChannelActivity, CurrentNpc } from "#school/runtime/npc";
import { DiscordClient, tryDiscord } from "#shared/discord/client";
import { DiscordTyping } from "#shared/discord/typing";
import { makeLoggerLayer } from "#shared/logger";
import { makeStatsCommand } from "#shared/stats/command";
import { AiStats } from "#shared/stats/database";
import { trigger, Triggers } from "#shared/triggers";
import { ActivityType, GatewayIntentBits } from "discord.js";
import { Cause, Config, Effect, Layer, Random, Redacted } from "effect";

const loggerLayer = makeLoggerLayer(`school:${process.env.SCHOOL_NPC_ID ?? "npc"}`);

// Exit code that tells the supervisor not to restart the bot (a setting to fix first):
const NO_RESTART_EXIT_CODE = 78;

// Uncaught exception handler (outside any Effect fiber):
process.on("uncaughtException", (error, origin) => {
  Effect.runSync(Effect.logError(`Process Exception: ${origin}`, error).pipe(Effect.provide(loggerLayer)));
  process.exit(1);
});

// One process runs one NPC: the supervisor chose it and gave this process its own token only:
const main = Effect.gen(function* () {
  const npc = yield* CurrentNpc;

  // Register every trigger before connecting, so no startup event is missed:
  yield* messagesTrigger;
  yield* spontaneousTrigger;
  yield* ordersTrigger;

  if (npc.kind === "teacher") {
    yield* commandsTrigger;
    yield* makeStatsCommand({
      providers: ["cloudflare", "gateway"],
      fileNamePrefix: "school",
      palette: schoolStatsPalette
    });
  }

  // Show a custom status in the member list, and change it every half hour:
  const changeStatus = Effect.gen(function* () {
    const client = yield* DiscordClient;

    if (!client.isReady() || npc.statuses === undefined || npc.statuses.length === 0) return;

    const state = npc.statuses[yield* Random.nextIntBetween(0, npc.statuses.length - 1)];
    client.user.setPresence({
      status: "online",
      activities: [
        {
          name: "Custom Status",
          type: ActivityType.Custom,
          state
        }
      ]
    });
  });
  yield* trigger.cron({
    cronName: "school-status",
    cronPattern: "*/30 * * * *",
    triggerAtStartup: false,
    handler: changeStatus
  });

  // Tell the supervisor when connected, and let the teacher check the course channel (nothing is written):
  yield* trigger.discordEvent({
    eventName: "clientReady",
    handler: () =>
      Effect.gen(function* () {
        yield* Effect.logInfo(`${npc.displayName} is ready`);
        yield* Effect.sync(() =>
          process.send?.({
            type: "ready",
            npcId: npc.id
          })
        );
        yield* changeStatus;

        if (npc.kind !== "teacher") return;

        yield* verifyCourseChannel().pipe(
          Effect.tap(() => Effect.logInfo("Course channel verified: threads are allowed")),
          Effect.catch((error) => Effect.logWarning(`No course will be given: ${error.message || String("reason" in error ? error.reason : error)}`))
        );
      })
  });

  // Wait for the supervisor's signal before logging in (the code is loaded by now, so the login is quick):
  yield* Effect.promise(
    () =>
      new Promise<void>((resolve) => {
        process.on("message", (raw) => {
          if (typeof raw === "object" && raw !== null && "type" in raw && raw.type === "go") resolve();
        });
      })
  );

  // Connect to Discord:
  const token = yield* npcEnv.SCHOOL_NPC_TOKEN;
  const client = yield* DiscordClient;
  yield* tryDiscord(() => client.login(Redacted.value(token))).pipe(
    // A missing privileged intent never fixes itself, so say what to do and tell the supervisor not to restart this bot:
    Effect.tapError((error) =>
      String(error.cause).includes("disallowed intents")
        ? Effect.logError(
            `${npc.displayName} cannot start: enable "Message Content Intent" for this bot in the Discord Developer Portal (Bot tab, Privileged Gateway Intents), then redeploy.`
          ).pipe(Effect.andThen(Effect.sync(() => process.exit(NO_RESTART_EXIT_CODE))))
        : Effect.void
    )
  );

  // Run until SIGTERM or SIGINT, then stop listening before the layers drain and close:
  return yield* Effect.never;
});

// Build the clients first so they are released last, after the running tasks finish:
const discordLayer = DiscordClient.layerWith([
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.MessageContent,
  GatewayIntentBits.GuildVoiceStates
]);
const clientsLayer = Layer.mergeAll(
  discordLayer,
  SchoolDb.layer,
  AiStats.layerAt(schoolEnv.SCHOOL_STATS_DB_PATH),
  ChannelActivity.layer,
  CurrentNpc.layer,
  VoiceTts.layer,
  VoicePlayer.layer.pipe(Layer.provide(discordLayer))
);
const servicesLayer = Layer.mergeAll(DiscordTyping.layer, AgentCharter.layer, SchoolAi.layer).pipe(Layer.provideMerge(clientsLayer));
const appLayer = Triggers.layer.pipe(Layer.provideMerge(servicesLayer));

// Validate the whole configuration before building the services, and log fatal failures with the application logger:
Config.all({ ...schoolEnv, ...npcEnv }).pipe(
  Effect.andThen(main.pipe(Effect.scoped, Effect.provide(appLayer))),
  Effect.tapCause((cause) => (Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.logError("School bot stopped after a failure:", cause))),
  Effect.provide(loggerLayer),
  NodeRuntime.runMain({ disableErrorReporting: true })
);

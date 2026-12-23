import { NodeRuntime } from "@effect/platform-node";
import { AiChat } from "#glitch/chat/chat";
import { AiModel } from "#glitch/chat/model";
import { aiReplyTrigger } from "#glitch/chat/reply";
import { cringeMeterCommandTrigger } from "#glitch/commands/cringe-meter";
import { excludeChannelCommandTrigger } from "#glitch/commands/exclude-channel";
import { reincludeChannelCommandTrigger } from "#glitch/commands/reinclude-channel";
import { replyModelCommandTrigger } from "#glitch/commands/reply-model";
import { statsCommandTrigger } from "#glitch/commands/stats";
import { env } from "#glitch/env";
import { openRouterQuotaTrigger } from "#glitch/features/openrouter-quota";
import { discordPresenceTrigger } from "#glitch/features/presence";
import { randomReactionsTrigger } from "#glitch/features/random-reactions";
import { ExcludedChannels } from "#glitch/integrations/excluded-channels";
import { OpenRouterSdk } from "#glitch/integrations/openrouter";
import { OpenRouterQuota } from "#glitch/integrations/openrouter-quota";
import { DiscordClient, tryDiscord } from "#shared/discord/client";
import { DiscordTyping } from "#shared/discord/typing";
import { makeLoggerLayer } from "#shared/logger";
import { AiStats } from "#shared/stats/database";
import { Triggers } from "#shared/triggers";
import { Cause, Config, Effect, Layer, Redacted } from "effect";

const loggerLayer = makeLoggerLayer("glitch");

// Uncaught exception handler (outside any Effect fiber):
process.on("uncaughtException", (error, origin) => {
  Effect.runSync(Effect.logError(`Process Exception: ${origin}`, error).pipe(Effect.provide(loggerLayer)));
  process.exit(1);
});

const main = Effect.gen(function* () {
  // Register every trigger before connecting, so no startup event is missed:
  yield* discordPresenceTrigger;
  yield* aiReplyTrigger;
  yield* randomReactionsTrigger;
  yield* replyModelCommandTrigger;
  yield* openRouterQuotaTrigger;
  yield* statsCommandTrigger;
  yield* excludeChannelCommandTrigger;
  yield* reincludeChannelCommandTrigger;
  yield* cringeMeterCommandTrigger;

  // Connect to Discord:
  const botToken = yield* env.GLITCH_BOT_TOKEN;
  const client = yield* DiscordClient;
  yield* tryDiscord(() => client.login(Redacted.value(botToken)));

  // Run until SIGTERM or SIGINT, then stop listening before the layers drain and close:
  return yield* Effect.never;
});

// Build the clients first so they are released last, after the running tasks finish:
const clientsLayer = Layer.mergeAll(
  DiscordClient.layer,
  OpenRouterSdk.layer,
  OpenRouterQuota.layer,
  AiStats.layerAt(env.GLITCH_STATS_DB_PATH),
  ExcludedChannels.layer,
);
const aiLayer = AiChat.layer.pipe(Layer.provide(AiModel.layer));
const servicesLayer = Layer.mergeAll(DiscordTyping.layer, aiLayer).pipe(Layer.provideMerge(clientsLayer));
const appLayer = Triggers.layer.pipe(Layer.provideMerge(servicesLayer));

// Validate the whole configuration before building the services, and log fatal failures with the application logger:
Config.all(env).pipe(
  Effect.andThen(main.pipe(Effect.scoped, Effect.provide(appLayer))),
  Effect.tapCause((cause) => Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.logError("Application stopped after a failure:", cause)),
  Effect.provide(loggerLayer),
  NodeRuntime.runMain({ disableErrorReporting: true }),
);

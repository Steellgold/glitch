import { NodeRuntime } from "@effect/platform-node";
import { DiscordClient, tryDiscord } from "#core/discord.client";
import { DiscordTyping } from "#core/discord.helper-typing";
import { loggerLayer } from "#core/logger";
import { AiStats } from "#core/stats.client";
import { Triggers } from "#core/trigger";
import { env } from "#glitch/env";
import { AiChat } from "#glitch/integrations/ai-chat.client";
import { AiModel } from "#glitch/integrations/ai-sdk.client";
import { ExcludedChannels } from "#glitch/integrations/excluded-channels.client";
import { OpenRouterSdk } from "#glitch/integrations/openrouter.client";
import { OpenRouterQuota } from "#glitch/integrations/openrouter.helper-quota";
import { aiReplyTrigger } from "#glitch/triggers/ai-reply";
import { cringeMeterCommandTrigger } from "#glitch/triggers/cringe-meter-command";
import { discordPresenceTrigger } from "#glitch/triggers/discord-presence";
import { excludeChannelCommandTrigger } from "#glitch/triggers/exclude-channel-command";
import { openRouterQuotaTrigger } from "#glitch/triggers/openrouter-quota";
import { randomReactionsTrigger } from "#glitch/triggers/random-reactions";
import { reincludeChannelCommandTrigger } from "#glitch/triggers/reinclude-channel-command";
import { replyModelCommandTrigger } from "#glitch/triggers/reply-model-command";
import { statsCommandTrigger } from "#glitch/triggers/stats-command";
import { Cause, Config, Effect, Layer, Redacted } from "effect";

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
  const DISCORD_BOT_TOKEN = yield* env.DISCORD_BOT_TOKEN;
  const client = yield* DiscordClient;
  yield* tryDiscord(() => client.login(Redacted.value(DISCORD_BOT_TOKEN)));

  // Run until SIGTERM or SIGINT, then stop listening before the layers drain and close:
  return yield* Effect.never;
});

// Build the clients first so they are released last, after the running tasks finish:
const clientsLayer = Layer.mergeAll(
  DiscordClient.layer,
  OpenRouterSdk.layer,
  OpenRouterQuota.layer,
  AiStats.layerAt(env.STATS_DB_PATH),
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

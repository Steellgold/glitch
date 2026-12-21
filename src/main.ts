import { NodeRuntime } from "@effect/platform-node";
import { AiChat } from "#/integrations/ai-chat.client";
import { AiModel } from "#/integrations/ai-sdk.client";
import { DiscordClient, tryDiscord } from "#/integrations/discord.client";
import { DiscordTyping } from "#/integrations/discord.helper-typing";
import { ExcludedChannels } from "#/integrations/excluded-channels.client";
import { OpenRouterSdk } from "#/integrations/openrouter.client";
import { OpenRouterQuota } from "#/integrations/openrouter.helper-quota";
import { AiStats } from "#/integrations/stats.client";
import { aiReplyTrigger } from "#/triggers/ai-reply";
import { cringeMeterCommandTrigger } from "#/triggers/cringe-meter-command";
import { discordPresenceTrigger } from "#/triggers/discord-presence";
import { excludeChannelCommandTrigger } from "#/triggers/exclude-channel-command";
import { openRouterQuotaTrigger } from "#/triggers/openrouter-quota";
import { randomReactionsTrigger } from "#/triggers/random-reactions";
import { reincludeChannelCommandTrigger } from "#/triggers/reinclude-channel-command";
import { replyModelCommandTrigger } from "#/triggers/reply-model-command";
import { statsCommandTrigger } from "#/triggers/stats-command";
import { env } from "#/utils/env";
import { loggerLayer } from "#/utils/logger";
import { Triggers } from "#/utils/trigger";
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
  AiStats.layer,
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

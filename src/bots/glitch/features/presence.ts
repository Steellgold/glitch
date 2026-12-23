import { AiChat } from "#glitch/chat/chat";
import { DiscordClient } from "#shared/discord/client";
import { trigger } from "#shared/triggers";
import { ActivityType } from "discord.js";
import { Effect } from "effect";

const ACTIVE_PRESENCE = {
  status: "dnd",
  activities: [
    {
      name: "Custom Status",
      type: ActivityType.Custom,
      state: "🫠 Demandez à quelqu'un d'autre"
    }
  ]
} as const;
const PAUSED_PRESENCE = {
  status: "idle",
  activities: [
    {
      name: "Custom Status",
      type: ActivityType.Custom,
      state: "😴 En pause, plus de quota"
    }
  ]
} as const;

// Whether the paused presence is currently shown:
let isPaused = false;

export const discordPresenceTrigger = Effect.all(
  [
    // Set the bot's initial presence when Discord is ready:
    trigger.discordEvent({
      eventName: "clientReady",
      handler: (readyClient) =>
        Effect.gen(function* () {
          readyClient.user.setPresence(ACTIVE_PRESENCE);
          yield* Effect.logInfo(`Discord bot successfully started!! Logged in as ${readyClient.user.tag}`);
        })
    }),

    // Show a paused presence while no AI provider is available (local check, no request), and restore it on recovery:
    trigger.cron({
      cronName: "discord-presence",
      cronPattern: "* * * * *",
      triggerAtStartup: false,
      handler: Effect.gen(function* () {
        const client = yield* DiscordClient;

        if (!client.isReady()) return;

        const shouldPause = !(yield* (yield* AiChat).isAvailable);

        if (shouldPause === isPaused) return;

        isPaused = shouldPause;
        client.user.setPresence(shouldPause ? PAUSED_PRESENCE : ACTIVE_PRESENCE);
        yield* Effect.logInfo(shouldPause ? "Presence set to paused: no AI provider available" : "Presence restored: an AI provider is available again");
      })
    })
  ],
  { discard: true }
);

import { SHUT_UP_BOT_IDS } from "#glitch/chat/reply";
import { ExcludedChannels } from "#glitch/integrations/excluded-channels";
import { EMOJI_TAGS } from "#glitch/utils/emojis";
import { spellWordAsEmojis } from "#glitch/utils/letter-emojis";
import { tryDiscord } from "#shared/discord/client";
import { trigger } from "#shared/triggers";
import { Effect } from "effect";

const AGENTS_CATEGORY_ID = "1574094410830844105";
const SHUT_UP_WORDS = ["TG", "STFU", "GTFO", "BYE", "NUL", "SHUT"];
const NO_REACTION_CHANCE = 0.9;
// Weight of getting 1, 2, 3, 4 or 5 reactions:
const REACTION_COUNT_WEIGHTS = [40, 28, 18, 10, 4];

export const randomReactionsTrigger = Effect.all(
  [
    trigger.discordEvent({
      eventName: "messageCreate",
      handler: (message) =>
        Effect.gen(function* () {
          // React only to human messages (and archive9's) inside the AGENTS category:
          const isShutUpBot = SHUT_UP_BOT_IDS.has(message.author.id);

          if (!message.inGuild() || (message.author.bot && !isShutUpBot)) return;

          const categoryId = message.channel.isThread() ? message.channel.parent?.parentId : message.channel.parentId;

          if (categoryId !== AGENTS_CATEGORY_ID) return;

          // Stay silent in excluded channels (and in the threads of an excluded channel):
          const excludedChannels = yield* ExcludedChannels;

          if (yield* excludedChannels.has(message.channelId)) return;
          if (message.channel.isThread() && message.channel.parentId !== null && (yield* excludedChannels.has(message.channel.parentId))) return;

          // Tell archive9 to shut up by spelling a short word with letter emojis (each word has distinct letters, a reaction can only be added once):
          if (isShutUpBot) {
            const word = SHUT_UP_WORDS[Math.floor(Math.random() * SHUT_UP_WORDS.length)] ?? "TG";

            for (const emoji of spellWordAsEmojis(word)) {
              yield* tryDiscord(() => message.react(emoji));
            }

            return;
          }

          // 90% of the messages get no reaction, the others get 1 to 5 distinct random emojis (the more, the rarer):
          if (Math.random() < NO_REACTION_CHANCE) return;

          let roll = Math.random() * REACTION_COUNT_WEIGHTS.reduce((sum, weight) => sum + weight, 0);
          const reactionCount = REACTION_COUNT_WEIGHTS.findIndex((weight) => (roll -= weight) < 0) + 1;
          const emojis = [...EMOJI_TAGS.values()].sort(() => Math.random() - 0.5).slice(0, reactionCount);

          // React one after the other, and stop at the first rejection (missing permission, deleted message):
          for (const emoji of emojis) {
            yield* tryDiscord(() => message.react(emoji));
          }
        }).pipe(Effect.catch((error) => Effect.logWarning("Random reactions stopped", error))),
      onError: (error) => Effect.logError("Random reactions failed", error)
    })
  ],
  { discard: true }
);

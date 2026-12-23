import { AiChat } from "#glitch/chat/chat";
import { ExcludedChannels } from "#glitch/integrations/excluded-channels";
import { renderCringeMeter } from "#glitch/utils/cringe-meter";
import { tryDiscord } from "#shared/discord/client";
import { trigger } from "#shared/triggers";
import dedent from "dedent";
import { ApplicationCommandType, ContextMenuCommandBuilder, MessageFlags } from "discord.js";
import { Effect, Schema } from "effect";

const COMMAND_NAME = "Baromètre de gênance";
const MAX_MESSAGE_LENGTH = 1000;

export class CringeMeterError extends Schema.TaggedError<CringeMeterError>()("CringeMeterError", { message: Schema.String }) {}

const cringeMeterCommand = new ContextMenuCommandBuilder().setName(COMMAND_NAME).setType(ApplicationCommandType.Message).toJSON();

export const cringeMeterCommandTrigger = Effect.all(
  [
    // Register the command when Discord is ready (a create call keeps the other commands of the application untouched):
    trigger.discordEvent({
      eventName: "clientReady",
      handler: (readyClient) =>
        Effect.gen(function* () {
          yield* tryDiscord(() => readyClient.application.commands.create(cringeMeterCommand));
          yield* Effect.logInfo(`Registered the "${COMMAND_NAME}" command`);
        })
    }),

    trigger.discordEvent({
      eventName: "interactionCreate",
      handler: (interaction) =>
        Effect.gen(function* () {
          if (!interaction.isMessageContextMenuCommand() || interaction.commandName !== COMMAND_NAME) return;

          // Stay silent in excluded channels (and in the threads of an excluded channel):
          const excludedChannels = yield* ExcludedChannels;
          const parentId = interaction.channel?.isThread() === true ? interaction.channel.parentId : null;

          if ((yield* excludedChannels.has(interaction.channelId)) || (parentId !== null && (yield* excludedChannels.has(parentId)))) {
            yield* tryDiscord(() =>
              interaction.reply({
                content: "Je n'agis pas dans ce salon.",
                flags: MessageFlags.Ephemeral
              })
            );
            return;
          }

          // Refuse messages without text, and handle exhausted quota:
          const text = interaction.targetMessage.content.slice(0, MAX_MESSAGE_LENGTH);

          if (text === "") {
            yield* tryDiscord(() =>
              interaction.reply({
                content: "Ce message n'a pas de texte à mesurer.",
                flags: MessageFlags.Ephemeral
              })
            );
            return;
          }

          const aiChat = yield* AiChat;

          if (!(yield* aiChat.isAvailable)) {
            yield* tryDiscord(() =>
              interaction.reply({
                content: "Mon baromètre est en panne, réessaie plus tard.",
                flags: MessageFlags.Ephemeral
              })
            );
            return;
          }

          yield* tryDiscord(() => interaction.deferReply());

          // Ask the model for a cringe score:
          const instructions = dedent`
        You are a cringe meter. Rate how cringe a message is (awkward, uncomfortable, embarrassing for its author) on a scale from 0 to 100: 0 is perfectly natural, 100 is absolute awkwardness.
        Reply only with the integer, without text, symbols or explanation.
      `;
          const result = yield* aiChat.generate({
            instructions,
            conversation: `Message to measure:\n${text}`
          });
          yield* Effect.logInfo(`Cringe meter: ${result.provider} | ${result.usage}`);

          // Read the first integer of the answer and keep it between 0 and 100:
          const match = /\d+/u.exec(result.text);

          if (match === null) return yield* new CringeMeterError({ message: "The model returned no score" });

          const score = Math.min(100, Number(match[0]));

          // Show the score with a bar, without pinging anyone:
          yield* tryDiscord(() =>
            interaction.editReply({
              content: `Message de <@${interaction.targetMessage.author.id}>\n${renderCringeMeter(score)}`,
              allowedMentions: {
                parse: []
              }
            })
          );
        }),
      onError: (error, interaction) =>
        Effect.gen(function* () {
          yield* Effect.logError("Cringe meter command failed", error);

          if (!interaction.isMessageContextMenuCommand() || interaction.commandName !== COMMAND_NAME) return;

          const failure = "Impossible de mesurer la gênance.";
          yield* tryDiscord(() =>
            interaction.deferred || interaction.replied
              ? interaction.editReply(failure)
              : interaction.reply({
                  content: failure,
                  flags: MessageFlags.Ephemeral
                })
          ).pipe(Effect.ignore);
        })
    })
  ],
  { discard: true }
);

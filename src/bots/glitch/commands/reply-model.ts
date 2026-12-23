import { replyModels } from "#glitch/utils/reply-models";
import { tryDiscord } from "#shared/discord/client";
import { trigger } from "#shared/triggers";
import { ApplicationCommandType, ContextMenuCommandBuilder, MessageFlags } from "discord.js";
import { Effect } from "effect";

const COMMAND_NAME = "Modèle utilisé";

const replyModelCommand = new ContextMenuCommandBuilder().setName(COMMAND_NAME).setType(ApplicationCommandType.Message).toJSON();

export const replyModelCommandTrigger = Effect.all(
  [
    // Register the command when Discord is ready (a create call keeps the other commands of the application untouched):
    trigger.discordEvent({
      eventName: "clientReady",
      handler: (readyClient) =>
        Effect.gen(function* () {
          yield* tryDiscord(() => readyClient.application.commands.create(replyModelCommand));
          yield* Effect.logInfo(`Registered the "${COMMAND_NAME}" command`);
        })
    }),

    trigger.discordEvent({
      eventName: "interactionCreate",
      handler: (interaction) =>
        Effect.gen(function* () {
          if (!interaction.isMessageContextMenuCommand() || interaction.commandName !== COMMAND_NAME) return;

          // Show the provider and model of a recent reply, only to the requester:
          const description = replyModels.get(interaction.targetId);
          const content = description === undefined ? "Je n'ai pas le modèle de ce message (pas une réponse récente de moi)." : `Modèle : ${description}`;
          yield* tryDiscord(() =>
            interaction.reply({
              content,
              flags: MessageFlags.Ephemeral
            })
          );
        }),
      onError: (error) => Effect.logError("Reply model command failed", error)
    })
  ],
  { discard: true }
);

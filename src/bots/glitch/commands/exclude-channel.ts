import { ExcludedChannels } from "#glitch/integrations/excluded-channels";
import { tryDiscord } from "#shared/discord/client";
import { trigger } from "#shared/triggers";
import { ChannelType, MessageFlags, SlashCommandBuilder } from "discord.js";
import { Effect } from "effect";

// Only the owner of the bot can exclude channels:
const OWNER_ID = "504392983244832780";
const COMMAND_NAME = "salon-exclusion";

const excludeCommand = new SlashCommandBuilder()
  .setName(COMMAND_NAME)
  .setDescription("Exclut un salon (le bot n'y répond ni n'y agit plus) ou le réautorise")
  .addChannelOption((option) =>
    option
      .setName("salon")
      .setDescription("Le salon à exclure ou à réautoriser")
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildForum)
      .setRequired(true)
  )
  .toJSON();

export const excludeChannelCommandTrigger = Effect.all(
  [
    // Register the command when Discord is ready (a create call keeps the other commands of the application untouched):
    trigger.discordEvent({
      eventName: "clientReady",
      handler: (readyClient) =>
        Effect.gen(function* () {
          yield* tryDiscord(() => readyClient.application.commands.create(excludeCommand));
          yield* Effect.logInfo(`Registered the /${COMMAND_NAME} command`);
        })
    }),

    trigger.discordEvent({
      eventName: "interactionCreate",
      handler: (interaction) =>
        Effect.gen(function* () {
          if (!interaction.isChatInputCommand() || interaction.commandName !== COMMAND_NAME) return;

          // Refuse everyone but the owner:
          if (interaction.user.id !== OWNER_ID) {
            yield* tryDiscord(() =>
              interaction.reply({
                content: "Cette commande est réservée à mon propriétaire.",
                flags: MessageFlags.Ephemeral
              })
            );
            return;
          }

          // Exclude the channel, or allow it again when it was already excluded:
          const channel = interaction.options.getChannel("salon", true);
          const excluded = yield* (yield* ExcludedChannels).toggle(channel.id);
          yield* Effect.logInfo(`Channel ${channel.id} ${excluded ? "excluded" : "allowed again"}`);
          const content = excluded ? `<#${channel.id}> est exclu : je n'y réponds plus et n'y fais plus rien.` : `<#${channel.id}> est de nouveau autorisé.`;
          yield* tryDiscord(() =>
            interaction.reply({
              content,
              flags: MessageFlags.Ephemeral,
              allowedMentions: {
                parse: []
              }
            })
          );
        }),
      onError: (error, interaction) =>
        Effect.gen(function* () {
          yield* Effect.logError("Exclude channel command failed", error);

          if (!interaction.isChatInputCommand() || interaction.commandName !== COMMAND_NAME) return;

          yield* tryDiscord(() =>
            interaction.replied
              ? interaction.editReply("Impossible de modifier l'exclusion.")
              : interaction.reply({
                  content: "Impossible de modifier l'exclusion.",
                  flags: MessageFlags.Ephemeral
                })
          ).pipe(Effect.ignore);
        })
    })
  ],
  { discard: true }
);

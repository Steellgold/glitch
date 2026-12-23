import { ExcludedChannels } from "#glitch/integrations/excluded-channels";
import { tryDiscord } from "#shared/discord/client";
import { trigger } from "#shared/triggers";
import { ActionRowBuilder, MessageFlags, SlashCommandBuilder, StringSelectMenuBuilder } from "discord.js";
import { Effect } from "effect";

// Only the owner of the bot can allow channels again:
const OWNER_ID = "504392983244832780";
const COMMAND_NAME = "salon-reinclusion";

// A Discord select menu holds 25 options at most:
const MAX_OPTIONS = 25;

const reincludeCommand = new SlashCommandBuilder()
  .setName(COMMAND_NAME)
  .setDescription("Affiche les salons exclus pour en réautoriser un ou plusieurs")
  .toJSON();

export const reincludeChannelCommandTrigger = Effect.all(
  [
    // Register the command when Discord is ready (a create call keeps the other commands of the application untouched):
    trigger.discordEvent({
      eventName: "clientReady",
      handler: (readyClient) =>
        Effect.gen(function* () {
          yield* tryDiscord(() => readyClient.application.commands.create(reincludeCommand));
          yield* Effect.logInfo(`Registered the /${COMMAND_NAME} command`);
        })
    }),

    trigger.discordEvent({
      eventName: "interactionCreate",
      handler: (interaction) =>
        Effect.gen(function* () {
          const isCommand = interaction.isChatInputCommand() && interaction.commandName === COMMAND_NAME;
          const isSelection = interaction.isStringSelectMenu() && interaction.customId === COMMAND_NAME;

          if (!isCommand && !isSelection) return;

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

          const excludedChannels = yield* ExcludedChannels;

          // Allow the selected channels again:
          if (interaction.isStringSelectMenu()) {
            for (const channelId of interaction.values) yield* excludedChannels.remove(channelId);

            yield* Effect.logInfo(`Channels ${interaction.values.join(", ")} allowed again`);
            const mentions = interaction.values.map((channelId) => `<#${channelId}>`).join(", ");
            yield* tryDiscord(() =>
              interaction.update({
                content: `De nouveau autorisé : ${mentions}`,
                components: []
              })
            );
            return;
          }

          // Show the excluded channels in a select menu:
          const channelIds = (yield* excludedChannels.list()).slice(0, MAX_OPTIONS);

          if (channelIds.length === 0) {
            yield* tryDiscord(() =>
              interaction.reply({
                content: "Aucun salon n'est exclu.",
                flags: MessageFlags.Ephemeral
              })
            );
            return;
          }

          const menu = new StringSelectMenuBuilder()
            .setCustomId(COMMAND_NAME)
            .setPlaceholder("Salons à réautoriser")
            .setMinValues(1)
            .setMaxValues(channelIds.length)
            .addOptions(
              channelIds.map((channelId) => {
                const channel = interaction.client.channels.cache.get(channelId);
                const channelName = channel !== undefined && "name" in channel ? channel.name : null;
                return {
                  label: channelName === null ? channelId : `#${channelName}`,
                  value: channelId
                };
              })
            );
          yield* tryDiscord(() =>
            interaction.reply({
              content: "Quels salons réautoriser ?",
              components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
              flags: MessageFlags.Ephemeral
            })
          );
        }),
      onError: (error, interaction) =>
        Effect.gen(function* () {
          yield* Effect.logError("Reinclude channel command failed", error);
          const isCommand = interaction.isChatInputCommand() && interaction.commandName === COMMAND_NAME;
          const isSelection = interaction.isStringSelectMenu() && interaction.customId === COMMAND_NAME;

          if (!isCommand && !isSelection) return;

          yield* tryDiscord(() =>
            interaction.replied
              ? interaction.editReply("Impossible de réautoriser les salons.")
              : interaction.reply({
                  content: "Impossible de réautoriser les salons.",
                  flags: MessageFlags.Ephemeral
                })
          ).pipe(Effect.ignore);
        })
    })
  ],
  { discard: true }
);

import type { StatsPalette } from "#shared/stats/charts";
import type { StatsPeriod } from "#shared/stats/database";
import { tryDiscord } from "#shared/discord/client";
import { renderStatsCharts } from "#shared/stats/charts";
import { AiStats, StatsError, STATS_PERIODS } from "#shared/stats/database";
import { toCsv, toJson } from "#shared/stats/export";
import { trigger } from "#shared/triggers";
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, FileBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, SlashCommandBuilder, TextDisplayBuilder } from "discord.js";
import { Clock, Effect } from "effect";

const EXPORT_PREFIX = "stats-export";

const buildStatsCommand = (providers: readonly string[]) =>
  new SlashCommandBuilder()
    .setName("stats")
    .setDescription("Statistiques d'utilisation de l'IA : requêtes et tokens par fournisseur")
    .addStringOption((option) =>
      option.setName("period").setDescription("Regroupement des exports CSV et JSON (total par défaut)").addChoices(
        {
          name: "Total",
          value: "total"
        },
        {
          name: "Par jour",
          value: "day"
        },
        {
          name: "Par mois",
          value: "month"
        },
        {
          name: "Par année",
          value: "year"
        },
        {
          name: "Chaque requête",
          value: "requests"
        }
      )
    )
    .addStringOption((option) =>
      option
        .setName("provider")
        .setDescription("Un seul fournisseur (tous par défaut)")
        .addChoices(
          ...providers.map((provider) => ({
            name: provider,
            value: provider
          }))
        )
    )
    .toJSON();

/** Read the rows of a statistics view: grouped by period, or every request */
const readRows = Effect.fn("readStatsRows")(function* (periodOption: string, provider: string | undefined, limit: number | undefined) {
  const stats = yield* AiStats;

  if (periodOption === "requests") return yield* stats.requests({ provider, limit });

  const period = STATS_PERIODS.find((value): value is StatsPeriod => value === periodOption) ?? "total";
  return yield* stats.summary({ period, provider });
});

/** The /stats command: AI usage per provider as an image with CSV and JSON exports (the file name starts with the bot name) */
export const makeStatsCommand = (options: { providers: readonly string[]; fileNamePrefix: string; palette?: StatsPalette }) =>
  Effect.all(
    [
      // Register the command when Discord is ready (a create call keeps the other commands of the application untouched):
      trigger.discordEvent({
        eventName: "clientReady",
        handler: (readyClient) =>
          Effect.gen(function* () {
            yield* tryDiscord(() => readyClient.application.commands.create(buildStatsCommand(options.providers)));
            yield* Effect.logInfo("Registered the /stats command");
          })
      }),

      trigger.discordEvent({
        eventName: "interactionCreate",
        handler: (interaction) =>
          Effect.gen(function* () {
            // Export button: send the full data as a file (custom id: stats-export:<format>:<period>:<provider|all>):
            if (interaction.isButton() && interaction.customId.startsWith(`${EXPORT_PREFIX}:`)) {
              const [, format, periodOption = "total", providerOption = "all"] = interaction.customId.split(":");
              const provider = providerOption === "all" ? undefined : providerOption;
              yield* tryDiscord(() => interaction.deferReply({ flags: MessageFlags.Ephemeral }));

              const rows = yield* readRows(periodOption, provider, undefined);
              const content = format === "csv" ? toCsv(rows) : toJson(rows);
              const fileName = `${options.fileNamePrefix}-stats-${periodOption}.${format === "csv" ? "csv" : "json"}`;
              const file = new AttachmentBuilder(Buffer.from(content, "utf8"), { name: fileName });
              const text = new TextDisplayBuilder().setContent(`${String(rows.length)} ligne(s) exportée(s).`);
              const attached = new FileBuilder().setURL(`attachment://${fileName}`);
              yield* tryDiscord(() =>
                interaction.editReply({
                  components: [text, attached],
                  files: [file],
                  flags: MessageFlags.IsComponentsV2
                })
              );
              return;
            }

            if (!interaction.isChatInputCommand() || interaction.commandName !== "stats") return;

            // Read the options:
            const periodOption = interaction.options.getString("period") ?? "total";
            const provider = interaction.options.getString("provider") ?? undefined;
            yield* tryDiscord(() => interaction.deferReply());

            // Read the history behind the image (the period option only shapes the exports):
            const stats = yield* AiStats;
            const summaryRows = yield* stats.summary({
              period: "total",
              provider
            });

            if (summaryRows.length === 0) {
              yield* tryDiscord(() => interaction.editReply("Aucune donnée pour l'instant."));
              return;
            }

            const dailyRows = yield* stats.summary({
              period: "day",
              provider
            });

            // Draw the dashboard image (key numbers, providers, days, tokens):
            const now = yield* Clock.currentTimeMillis;
            const dashboard = yield* Effect.try({
              try: () => renderStatsCharts(summaryRows, dailyRows, now, options.palette),
              catch: (cause) =>
                new StatsError({
                  message: "Stats charts failed to render",
                  cause
                })
            });
            const dashboardFile = new AttachmentBuilder(dashboard, { name: "stats.png" });

            // Send the image and the export buttons (Components V2, no container):
            const suffix = `${periodOption}:${provider ?? "all"}`;
            const gallery = new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL("attachment://stats.png"));
            const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder().setCustomId(`${EXPORT_PREFIX}:csv:${suffix}`).setLabel("Exporter en CSV").setStyle(ButtonStyle.Secondary),
              new ButtonBuilder().setCustomId(`${EXPORT_PREFIX}:json:${suffix}`).setLabel("Exporter en JSON").setStyle(ButtonStyle.Secondary)
            );
            yield* tryDiscord(() =>
              interaction.editReply({
                components: [gallery, buttons],
                files: [dashboardFile],
                flags: MessageFlags.IsComponentsV2
              })
            );
          }),
        onError: (error, interaction) =>
          Effect.gen(function* () {
            yield* Effect.logError("Stats command failed", error);
            const isStats = interaction.isChatInputCommand()
              ? interaction.commandName === "stats"
              : interaction.isButton() && interaction.customId.startsWith(`${EXPORT_PREFIX}:`);

            if (!isStats || !interaction.isRepliable()) return;

            const failure = "Impossible de lire les statistiques.";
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

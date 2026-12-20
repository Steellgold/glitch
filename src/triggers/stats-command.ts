import type { StatsPeriod } from "#/integrations/stats.client";
import { tryDiscord } from "#/integrations/discord.client";
import { AiStats, StatsError, STATS_PERIODS } from "#/integrations/stats.client";
import { renderStatsCharts } from "#/utils/stats-charts";
import { toCsv, toJson } from "#/utils/stats-export";
import { trigger } from "#/utils/trigger";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  FileBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder,
} from "discord.js";
import { Clock, Effect } from "effect";

const PROVIDERS = ["openrouter", "bazaarlink", "cloudflare"] as const;
const MAX_MESSAGE_LENGTH = 1800;
const EXPORT_PREFIX = "stats-export";
const ACCENT_COLOR = 0x5865F2;

const statsCommand = new SlashCommandBuilder()
  .setName("stats")
  .setDescription("Statistiques d'utilisation de l'IA : requêtes et tokens par fournisseur")
  .addStringOption((option) => option
    .setName("period")
    .setDescription("Regroupement (total par défaut)")
    .addChoices(
      { name: "Total", value: "total" },
      { name: "Par jour", value: "day" },
      { name: "Par mois", value: "month" },
      { name: "Par année", value: "year" },
      { name: "Chaque requête", value: "requests" },
    ))
  .addStringOption((option) => option
    .setName("provider")
    .setDescription("Un seul fournisseur (tous par défaut)")
    .addChoices(...PROVIDERS.map((provider) => ({ name: provider, value: provider }))))
  .toJSON();

/** Read the rows of a statistics view: grouped by period, or every request */
const readRows = Effect.fn("readStatsRows")(function* (periodOption: string, provider: string | undefined, limit: number | undefined) {
  const stats = yield* AiStats;
  if (periodOption === "requests") return yield* stats.requests({ provider, limit });
  const period = STATS_PERIODS.find((value): value is StatsPeriod => value === periodOption) ?? "total";
  return yield* stats.summary({ period, provider });
});

export const statsCommandTrigger = Effect.all([
  // Register the command when Discord is ready (a create call keeps the other commands of the application untouched):
  trigger.discordEvent({
    eventName: "clientReady",
    handler: (readyClient) => Effect.gen(function* () {
      yield* tryDiscord(() => readyClient.application.commands.create(statsCommand));
      yield* Effect.logInfo("Registered the /stats command");
    }),
  }),

  trigger.discordEvent({
    eventName: "interactionCreate",
    handler: (interaction) => Effect.gen(function* () {
      // Export button: send the full data as a file (custom id: stats-export:<format>:<period>:<provider|all>):
      if (interaction.isButton() && interaction.customId.startsWith(`${EXPORT_PREFIX}:`)) {
        const [, format, periodOption = "total", providerOption = "all"] = interaction.customId.split(":");
        const provider = providerOption === "all" ? undefined : providerOption;
        yield* tryDiscord(() => interaction.deferReply({ flags: MessageFlags.Ephemeral }));

        const rows = yield* readRows(periodOption, provider, undefined);
        const content = format === "csv" ? toCsv(rows) : toJson(rows);
        const fileName = `glitch-stats-${periodOption}.${format === "csv" ? "csv" : "json"}`;
        const file = new AttachmentBuilder(Buffer.from(content, "utf8"), { name: fileName });
        const container = new ContainerBuilder()
          .setAccentColor(ACCENT_COLOR)
          .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${String(rows.length)} ligne(s) exportée(s).`))
          .addFileComponents(new FileBuilder().setURL(`attachment://${fileName}`));
        yield* tryDiscord(() => interaction.editReply({ components: [container], files: [file], flags: MessageFlags.IsComponentsV2 }));
        return;
      }

      if (!interaction.isChatInputCommand() || interaction.commandName !== "stats") return;

      // Read the options:
      const periodOption = interaction.options.getString("period") ?? "total";
      const provider = interaction.options.getString("provider") ?? undefined;
      yield* tryDiscord(() => interaction.deferReply());

      // Read the statistics (the latest 15 requests at most), and the history behind the charts:
      const rows = yield* readRows(periodOption, provider, periodOption === "requests" ? 15 : undefined);
      const stats = yield* AiStats;
      const summaryRows = yield* stats.summary({ period: "total", provider });
      const dailyRows = yield* stats.summary({ period: "day", provider });
      if (rows.length === 0) {
        yield* tryDiscord(() => interaction.editReply("Aucune donnée pour l'instant."));
        return;
      }

      // Build the table, cut to fit Discord's limit:
      const lines = rows.map((row) => "period" in row ? `${row.period.padEnd(10)} ${row.provider.padEnd(10)} ${String(row.requests).padStart(5)} req ${String(row.failures).padStart(4)} ko ${String(row.input_tokens).padStart(9)} in ${String(row.output_tokens).padStart(8)} out ${String(row.avg_latency_ms).padStart(6)} ms` : `${row.created_at.slice(0, 16)} ${row.provider.padEnd(10)} ${row.success === 1 ? "ok" : "ko"} ${String(row.input_tokens ?? "-").padStart(7)} in ${String(row.output_tokens ?? "-").padStart(6)} out ${String(row.latency_ms).padStart(6)} ms`);
      const shown: string[] = [];
      let length = 0;
      for (const line of lines) {
        if (length + line.length + 1 > MAX_MESSAGE_LENGTH) break;
        shown.push(line);
        length += line.length + 1;
      }
      const hidden = lines.length - shown.length;
      const footer = hidden > 0 ? `-# ${String(hidden)} ligne(s) de plus : utilise les boutons d'export pour tout avoir.` : "-# Données complètes via les boutons d'export.";

      // Draw the charts (key numbers, providers, days, tokens), always over the whole history:
      const now = yield* Clock.currentTimeMillis;
      const charts = yield* Effect.try({
        try: () => renderStatsCharts(summaryRows, dailyRows, now),
        catch: (cause) => new StatsError({ message: "Stats charts failed to render", cause }),
      });
      const chartFiles = Object.entries(charts).map(([name, image]) => new AttachmentBuilder(image, { name: `${name}.png` }));
      const gallery = (...names: string[]) => new MediaGalleryBuilder().addItems(...names.map((name) => new MediaGalleryItemBuilder().setURL(`attachment://${name}.png`)));

      // Send the charts, the table and the export buttons (Components V2):
      const suffix = `${periodOption}:${provider ?? "all"}`;
      const container = new ContainerBuilder()
        .setAccentColor(ACCENT_COLOR)
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Statistiques IA\n-# ${periodOption} · ${provider ?? "tous les fournisseurs"}`))
        .addMediaGalleryComponents(gallery("overview"))
        .addMediaGalleryComponents(gallery("providers", "days", "tokens"))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`\`\`\`\n${shown.join("\n")}\n\`\`\``))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(footer))
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(`${EXPORT_PREFIX}:csv:${suffix}`).setLabel("Exporter en CSV").setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId(`${EXPORT_PREFIX}:json:${suffix}`).setLabel("Exporter en JSON").setStyle(ButtonStyle.Secondary),
        ));
      yield* tryDiscord(() => interaction.editReply({ components: [container], files: chartFiles, flags: MessageFlags.IsComponentsV2 }));
    }),
    onError: (error, interaction) => Effect.gen(function* () {
      yield* Effect.logError("Stats command failed", error);
      const isStats = interaction.isChatInputCommand() ? interaction.commandName === "stats" : interaction.isButton() && interaction.customId.startsWith(`${EXPORT_PREFIX}:`);
      if (!isStats || !interaction.isRepliable()) return;
      const failure = "Impossible de lire les statistiques.";
      yield* tryDiscord(() => interaction.deferred || interaction.replied ? interaction.editReply(failure) : interaction.reply({ content: failure, flags: MessageFlags.Ephemeral })).pipe(Effect.ignore);
    }),
  }),
], { discard: true });

import type { StatsPeriod } from "#/integrations/stats.client";
import { tryDiscord } from "#/integrations/discord.client";
import { AiStats, STATS_PERIODS } from "#/integrations/stats.client";
import { toCsv, toJson } from "#/utils/stats-export";
import { trigger } from "#/utils/trigger";
import { AttachmentBuilder, MessageFlags, SlashCommandBuilder } from "discord.js";
import { Effect } from "effect";

const PROVIDERS = ["openrouter", "bazaarlink", "cloudflare"] as const;
const MAX_MESSAGE_LENGTH = 1800;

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
  .addStringOption((option) => option
    .setName("format")
    .setDescription("Message (par défaut) ou fichier complet à exporter")
    .addChoices({ name: "Message", value: "message" }, { name: "CSV", value: "csv" }, { name: "JSON", value: "json" }))
  .toJSON();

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
      if (!interaction.isChatInputCommand() || interaction.commandName !== "stats") return;

      // Read the options:
      const periodOption = interaction.options.getString("period") ?? "total";
      const provider = interaction.options.getString("provider") ?? undefined;
      const format = interaction.options.getString("format") ?? "message";
      yield* tryDiscord(() => interaction.deferReply());

      // Read the statistics (grouped by period, or every request):
      const stats = yield* AiStats;
      const rows = periodOption === "requests" ? yield* stats.requests({ provider, limit: format === "message" ? 15 : undefined }) : yield* stats.summary({ period: STATS_PERIODS.find((period): period is StatsPeriod => period === periodOption) ?? "total", provider });

      if (rows.length === 0) {
        yield* tryDiscord(() => interaction.editReply("Aucune donnée pour l'instant."));
        return;
      }

      // Send a full export as a file:
      if (format === "csv" || format === "json") {
        const content = format === "csv" ? toCsv(rows) : toJson(rows);
        const file = new AttachmentBuilder(Buffer.from(content, "utf8"), { name: `glitch-stats-${periodOption}.${format}` });
        yield* tryDiscord(() => interaction.editReply({ content: `${String(rows.length)} ligne(s) exportée(s).`, files: [file] }));
        return;
      }

      // Show a table in a message, cut to fit Discord's limit:
      const lines = rows.map((row) => "period" in row ? `${row.period.padEnd(10)} ${row.provider.padEnd(10)} ${String(row.requests).padStart(5)} req ${String(row.failures).padStart(4)} ko ${String(row.input_tokens).padStart(9)} in ${String(row.output_tokens).padStart(8)} out ${String(row.avg_latency_ms).padStart(6)} ms` : `${row.created_at.slice(0, 16)} ${row.provider.padEnd(10)} ${row.success === 1 ? "ok" : "ko"} ${String(row.input_tokens ?? "-").padStart(7)} in ${String(row.output_tokens ?? "-").padStart(6)} out ${String(row.latency_ms).padStart(6)} ms`);
      const shown: string[] = [];
      let length = 0;
      for (const line of lines) {
        if (length + line.length + 1 > MAX_MESSAGE_LENGTH) break;
        shown.push(line);
        length += line.length + 1;
      }
      const hidden = lines.length - shown.length;
      const footer = hidden > 0 ? `\n... et ${String(hidden)} ligne(s) de plus : utilise format csv ou json pour tout avoir.` : "";
      yield* tryDiscord(() => interaction.editReply({ content: `\`\`\`\n${shown.join("\n")}\n\`\`\`${footer}` }));
    }),
    onError: (error, interaction) => Effect.gen(function* () {
      yield* Effect.logError("Stats command failed", error);
      if (!interaction.isChatInputCommand()) return;
      const failure = "Impossible de lire les statistiques.";
      yield* tryDiscord(() => interaction.deferred || interaction.replied ? interaction.editReply(failure) : interaction.reply({ content: failure, flags: MessageFlags.Ephemeral })).pipe(Effect.ignore);
    }),
  }),
], { discard: true });

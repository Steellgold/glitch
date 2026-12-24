import type { ConfigKey } from "#school/features/config/config";
import type { ChatInputCommandInteraction } from "discord.js";
import { OWNER_ID } from "#school/env";
import { AgentCharter } from "#school/features/charter/charter";
import { DEFAULT_MEMORY } from "#school/features/chat/chat";
import { principlesCard } from "#school/features/commands/principles-card";
import { CONFIG_FIELDS, CONFIG_GROUPS, parseField, planningError, readConfig, writeConfig } from "#school/features/config/config";
import { cleanSubject, requestCourse } from "#school/features/courses/request";
import { averageScore, forgetUserData, liarsBoard, readFlag, saveEvaluation, saveGrade, scoreFor, studentAverage, ungradedBeliefs, writeFlag } from "#school/features/notebook/notebook";
import { SchoolAi } from "#school/integrations/ai";
import { RESETTABLE_TABLES, SchoolDb } from "#school/integrations/database";
import { ALL_NPCS, schoolTeacher as teacher } from "#school/npcs/registry";
import { tryDiscord } from "#shared/discord/client";
import { trigger } from "#shared/triggers";
import { ChannelType, ContainerBuilder, LabelBuilder, ModalBuilder, PermissionFlagsBits, SectionBuilder, SeparatorBuilder, SlashCommandBuilder, TextDisplayBuilder, TextInputBuilder, TextInputStyle, ThumbnailBuilder } from "discord.js";
import { Effect, Schema } from "effect";

const students = ALL_NPCS.filter((npc) => npc.kind === "student");
const MAX_BELIEFS_PER_STUDENT = 3;

const studentOption = (option: import("discord.js").SlashCommandStringOption) =>
  option
    .setName("eleve")
    .setDescription("Un seul élève (tous par défaut)")
    .addChoices(
      ...students.map((student) => ({
        name: student.displayName,
        value: student.id
      }))
    );

const commandDefinitions = [
  new SlashCommandBuilder()
    .setName("cours")
    .setDescription("Demande au professeur de donner un cours maintenant")
    .addStringOption((option) => option.setName("sujet").setDescription("Le sujet du cours (au hasard par défaut)").setMaxLength(60))
    .addChannelOption((option) =>
      option.setName("salon").setDescription("Un salon vocal précis pour le cours (au hasard par défaut)").addChannelTypes(ChannelType.GuildVoice)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName("pause")
    .setDescription("Met l'école en pause ou la rouvre (plus de cours ni de remarques spontanées)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName("config")
    .setDescription("Règle l'école")
    .addSubcommand((subcommand) => subcommand.setName("comportement").setDescription("Limite de messages, visites et alertes"))
    .addSubcommand((subcommand) => subcommand.setName("ia").setDescription("Budgets IA : requêtes par jour et neurones Cloudflare"))
    .addSubcommand((subcommand) => subcommand.setName("planning").setDescription("Rythme, horaires et fuseau des cours")),
  new SlashCommandBuilder().setName("interro").setDescription("Le professeur corrige ce que les élèves ont retenu"),
  new SlashCommandBuilder().setName("sources").setDescription("Les sources du dernier cours"),
  new SlashCommandBuilder().setName("notes").setDescription("Les notes des élèves").addStringOption(studentOption),
  new SlashCommandBuilder().setName("bulletin").setDescription("Le bulletin de l'école et le tableau des menteurs"),
  new SlashCommandBuilder().setName("classe").setDescription("La fiche de chaque élève et membre du personnel : rôle, mémoire, outils, notes"),
  new SlashCommandBuilder().setName("principe").setDescription("À quoi sert l'école, ce que font les bots et comment ça marche"),
  new SlashCommandBuilder().setName("reset").setDescription("Efface les données de l'école (propriétaire uniquement)"),
  new SlashCommandBuilder().setName("oublie-moi").setDescription("Efface ce que l'école sait de toi (réputation et contacts)")
].map((command) => command.toJSON());

const ROLE_LABELS = {
  teacher: "Professeur",
  student: "Élève",
  staff: "Personnel"
} as const;

const Judgement = Schema.Struct({
  verdict: Schema.Literals(["correct", "partiel", "faux"]),
  comment: Schema.String
});

const reply = (interaction: ChatInputCommandInteraction, content: string, ephemeral = false) =>
  tryDiscord(() =>
    interaction.reply({
      content: content.slice(0, 2000),
      allowedMentions: {
        parse: []
      },
      ...(ephemeral ? { flags: "Ephemeral" as const } : {})
    })
  );

/** The slash commands of the school, all held by the teacher */
export const commandsTrigger = Effect.gen(function* () {
  // Register the commands when Discord is ready (a create call keeps the other commands of the application untouched):
  yield* trigger.discordEvent({
    eventName: "clientReady",
    handler: (readyClient) =>
      Effect.gen(function* () {
        for (const command of commandDefinitions) yield* tryDiscord(() => readyClient.application.commands.create(command));

        yield* Effect.logInfo("Registered the school commands");
      })
  });

  yield* trigger.discordEvent({
    eventName: "interactionCreate",
    handler: (interaction) =>
      Effect.gen(function* () {
        // A /config modal was submitted: check every value, then save them all or none (only the owner may confirm):
        if (interaction.isModalSubmit()) {
          const group = interaction.customId.replace("config:", "");

          if (!interaction.customId.startsWith("config:") || !(group in CONFIG_GROUPS)) return;
          if (interaction.user.id !== OWNER_ID) return yield* tryDiscord(() =>
            interaction.reply({
              content: "Désolé, vous ne pouvez pas faire ça : seul le propriétaire peut valider un changement.",
              flags: "Ephemeral"
            })
          );

          const values: Partial<Record<ConfigKey, number | string>> = {};
          const problems: string[] = [];

          for (const key of CONFIG_GROUPS[group as keyof typeof CONFIG_GROUPS]) {
            const raw = interaction.fields.getTextInputValue(key);
            const parsed = parseField(key, raw);
            if (parsed === undefined) problems.push(`${CONFIG_FIELDS[key].label} : « ${raw} » refusé`);
            else values[key] = parsed;
          }

          if (problems.length === 0 && group === "planning") {
            const current = yield* readConfig();
            const problem = planningError({
              courseStartHour: Number(values.courseStartHour ?? current.courseStartHour),
              courseEndHour: Number(values.courseEndHour ?? current.courseEndHour)
            });
            if (problem !== undefined) problems.push(problem);
          }

          if (problems.length > 0) return yield* tryDiscord(() =>
            interaction.reply({
              content: `Rien n'a été enregistré :\n${problems.join("\n")}`,
              flags: "Ephemeral"
            })
          );

          yield* writeConfig(values);
          return yield* tryDiscord(() =>
            interaction.reply({
              content: `Enregistré :\n${Object.entries(values)
                .map(([key, value]) => `- ${CONFIG_FIELDS[key as ConfigKey].label} : ${String(value)}`)
                .join("\n")}`,
              flags: "Ephemeral"
            })
          );
        }
        if (!interaction.isChatInputCommand()) return;

        const db = yield* SchoolDb;

        // Open the modal of a /config group with the current values (open to everyone, only the owner may confirm):
        if (interaction.commandName === "config") {
          const group = interaction.options.getSubcommand();

          if (!(group in CONFIG_GROUPS)) return;

          const current = yield* readConfig();
          const modal = new ModalBuilder()
            .setCustomId(`config:${group}`)
            .setTitle(`Configuration : ${group}`)
            .addLabelComponents(
              ...CONFIG_GROUPS[group as keyof typeof CONFIG_GROUPS].map((key) =>
                new LabelBuilder()
                  .setLabel(CONFIG_FIELDS[key].label)
                  .setTextInputComponent(
                    new TextInputBuilder().setCustomId(key).setStyle(TextInputStyle.Short).setRequired(true).setValue(String(current[key]))
                  )
              )
            );
          return yield* tryDiscord(() => interaction.showModal(modal));
        }

        // Ask for a course now (needs the Manage Server permission):
        if (interaction.commandName === "cours") {
          if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) !== true) return yield* reply(
            interaction,
            "Il faut la permission de gérer le serveur.",
            true
          );

          const asked = interaction.options.getString("sujet");
          const subject = asked === null ? undefined : cleanSubject(asked);
          const outcome = yield* requestCourse(subject, interaction.options.getChannel("salon")?.id);

          if (outcome === "paused") return yield* reply(interaction, "L'école est en pause.", true);
          if (outcome === "busy") return yield* reply(interaction, "Un cours est déjà en préparation ou en cours : attends qu'il soit fini.", true);

          return yield* reply(
            interaction,
            `Le professeur prépare un cours${subject === undefined ? "" : ` sur « ${subject} »`} : un message dans le salon de la classe indiquera où il a lieu.`
          );
        }

        // Pause or reopen the school (needs the Manage Server permission):
        if (interaction.commandName === "pause") {
          if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) !== true) return yield* reply(
            interaction,
            "Il faut la permission de gérer le serveur.",
            true
          );

          const paused = !(yield* readFlag("paused"));
          yield* writeFlag("paused", paused);
          return yield* reply(interaction, paused ? "L'école est en pause." : "L'école rouvre ses portes.");
        }

        // Wipe the school data (owner only, the /config settings and the pause flag are kept):
        if (interaction.commandName === "reset") {
          if (interaction.user.id !== OWNER_ID) return yield* reply(
            interaction,
            "Désolé, vous ne pouvez pas faire ça : seul le propriétaire peut remettre l'école à zéro.",
            true
          );

          for (const table of RESETTABLE_TABLES) yield* db.run(`DELETE FROM ${table}`);

          return yield* reply(interaction, "L'école est remise à zéro : cahiers, notes, réputation, sujets et compteurs sont effacés.", true);
        }

        // Forget the person who asks:
        if (interaction.commandName === "oublie-moi") {
          yield* forgetUserData(interaction.user.id);
          yield* (yield* AgentCharter).forgetUser(interaction.user.id);
          return yield* reply(interaction, "C'est fait : l'école a oublié ta réputation et tes contacts.", true);
        }

        // Show the sources of the last course:
        if (interaction.commandName === "sources") {
          const last = yield* db.get<{
            topic_slug: string;
            sources_json: string;
          }>("SELECT topic_slug, sources_json FROM lesson_sessions WHERE sources_json IS NOT NULL ORDER BY id DESC LIMIT 1");

          if (last === undefined) return yield* reply(interaction, "Aucun cours n'a encore été donné.");

          const sources = yield* Schema.decodeUnknownEffect(
            Schema.fromJsonString(
              Schema.Array(
                Schema.Struct({
                  title: Schema.String,
                  url: Schema.String,
                  accessedAt: Schema.String
                })
              )
            )
          )(last.sources_json);
          return yield* reply(
            interaction,
            `**Sources du dernier cours (${last.topic_slug})**\n${sources.map((source) => `- ${source.title} : ${source.url} (consulté le ${source.accessedAt.slice(0, 10)})`).join("\n")}`
          );
        }

        // Explain the school (a few styled cards):
        if (interaction.commandName === "principe")
          return yield* tryDiscord(() =>
            interaction.reply({
              components: [principlesCard()],
              flags: ["IsComponentsV2"]
            })
          );

        // Show one card per character (Components V2: text on the left, the avatar of the bot on the right):
        if (interaction.commandName === "classe") {
          yield* tryDiscord(() => interaction.deferReply());
          // One card per message (a message holds at most 40 components, so the staff goes in a second one), a separator between two characters:
          // (only the bots that have a token: the supervisor lists them in SCHOOL_ACTIVE_NPCS):
          const active = (process.env.SCHOOL_ACTIVE_NPCS ?? "").split(",");
          const present = ALL_NPCS.filter((npc) => active.includes(npc.id));
          const groups = [
            present.filter((npc) => npc.kind !== "staff"),
            present.filter((npc) => npc.kind === "staff")
          ].filter((group) => group.length > 0);
          const cards = groups.map(() => new ContainerBuilder());

          for (const [index, group] of groups.entries()) {
            for (const npc of group) {
              const lines = [
                `### ${npc.displayName}`,
                `${ROLE_LABELS[npc.kind]} · mémoire : ${String(npc.memory ?? DEFAULT_MEMORY)} messages · crédulité : ${String(Math.round(npc.credulity * 100))} %`,
                `Remarques spontanées : ${String(Math.round(npc.spontaneousRate * 100))} % toutes les ${String(npc.cooldownMinutes)} min minimum`,
                `Outils : ${npc.tools.length === 0 ? "aucun" : npc.tools.map((tool) => tool.name).join(", ")}`
              ];

              if (npc.kind === "student") {
                const average = yield* studentAverage(npc.id);
                const notes = yield* db.get<{
                  total: number;
                }>("SELECT COUNT(*) AS total FROM knowledge WHERE npc_id = ?", npc.id);
                lines.push(`Moyenne : ${average === null ? "non noté" : `${String(average)}/20`} · ${String(notes?.total ?? 0)} notes au cahier`);
              }

              const text = new TextDisplayBuilder().setContent(lines.join("\n"));
              const avatar =
                npc.discordId === undefined
                  ? undefined
                  : yield* tryDiscord(() => interaction.client.users.fetch(npc.discordId!)).pipe(
                      Effect.map((user) => user.displayAvatarURL({ size: 256 })),
                      Effect.option
                    );
              const card = cards[index];

              if (card === undefined) continue;

              if (card.components.length > 0) card.addSeparatorComponents(new SeparatorBuilder());
              if (avatar === undefined || avatar._tag === "None") card.addTextDisplayComponents(text);
              else
                card.addSectionComponents(
                  new SectionBuilder().addTextDisplayComponents(text).setThumbnailAccessory(new ThumbnailBuilder().setURL(avatar.value))
                );
            }
          }

          const [first, ...others] = cards;
          yield* tryDiscord(() =>
            interaction.editReply({
              components: [first!],
              flags: ["IsComponentsV2"]
            })
          );

          for (const card of others)
            yield* tryDiscord(() =>
              interaction.followUp({
                components: [card],
                flags: ["IsComponentsV2"]
              })
            );

          return;
        }

        // Show the notes of one student or of all of them:
        if (interaction.commandName === "notes") {
          const chosen = interaction.options.getString("eleve");
          const lines: string[] = [];

          for (const student of students.filter((candidate) => chosen === null || candidate.id === chosen)) {
            const average = yield* studentAverage(student.id);
            const last = yield* db.all<{
              verdict: string;
              comment: string;
            }>("SELECT verdict, comment FROM evaluations WHERE npc_id = ? ORDER BY id DESC LIMIT 2", student.id);
            lines.push(
              `**${student.displayName}** : ${average === null ? "pas encore de note" : `${String(average)}/20`}${last.map((row) => `\n  - ${row.verdict} : ${row.comment}`).join("")}`
            );
          }

          return yield* reply(interaction, lines.join("\n"));
        }

        // Show the report of the school and the board of the liars:
        if (interaction.commandName === "bulletin") {
          const lines: string[] = ["**Bulletin de l'école**"];

          for (const student of students) {
            const average = yield* studentAverage(student.id);
            const count = yield* db.get<{
              total: number;
            }>("SELECT COUNT(*) AS total FROM knowledge WHERE npc_id = ?", student.id);
            lines.push(`- ${student.displayName} : ${average === null ? "non noté" : `${String(average)}/20`}, ${String(count?.total ?? 0)} notes au cahier`);
          }

          const liars = yield* liarsBoard(5);
          lines.push(
            "",
            "**Tableau des menteurs**",
            ...(liars.length === 0
              ? ["Personne n'a menti, pour l'instant."]
              : liars.map((liar) => `- <@${liar.user_id}> : ${String(liar.lies)} mensonge(s), ${String(liar.truths)} vérité(s)`))
          );
          return yield* reply(interaction, lines.join("\n"));
        }

        // Grade what the students noted in their notebooks, and find out who told them what:
        yield* tryDiscord(() => interaction.deferReply());
        const ai = yield* SchoolAi;
        const report: string[] = ["**Interrogation**"];

        for (const student of students) {
          const beliefs = (yield* ungradedBeliefs(student.id)).slice(0, MAX_BELIEFS_PER_STUDENT);

          if (beliefs.length === 0) continue;

          const scores: number[] = [];

          for (const belief of beliefs) {
            const judgement = yield* ai.generateJson({
              npcId: teacher.id,
              instructions: `${teacher.persona}\nYou are grading what the student ${student.displayName} wrote in their notebook. Compare it with the reference answer and choose "correct", "partiel" or "faux". "comment" is a teacher's sentence (praise or reprimand), without insults.`,
              conversation: `Question: ${belief.question}\nReference answer: ${belief.reference_answer}\nWhat the student wrote: ${belief.belief}`,
              schema: Judgement
            });
            yield* saveEvaluation(belief, judgement.verdict, judgement.comment);
            scores.push(scoreFor(judgement.verdict));
            if (judgement.verdict === "faux" && belief.source_user_id !== null) report.push(
              `  ${student.displayName} jure que <@${belief.source_user_id}> lui a dit : « ${belief.belief} ». ${judgement.comment}`
            );
          }

          const average = averageScore(scores);
          if (average !== null) yield* saveGrade(student.id, beliefs[0]?.subject ?? "général", average);
          report.push(`- ${student.displayName} : ${String(average)}/20`);
        }

        if (report.length === 1) report.push("Rien à corriger : les cahiers sont vides.");
        yield* tryDiscord(() =>
          interaction.editReply({
            content: report.join("\n").slice(0, 2000),
            allowedMentions: {
              parse: []
            }
          })
        );
      }),
    onError: (error, interaction) =>
      Effect.gen(function* () {
        yield* Effect.logError("School command failed", error);

        if (!interaction.isChatInputCommand()) return;

        const content = "Le professeur a un souci, réessaie plus tard.";
        yield* (
          interaction.deferred || interaction.replied
            ? tryDiscord(() => interaction.editReply({ content }))
            : tryDiscord(() =>
                interaction.reply({
                  content,
                  flags: "Ephemeral"
                })
              )
        ).pipe(Effect.ignore);
      })
  });
});

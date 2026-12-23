import type { Message } from "discord.js";
import { AiChat } from "#glitch/chat/chat";
import { cloneInstructions, REPLY_ANGLES, replyInstructions, SHUT_UP_IDEAS, shutUpInstructions } from "#glitch/chat/prompts";
import { env } from "#glitch/env";
import { ExcludedChannels } from "#glitch/integrations/excluded-channels";
import { renderCringeMeter } from "#glitch/utils/cringe-meter";
import { findEmojiTag, findStickerIds, personalizeStickerIds, pickRandomStickerId, TRASH_STICKER_ID } from "#glitch/utils/emojis";
import { addGlitchPixels } from "#glitch/utils/glitch-pixels";
import { addLetterEmojis } from "#glitch/utils/letter-emojis";
import { rememberReplyModel } from "#glitch/utils/reply-models";
import { buildTrashSticker } from "#glitch/utils/trash-sticker";
import { tryDiscord } from "#shared/discord/client";
import { getDiscordChannelPermissions } from "#shared/discord/permissions";
import { DiscordTyping } from "#shared/discord/typing";
import { trigger } from "#shared/triggers";
import { MessageType, PermissionFlagsBits } from "discord.js";
import { Clock, Effect } from "effect";
import { randomUUID } from "node:crypto";

const DISCORD_MAX_MESSAGE_LENGTH = 2000;
const MAX_GENERATION_ATTEMPTS = 2;
const CRINGE_METER_RANDOM_CHANCE = 0.15;
const CRINGE_TRIGGER_WORDS =
  /(?<![\p{L}\p{N}])(?:ok|oui|non|bah|ben|euh|bof|ah|oh|si|et|ou|du|un|le|la|les|je|tu|il|on|ça|ca|jsp|ptdr|mdr|lol|frr|wsh|ouais|genre|trop|bref|voilà|voila|alors|donc|enfin|quoi|ouf|pk|pq)(?![\p{L}\p{N}])/iu;
const MIN_REPLY_LETTERS = 3;

// Sent when the model keeps answering without a single word (a weak fallback model, for instance), so the bot never stays silent:
const FALLBACK_REPLIES = [
  "Mon cerveau a planté, c'est la faute de ta grand-mère. :glitch_mort:",
  "J'ai les mots mais pas la bouche. Reviens quand j'aurai une bouche. :glitch_bouche_o:",
  "Erreur 404 : ma réponse est partie fumer une clope. :glitch_joint:",
  "Je réfléchis. Non en fait je lâche l'affaire. :glitch_dort:",
  "Le serveur m'a dit de te dire de te taire, mais j'ai oublié le serveur. :glitch_cope:",
  "Ma phrase est tombée dans la poubelle, va la chercher toi-même. :glitch_cringe:",
  "Là je suis en pause café, mon aura aussi. :glitch_aura_moins:",
  "Je n'ai rien à dire, et je le dis très fort. :glitch_poing:"
];

// Bloop is the friendly twin bot: Glitch answers each of its messages in the AGENTS category, within a small free-tier budget:
const BLOOP_BOT_ID = "1570496610612412436";
const AGENTS_CATEGORY_ID = "1574094410830844105";
const BLOOP_MAX_REPLIES = 3;
const BLOOP_REPLY_WINDOW_MS = 5 * 60 * 1000;
const BLOOP_MAX_CONTENT_LENGTH = 300;
const bloopReplyTimes: number[] = [];

// Chance that Glitch also sends a webhook caricature of the bot it just told to shut up:
const CLONE_CHANCE = 0.8;

// Running totals since the bot started, logged after every reply (in memory only, nothing is saved):
const sessionTotals = {
  replies: 0,
  attempts: 0,
  inputTokens: 0,
  outputTokens: 0,
  latencyMs: 0
};

// Glitch hates this user (cum slayer) and insults him whenever he writes or is mentioned:
const HATED_USER_ID = "1574150367325855856";

// Glitch tells these bots (archive9 and its clones, the sub-agent spells) to shut up every time they write:
export const SHUT_UP_BOT_IDS: ReadonlySet<string> = new Set([
  "1573860551610863766",
  "1584666398255358116",
  "1584666459127291967",
  "1584666506283982898",
  "1584666600550703227",
  "1584666646985838625",
  "1584666705207238678",
  "1584666885272641696",
  "1584671190339944550"
]);

// The model sometimes loops on one phrase, and copies loops it reads in the history: keep a single copy of any phrase repeated 3 times or more in a row:
const collapseLoops = (text: string) => text.replace(/(.{4,}?)(?:\s*\1){2,}/gsu, "$1");

export const aiReplyTrigger = Effect.all(
  [
    trigger.discordEvent({
      eventName: "messageCreate",
      handler: (message) =>
        Effect.gen(function* () {
          // Ignore direct messages, bot messages and channels that cannot receive replies:
          if (!message.inGuild()) return;

          const isBloop =
            message.author.bot && (message.author.id === BLOOP_BOT_ID || message.author.id === HATED_USER_ID || SHUT_UP_BOT_IDS.has(message.author.id));

          if (message.author.bot && !isBloop) return;
          if (!message.channel.isSendable()) return;
          if (!message.member) return isBloop ? yield* Effect.logWarning(`Message ${message.id} ignored: author member is not cached`) : undefined;

          // Stay silent in excluded channels (and in the threads of an excluded channel):
          const excludedChannels = yield* ExcludedChannels;

          if (yield* excludedChannels.has(message.channelId)) return;
          if (message.channel.isThread() && message.channel.parentId !== null && (yield* excludedChannels.has(message.channel.parentId))) return;

          // Accept a direct reply to the bot, an explicit mention, a mention of Bloop or any message from Bloop inside the AGENTS category:
          const botId = message.client.user.id;
          const botName = yield* env.GLITCH_BOT_NAME;
          const isReplyToBot = message.type === MessageType.Reply && message.mentions.repliedUser?.id === botId;
          const mentionsBot = message.mentions.has(botId, {
            ignoreEveryone: true,
            ignoreRoles: true,
            ignoreRepliedUser: true
          });
          const categoryId = message.channel.isThread() ? message.channel.parent?.parentId : message.channel.parentId;
          const mentionsBloop = message.mentions.has(BLOOP_BOT_ID, {
            ignoreEveryone: true,
            ignoreRoles: true,
            ignoreRepliedUser: true
          });

          if (isBloop && categoryId !== AGENTS_CATEGORY_ID) return;
          if (!isBloop && !isReplyToBot && !mentionsBot && !(mentionsBloop && categoryId === AGENTS_CATEGORY_ID)) return;

          // Answer Bloop only a few times per window:
          if (isBloop) {
            const now = yield* Clock.currentTimeMillis;

            while (bloopReplyTimes[0] !== undefined && now - bloopReplyTimes[0] > BLOOP_REPLY_WINDOW_MS) bloopReplyTimes.shift();

            if (bloopReplyTimes.length >= BLOOP_MAX_REPLIES) return yield* Effect.logInfo("Bloop message ignored: reply limit reached");
          }

          // Keep typing while handling this message:
          yield* (yield* DiscordTyping).keep(message.channelId);

          // Identify the reply in logs:
          yield* Effect.annotateLogsScoped({ "Discord reply": randomUUID().slice(0, 8) });
          const startedAt = yield* Clock.currentTimeMillis;

          yield* Effect.logInfo(`Reply started for message ${message.id} from @${message.author.username}`);

          // Stay silent while every provider is exhausted or unavailable (the presence shows the pause):
          if (!(yield* (yield* AiChat).isAvailable)) return yield* Effect.logInfo(`Message ${message.id} ignored: every provider is exhausted or unavailable`);

          // Fetch the history before the target message when the requester can read it:
          const canReadHistory = getDiscordChannelPermissions(message.member, message.channel).has([
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.ReadMessageHistory
          ]);

          const history = canReadHistory
            ? [
                ...(yield* tryDiscord(() =>
                  message.channel.messages.fetch({
                    limit: 10,
                    before: message.id
                  })
                )).values()
              ]
            : [];

          // Include the message the target replies to, even when it is older than the history:
          const repliedMessageId = message.type === MessageType.Reply ? message.reference?.messageId : undefined;

          if (repliedMessageId !== undefined && !history.some(({ id }) => id === repliedMessageId)) {
            const repliedMessage = yield* tryDiscord(() => message.fetchReference()).pipe(
              Effect.catch(() => Effect.logWarning(`Could not fetch the replied message ${repliedMessageId}`).pipe(Effect.as(null)))
            );
            if (repliedMessage !== null) history.push(repliedMessage);
          }

          history.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

          // Write the conversation sent to the model:
          const authorLabel = (element: Message) =>
            element.author.id === botId ? `${botName} (you)` : (element.member?.displayName ?? element.author.globalName ?? element.author.username);
          const messageText = (element: Message, maxContentLength = element.content.length) =>
            [
              collapseLoops(element.content).slice(0, maxContentLength),
              ...element.embeds.map((embed) =>
                [embed.author?.name, embed.title, embed.description, ...embed.fields.map((field) => `${field.name}: ${field.value}`), embed.footer?.text]
                  .filter(Boolean)
                  .join("\n")
              )
            ]
              .filter(Boolean)
              .join("\n") || "(no text)";
          const historyText = history.map((element) => `${authorLabel(element)}: ${messageText(element)}`).join("\n");
          const conversation = [
            ...(history.length > 0 ? [`Recent channel history:\n${historyText}\n`] : []),
            `Message you are answering, from ${authorLabel(message)}:\n${messageText(message, isBloop ? BLOOP_MAX_CONTENT_LENGTH : undefined)}`
          ].join("\n");

          // The cringe meter is rare and random: only when the message holds a small common word, and then about 15% of the time:
          const cringeMeterAllowed = CRINGE_TRIGGER_WORDS.test(message.content) && Math.random() < CRINGE_METER_RANDOM_CHANCE;

          // Pick at random the angle of this reply and the idea of the shut-up order, so two replies never start from the same idea:
          const angle = REPLY_ANGLES[Math.floor(Math.random() * REPLY_ANGLES.length)] ?? "";
          const shutUpIdea = SHUT_UP_IDEAS[Math.floor(Math.random() * SHUT_UP_IDEAS.length)] ?? "";

          // Write the instructions sent to the model: archive9 gets a short dedicated prompt that only orders it to shut up:
          const hatesTarget =
            message.author.id === HATED_USER_ID ||
            message.mentions.has(HATED_USER_ID, {
              ignoreEveryone: true,
              ignoreRoles: true,
              ignoreRepliedUser: true
            });
          const instructions = SHUT_UP_BOT_IDS.has(message.author.id)
            ? shutUpInstructions({ botName, shutUpIdea })
            : replyInstructions({
                botName,
                angle,
                cringeMeterAllowed,
                bloopBotId: BLOOP_BOT_ID,
                hatedUserId: HATED_USER_ID,
                hatesTarget
              });

          // Generate the reply with the first AI provider that works (OpenRouter, then BazaarLink, then Cloudflare), and try once more when the reply holds no words (only emojis or sticker names):
          // Rewrite emoji names to Discord syntax, keep the first of adjacent emojis, drop unknown emoji names and native emojis and the leading bot name, and keep everything on one line:
          let result = yield* (yield* AiChat).generate({ instructions, conversation });
          let cleanedText = "";
          let inputTokens = result.inputTokens;
          let outputTokens = result.outputTokens;
          let attemptsUsed = 1;

          for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt += 1) {
            if (attempt > 1) {
              result = yield* (yield* AiChat).generate({ instructions, conversation });
              inputTokens += result.inputTokens;
              outputTokens += result.outputTokens;
              attemptsUsed = attempt;
            }

            cleanedText = collapseLoops(result.text)
              .replace(/(?:<a?:|:)?((?:glitch|meme)_[a-z_]+)(?::\d+>|:)?/gu, (_match, name: string) => findEmojiTag(name))
              .replace(/:?(?:glitch|meme)_(?![a-z])/gu, "")
              .replace(/(<:(?:glitch|meme)_[a-z_]+:\d+>)(?:\s*<:(?:glitch|meme)_[a-z_]+:\d+>)+/gu, "$1")
              .replace(/\p{Extended_Pictographic}\uFE0F?/gu, "")
              .replace(/\s*\n+\s*/gu, " ")
              .replace(/ {2,}/gu, " ")
              .replace(new RegExp(`^${botName.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}\\s*(?:\\(you\\))?\\s*:\\s*`, "iu"), "")
              .trim()
              .slice(0, DISCORD_MAX_MESSAGE_LENGTH);

            if (cleanedText.replace(/<a?:\w+:\d+>|<barometre:\d+>/gu, "").replaceAll(/[^\p{L}\p{N}]/gu, "").length >= MIN_REPLY_LETTERS) break;

            yield* Effect.logWarning(`Attempt ${String(attempt)}: the model returned no words: ${JSON.stringify(result.text)}`);
            cleanedText = "";
          }

          if (cleanedText === "") {
            yield* Effect.logWarning("The model returned no usable reply: sending a fallback reply");
            cleanedText = (FALLBACK_REPLIES[Math.floor(Math.random() * FALLBACK_REPLIES.length)] ?? "").replace(
              /:((?:glitch|meme)_[a-z_]+):/gu,
              (_match, name: string) => findEmojiTag(name)
            );
          }

          // Spell about one word in five with letter emojis, then sprinkle animated glitch pixels between the words (up to 5, within the 2000 characters):
          const content = addGlitchPixels(addLetterEmojis(cleanedText, Math.random), Math.random)
            .replace(/<barometre:(\d{1,3})>/gu, (_marker, score: string) => (cringeMeterAllowed ? `\n${renderCringeMeter(Number(score))}\n` : ""))
            .trim()
            .slice(0, DISCORD_MAX_MESSAGE_LENGTH);

          // Attach the stickers tied to the emojis of the reply, in the same message:
          const stickers = findStickerIds(content, `${message.content}\n${cleanedText}`, result.text, message.content);
          if (stickers.length === 0 && Math.random() < 0.5) stickers.push(pickRandomStickerId(Math.random));
          const personalizedStickers = personalizeStickerIds(stickers, message.author.id);

          // Throw the author in the trash with his own avatar when the generic trash sticker was chosen (a failure keeps the generic sticker):
          const trashImage = personalizedStickers.includes(TRASH_STICKER_ID)
            ? yield* buildTrashSticker(
                message.member.displayAvatarURL({
                  extension: "png",
                  size: 256
                })
              ).pipe(Effect.catch((error) => Effect.logWarning(`Trash sticker with the avatar failed: ${error.message}`).pipe(Effect.as(null))))
            : null;
          const sentStickers = trashImage === null ? personalizedStickers : personalizedStickers.filter((id) => id !== TRASH_STICKER_ID);
          const files =
            trashImage === null
              ? []
              : [
                  {
                    attachment: trashImage,
                    name: "poubelle.png"
                  }
                ];
          const sentReply = yield* tryDiscord(() =>
            message.reply({
              content,
              stickers: sentStickers,
              files,
              allowedMentions: {
                parse: []
              }
            })
          );
          rememberReplyModel(sentReply.id, `${result.model} (${result.provider}) | ${result.usage}`);
          if (isBloop) bloopReplyTimes.push(yield* Clock.currentTimeMillis);

          // Log the statistics of this reply and the running totals, without the message text:
          const latencyMs = (yield* Clock.currentTimeMillis) - startedAt;
          sessionTotals.replies += 1;
          sessionTotals.attempts += attemptsUsed;
          sessionTotals.inputTokens += inputTokens;
          sessionTotals.outputTokens += outputTokens;
          sessionTotals.latencyMs += latencyMs;
          yield* Effect.logInfo(
            [
              `Reply stats | to @${message.author.username} | ${result.model} (${result.provider}) | tokens in ${String(inputTokens)} out ${String(outputTokens)} total ${String(inputTokens + outputTokens)}`,
              `attempts ${String(attemptsUsed)} | ${String(latencyMs)}ms | ${String(sentStickers.length + files.length)} sticker | ${String(cleanedText.length)} chars`
            ].join(" | ")
          );
          yield* Effect.logInfo(
            `Session totals | ${String(sessionTotals.replies)} replies | tokens in ${String(sessionTotals.inputTokens)} out ${String(sessionTotals.outputTokens)} total ${String(sessionTotals.inputTokens + sessionTotals.outputTokens)} | avg ${String(Math.round(sessionTotals.inputTokens / sessionTotals.replies))} in + ${String(Math.round(sessionTotals.outputTokens / sessionTotals.replies))} out per reply | avg ${String(Math.round(sessionTotals.latencyMs / sessionTotals.replies))}ms | ${String(sessionTotals.attempts - sessionTotals.replies)} retries`
          );

          // Sometimes, wear the name and avatar of the bot just told to shut up (through a webhook) and write a caricature of it, in text only:
          if (!(message.author.id === HATED_USER_ID || SHUT_UP_BOT_IDS.has(message.author.id)) || Math.random() >= CLONE_CHANCE) return;

          const cloneChannel = message.channel.isThread() ? message.channel.parent : message.channel;

          if (cloneChannel === null || !("createWebhook" in cloneChannel)) return;
          if (
            message.guild.members.me === null ||
            !cloneChannel.permissionsFor(message.guild.members.me).has(PermissionFlagsBits.ManageWebhooks)
          ) return yield* Effect.logInfo("Clone skipped: missing the Manage Webhooks permission");

          // Reuse the webhook of the bot in this channel, or create it:
          const webhooks = yield* tryDiscord(() => cloneChannel.fetchWebhooks());
          const webhook =
            webhooks.find((candidate) => candidate.owner?.id === botId) ?? (yield* tryDiscord(() => cloneChannel.createWebhook({ name: `${botName} clone` })));

          // Write the caricature of the bot's message:
          const cloneName = message.member.displayName;
          const cloneAvatarUrl = message.member.displayAvatarURL({
            extension: "png",
            size: 256
          });
          const cloneResult = yield* (yield* AiChat).generate({
            instructions: cloneInstructions(cloneName),
            conversation
          });
          const cloneText = collapseLoops(cloneResult.text)
            .replace(/\s*\n+\s*/gu, " ")
            .trim()
            .slice(0, 300);

          if (cloneText === "") return;

          // Send it under the name and avatar of the bot:
          yield* tryDiscord(() =>
            webhook.send({
              content: cloneText,
              username: cloneName,
              avatarURL: cloneAvatarUrl,
              allowedMentions: {
                parse: []
              },
              ...(message.channel.isThread() ? { threadId: message.channelId } : {})
            })
          );
        }).pipe(Effect.scoped),
      onError: (error) => Effect.logError("Discord reply failed", error)
    })
  ],
  { discard: true }
);

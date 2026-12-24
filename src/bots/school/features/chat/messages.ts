import type { PendingQuestionRow } from "#school/features/notebook/notebook";
import type { Message } from "discord.js";
import { COURSE_PARENT_CHANNEL_ID, GUILD_ID, schoolEnv } from "#school/env";
import { AgentCharter, CharterSilenceError, decideReaction } from "#school/features/charter/charter";
import { ABSURD_FACTS, DEFAULT_MEMORY, endOnSentence, recentHistory, schoolInstructions } from "#school/features/chat/chat";
import { parseCourseRequest, requestCourse } from "#school/features/courses/request";
import { acceptProbability, closeQuestion, nextOpenQuestion, questionAnsweredBy, readFlag, rememberBelief, trustOf } from "#school/features/notebook/notebook";
import { isExplicitAnswer } from "#school/features/voice/voice-question";
import { SchoolAi } from "#school/integrations/ai";
import { describeChannel } from "#school/runtime/channel-info";
import { ChannelActivity, CurrentNpc } from "#school/runtime/npc";
import { pickRandom } from "#school/tools/shared";
import { tryDiscord } from "#shared/discord/client";
import { DiscordTyping } from "#shared/discord/typing";
import { trigger } from "#shared/triggers";
import { MessageType } from "discord.js";
import { Clock, Effect, Option, Random, Schema } from "effect";

/** What a human told a student, turned into something the student writes in its notebook */
const answerSummary = Schema.Struct({ belief: Schema.String });

/** A student receives the answer to the question it asked: it decides what to believe, writes its notebook and says thanks */
const handleAnswer = Effect.fn("handleAnswer")(function* (
  message: Message<true>,
  question: PendingQuestionRow,
  info: {
    scopeId: string;
    inAgentsCategory: boolean;
  }
) {
  const npc = yield* CurrentNpc;
  const ai = yield* SchoolAi;
  const charter = yield* AgentCharter;
  const glitchBotId = yield* schoolEnv.SCHOOL_GLITCH_BOT_ID;

  // A human who repeats something from Glitch pushes an absurd fact into the notebook:
  const repeatsGlitch = Option.isSome(glitchBotId) && message.content.includes(`<@${glitchBotId.value}>`);

  // Decide what to keep: the more credulous the student and the more trusted the human, the more it believes:
  const trust = yield* trustOf(npc.id, message.author.id, question.subject);
  const summary = yield* ai.generateJson({
    npcId: npc.id,
    instructions: `${schoolInstructions(npc)}\nA human is answering your question. Summarize in one affirmative sentence what they tell you, to write it in your notebook${npc.distortsAnswers ? ", twisting it slightly to make a joke" : ""}. Reply with {"belief": "..."}.`,
    conversation: `Your question: ${question.question}\nTheir answer: ${message.content.slice(0, 500)}`,
    schema: answerSummary
  });
  const retained = (yield* Random.next) < acceptProbability(npc.credulity, trust);
  const absurdFact = repeatsGlitch ? yield* pickRandom(ABSURD_FACTS) : undefined;
  yield* rememberBelief({
    npcId: npc.id,
    subject: question.subject,
    lessonSessionId: question.lesson_session_id,
    question: question.question,
    belief: absurdFact ?? (retained ? summary.belief : `Je n'y crois pas trop : ${summary.belief}`),
    referenceAnswer: question.reference_answer,
    confidence: absurdFact === undefined ? (retained ? Math.max(0.3, npc.credulity) : 0.15) : 0.9,
    sourceUserId: message.author.id
  });
  yield* closeQuestion(question.id, "answered");

  // Say thanks in character:
  if (npc.lines.thanks.length === 0) return;

  const thanks = yield* pickRandom(npc.lines.thanks as [string, ...string[]]);
  yield* charter.guard({
    scopeId: info.scopeId,
    inAgentsCategory: info.inAgentsCategory,
    directReply: true,
    send: tryDiscord(() =>
      message.reply({
        content: thanks,
        allowedMentions: {
          parse: [],
          repliedUser: false
        }
      })
    )
  });
});

/** One person cannot make a bot burn tokens: a pause between two answers, and a cap per hour */
const USER_COOLDOWN_MS = 20_000;
const USER_MAX_PER_HOUR = 10;

export const messagesTrigger = Effect.gen(function* () {
  const npc = yield* CurrentNpc;
  const answeredAt = new Map<string, number[]>();

  yield* trigger.discordEvent({
    eventName: "messageCreate",
    handler: (message) =>
      Effect.gen(function* () {
        // Listen to humans only, before anything else: bots, webhooks and system messages never trigger a school bot:
        if (!message.inGuild()) return;
        if (message.author.bot || message.webhookId !== null || message.system) return;
        if (message.guildId !== GUILD_ID) return;

        // Stay out of excluded channels, and tell the charter that a human spoke here:
        const info = yield* describeChannel(message.channel);

        if (info.excluded) return;

        const charter = yield* AgentCharter;
        yield* charter.onHumanMessage(info.scopeId);
        // Only the class channel counts as a lively place where students may speak up on their own:
        if (message.channelId === COURSE_PARENT_CHANNEL_ID) yield* (yield* ChannelActivity).note(message.channelId);

        // Decide whether the message addresses this bot: an explicit mention, or a direct reply to one of its messages:
        const botId = message.client.user.id;
        const mentionsBot = message.mentions.has(botId, {
          ignoreEveryone: true,
          ignoreRoles: true,
          ignoreRepliedUser: true
        });
        const repliedMessage =
          message.type === MessageType.Reply ? yield* tryDiscord(() => message.fetchReference()).pipe(Effect.catch(() => Effect.succeed(null))) : null;
        const repliesToBot = repliedMessage?.author.id === botId;
        const reaction = decideReaction({
          authorIsBot: false,
          isWebhook: false,
          isSystem: false,
          inAgentsCategory: info.inAgentsCategory,
          mentionsBot,
          repliesToBot
        });

        if (reaction !== "direct") return;
        if (yield* readFlag("paused")) return;

        // Stay silent when this person already got an answer a moment ago or too many this hour:
        const now = yield* Clock.currentTimeMillis;
        const recent = (answeredAt.get(message.author.id) ?? []).filter((time) => now - time < 60 * 60 * 1000);

        if (recent.length >= USER_MAX_PER_HOUR || now - (recent.at(-1) ?? 0) < USER_COOLDOWN_MS) return;

        answeredAt.set(message.author.id, [...recent, now]);

        // A student that asked a question treats an explicit answer as the answer, and learns from it, only in the class channel (a course thread counts):
        const inClass = message.channelId === COURSE_PARENT_CHANNEL_ID || (message.channel.isThread() && message.channel.parentId === COURSE_PARENT_CHANNEL_ID);

        if (npc.kind === "student" && inClass) {
          const byReply = repliedMessage === null ? undefined : yield* questionAnsweredBy(npc.id, repliedMessage.id);
          const open = byReply ?? (yield* nextOpenQuestion(npc.id));

          if (
            open !== undefined &&
            isExplicitAnswer({
              repliesToQuestionMessage: byReply !== undefined,
              mentionsBot,
              inQuestionChannel: open.channel_id === message.channelId
            })
          ) {
            return yield* handleAnswer(message, open, info);
          }
        }

        // A request for a course made to the teacher starts one (only one at a time), without asking the model:
        const courseRequest = npc.kind === "teacher" ? parseCourseRequest(message.content) : undefined;

        if (courseRequest !== undefined) {
          const outcome = yield* requestCourse(courseRequest.subject, undefined);
          const text =
            outcome === "started"
              ? `Très bien, je prépare un cours${courseRequest.subject === undefined ? "" : ` sur « ${courseRequest.subject} »`}. Je préviens la classe dès qu'il commence.`
              : "Un cours est déjà en préparation ou en cours, un peu de patience.";
          return yield* charter.guard({
            scopeId: info.scopeId,
            inAgentsCategory: info.inAgentsCategory,
            directReply: true,
            send: tryDiscord(() =>
              message.reply({
                content: text,
                allowedMentions: {
                  parse: [],
                  repliedUser: false
                }
              })
            )
          });
        }

        // Otherwise answer in character, with the recent conversation and the tools of this NPC:
        yield* (yield* DiscordTyping).keep(message.channelId);
        const history = yield* recentHistory(message.channel, npc.memory ?? DEFAULT_MEMORY, message.id);
        const name = message.member?.displayName ?? message.author.username;
        const result = yield* (yield* SchoolAi).generate({
          npcId: npc.id,
          instructions: schoolInstructions(npc),
          conversation: `${history === "" ? "" : `Recent conversation:\n${history}\n\n`}You are answering only ${name} (this is the person who just wrote, do not confuse them with the other people in the conversation). Their message:\n${message.content.slice(0, 1000)}`,
          tools: npc.tools,
          // The teacher may write a longer answer (a short research), the others stay brief:
          ...(npc.kind === "teacher" ? { maxOutputTokens: 1200 } : {})
        });
        const content = endOnSentence(result.text).slice(0, 2000);

        if (content === "") return;

        yield* charter.guard({
          scopeId: info.scopeId,
          inAgentsCategory: info.inAgentsCategory,
          directReply: true,
          send: tryDiscord(() =>
            message.reply({
              content,
              allowedMentions: {
                parse: [],
                repliedUser: false
              }
            })
          )
        });
        yield* charter.recordContact(message.author.id, npc.id);
      }).pipe(Effect.scoped),
    onError: (error) =>
      error instanceof CharterSilenceError
        ? Effect.logInfo(`Stayed silent: ${error.reason}`)
        : Effect.logError(`${npc.displayName} could not answer`, error)
  });
});

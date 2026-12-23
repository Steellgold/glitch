import type { SendableChannels } from "discord.js";
import { DiscordClient, tryDiscord } from "#core/discord.client";
import { trigger } from "#core/trigger";
import { AgentCharter } from "#school/integrations/agent-charter";
import { closeQuestion, markQuestionAsked, nextOpenQuestion, readFlag } from "#school/integrations/notebook.helper";
import { SchoolAi } from "#school/integrations/school-ai.client";
import { readConfig } from "#school/integrations/school-config";
import { SchoolDb } from "#school/integrations/school-db.client";
import { describeChannel } from "#school/runtime/channel-info";
import { DEFAULT_MEMORY, recentHistory, schoolInstructions } from "#school/runtime/chat";
import { ChannelActivity, CurrentNpc, isQuietHour } from "#school/runtime/npc";
import { firstWaitMs, pleadDelayMs, pleadLine, QUESTION_TIMEOUT_MS } from "#school/voice/voice-question";
import { Clock, Effect, Random } from "effect";

const MIN_RECENT_MESSAGES = 5;
const ACTIVITY_WINDOW_MS = 10 * 60 * 1000;
const GLOBAL_COOLDOWN_MS = 2 * 60 * 1000;

/** After asking its question, a student calls for help until a human answers it explicitly, then gives up */
const pleadUntilAnswered = Effect.fn("pleadUntilAnswered")(function* (questionId: number, channel: SendableChannels, scopeId: string) {
  const npc = yield* CurrentNpc;
  const db = yield* SchoolDb;
  const charter = yield* AgentCharter;
  const startedAt = yield* Clock.currentTimeMillis;

  yield* Effect.sleep(firstWaitMs(yield* Random.next));
  for (let attempt = 0; ; attempt += 1) {
    // Stop as soon as a human answered the question explicitly:
    const row = yield* db.get<{ status: string }>("SELECT status FROM pending_questions WHERE id = ?", questionId);
    if (row?.status !== "open") return;

    // After the timeout, say goodbye and give up:
    if ((yield* Clock.currentTimeMillis) - startedAt > QUESTION_TIMEOUT_MS) {
      const goodbye = npc.lines.giveUp[0];
      if (goodbye !== undefined) yield* charter.guard({ scopeId, inAgentsCategory: true, directReply: false, send: tryDiscord(() => channel.send({ content: goodbye, allowedMentions: { parse: [] } })) });
      yield* closeQuestion(questionId, "expired");
      return;
    }

    // Call again, louder each time:
    const line = pleadLine(npc.lines, attempt);
    if (line === undefined) return;
    yield* charter.guard({ scopeId, inAgentsCategory: true, directReply: false, send: tryDiscord(() => channel.send({ content: line, allowedMentions: { parse: [] } })) });
    yield* Effect.sleep(pleadDelayMs(attempt, yield* Random.next));
  }
});

/** Every minute, an NPC may speak up in the class channel when it is lively (never elsewhere, never to a bot) */
export const spontaneousTrigger = Effect.gen(function* () {
  const npc = yield* CurrentNpc;
  let lastSpokeAt = 0;

  yield* trigger.cron({
    cronName: `spontaneous-${npc.id}`,
    cronPattern: "* * * * *",
    triggerAtStartup: false,
    handler: Effect.gen(function* () {
      // Stay quiet at night, when paused, and while cooling down (this bot, then the whole school):
      const now = yield* Clock.currentTimeMillis;
      const config = yield* readConfig();
      const window = { startHour: config.courseStartHour, endHour: config.courseEndHour, timeZone: config.timeZone };
      if (isQuietHour(now, window) || (yield* readFlag("paused"))) return;
      if (now - lastSpokeAt < npc.cooldownMinutes * 60_000) return;
      const db = yield* SchoolDb;
      const global = yield* db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'last_spontaneous_at'");
      if (now - Number(global?.value ?? 0) < GLOBAL_COOLDOWN_MS) return;

      // Only a lively conversation, and only by chance:
      const active = yield* (yield* ChannelActivity).activeChannels(MIN_RECENT_MESSAGES, ACTIVITY_WINDOW_MS);
      if (active.length === 0 || (yield* Random.next) >= npc.spontaneousRate) return;
      const channelId = active[yield* Random.nextIntBetween(0, active.length, { halfOpen: true })];
      if (channelId === undefined) return;
      const client = yield* DiscordClient;
      const channel = yield* tryDiscord(() => client.channels.fetch(channelId));
      if (channel?.isSendable() !== true || channel.isDMBased()) return;
      const info = yield* describeChannel(channel);
      if (!info.inAgentsCategory || info.excluded) return;

      // Never pile on a bot's message, and respect the agent turn limit of the channel:
      if ("lastMessage" in channel && channel.lastMessage?.author.bot === true) return;
      const charter = yield* AgentCharter;
      if ((yield* charter.turnsSinceHuman(info.scopeId)) >= (yield* charter.readLimit)) return;
      lastSpokeAt = now;
      yield* db.run("INSERT INTO settings (key, value) VALUES ('last_spontaneous_at', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", String(now));

      // A student with a question it has not asked yet asks it, then calls for help until a human answers it:
      const question = npc.kind === "student" ? yield* nextOpenQuestion(npc.id) : undefined;
      if (question?.channel_id === null) {
        const asked = yield* charter.guard({ scopeId: info.scopeId, inAgentsCategory: true, directReply: false, send: tryDiscord(() => channel.send({ content: question.question, allowedMentions: { parse: [] } })) });
        yield* markQuestionAsked(question.id, channel.id, asked.id);
        yield* Effect.forkDetach(pleadUntilAnswered(question.id, channel, info.scopeId).pipe(
          Effect.catch((error) => Effect.logInfo(`${npc.displayName} stopped calling for help: ${String(error)}`)),
        ));
        return;
      }

      // Otherwise make a short remark in character about the conversation:
      const history = yield* recentHistory(channel, npc.memory ?? DEFAULT_MEMORY);
      const result = yield* (yield* SchoolAi).generate({
        npcId: npc.id,
        instructions: schoolInstructions(npc),
        conversation: `Conversation récente :\n${history}\n\nIntervient spontanément avec une courte remarque dans ton personnage (une ou deux phrases), liée à la conversation si c'est naturel.`,
      });
      const content = result.text.replaceAll(/\s*\n+\s*/gu, " ").trim().slice(0, 2000);
      if (content === "") return;
      yield* charter.guard({ scopeId: info.scopeId, inAgentsCategory: true, directReply: false, send: tryDiscord(() => channel.send({ content, allowedMentions: { parse: [] } })) });
    }).pipe(Effect.catchTag("CharterSilenceError", (error) => Effect.logInfo(`Stayed silent: ${error.reason}`))),
  });
});

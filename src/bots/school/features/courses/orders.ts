import type { VoiceRoom } from "#school/features/voice/voice-rooms";
import { AGENTS_CATEGORY_ID, AUTHORIZED_VOICE_CATEGORIES, COURSE_PARENT_CHANNEL_ID, GUILD_ID } from "#school/env";
import { AgentCharter, CharterViolationError, checkThreadCreation } from "#school/features/charter/charter";
import { VoicePlayer } from "#school/features/voice/voice-player";
import { pickVoiceRoom } from "#school/features/voice/voice-rooms";
import { Order } from "#school/ipc";
import { describeChannel } from "#school/runtime/channel-info";
import { CurrentNpc, splitMessage } from "#school/runtime/npc";
import { DiscordClient, tryDiscord } from "#shared/discord/client";
import { trigger } from "#shared/triggers";
import { ChannelType, PermissionFlagsBits, Routes, ThreadAutoArchiveDuration } from "discord.js";
import { Effect, Schema } from "effect";

const DISCORD_MESSAGE_LIMIT = 1900;

export class OrderRefusedError extends Schema.TaggedError<OrderRefusedError>()("OrderRefusedError", { reason: Schema.String }) {}

/** Read the reason of a failure in one line, whatever its kind */
const describeFailure = (error: unknown) => {
  if (typeof error === "object" && error !== null && "reason" in error && typeof error.reason === "string") return error.reason;

  return error instanceof Error ? error.message : String(error);
};

/**
 * Check, without writing anything, that the course channel is in the AGENTS category, accepts threads
 * and that the bot has every permission needed (run at startup and before each thread)
 */
export const verifyCourseChannel = Effect.fn("verifyCourseChannel")(function* () {
  const client = yield* DiscordClient;
  const guildId = GUILD_ID;
  const parentId = COURSE_PARENT_CHANNEL_ID;
  const agentsCategoryId = AGENTS_CATEGORY_ID;
  const guild = yield* tryDiscord(() => client.guilds.fetch(guildId));
  const channel = yield* tryDiscord(() => guild.channels.fetch(parentId));
  const me = yield* tryDiscord(() => guild.members.fetchMe());

  if (channel === null || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    return yield* new CharterViolationError({ reason: "The course channel is missing or cannot hold threads" });
  }

  const violation = checkThreadCreation({
    parentChannelId: channel.id,
    allowedParentChannelId: parentId,
    parentCategoryId: channel.parentId,
    agentsCategoryId,
    permissions: channel.permissionsFor(me).bitfield,
    parentAcceptsThreads: true
  });

  if (violation !== null) return yield* violation;

  return channel;
});

/** Every existing voice channel of the server, with what the bot may do in it (nothing is created) */
const listVoiceRooms = Effect.fn("listVoiceRooms")(function* () {
  const client = yield* DiscordClient;
  const guildId = GUILD_ID;
  const guild = yield* tryDiscord(() => client.guilds.fetch(guildId));
  const me = yield* tryDiscord(() => guild.members.fetchMe());
  const channels = yield* tryDiscord(() => guild.channels.fetch());
  const rooms: VoiceRoom[] = [];

  for (const channel of channels.values()) {
    if (channel?.type !== ChannelType.GuildVoice) continue;

    const permissions = channel.permissionsFor(me);
    rooms.push({
      id: channel.id,
      categoryId: channel.parentId,
      isAfk: guild.afkChannelId === channel.id,
      userLimit: channel.userLimit,
      members: channel.members.size,
      canView: permissions.has(PermissionFlagsBits.ViewChannel),
      canConnect: permissions.has(PermissionFlagsBits.Connect),
      canSpeak: permissions.has(PermissionFlagsBits.Speak)
    });
  }

  return rooms;
});

/** Carry out the orders of the supervisor (course speech, thread, voice) and answer each one */
export const ordersTrigger = Effect.gen(function* () {
  const npc = yield* CurrentNpc;

  const execute = Effect.fn("executeOrder")(function* (order: Order) {
    const client = yield* DiscordClient;
    const charter = yield* AgentCharter;
    const player = yield* VoicePlayer;

    // Write a message with its files, taking one turn in each scope (the charter refuses past the limit):
    if (order.type === "say") {
      const channel = yield* tryDiscord(() => client.channels.fetch(order.channelId));

      if (channel?.isSendable() !== true) return yield* new OrderRefusedError({ reason: "The channel cannot receive messages" });

      const info = yield* describeChannel(channel);

      if (info.excluded) return yield* new OrderRefusedError({ reason: "The channel is excluded" });

      const chunks = splitMessage(order.text, DISCORD_MESSAGE_LIMIT);
      const send: Effect.Effect<void, unknown> = Effect.forEach(
        chunks.entries(),
        ([index, content]) =>
          tryDiscord(() =>
            channel.send({
              content,
              files: index === 0 ? order.files.map((attachment) => ({ attachment })) : [],
              allowedMentions: {
                parse: []
              }
            })
          ),
        { discard: true }
      );
      const guarded = order.scopeIds.reduce<Effect.Effect<void, unknown>>(
        (inner, scopeId) =>
          charter.guard({
            scopeId,
            inAgentsCategory: info.inAgentsCategory,
            directReply: false,
            send: inner
          }),
        send
      );
      yield* guarded;
      return undefined;
    }

    // Play a clip in the joined voice channel, taking one turn of its scope:
    if (order.type === "play") {
      yield* charter.guard({
        scopeId: order.scopeId,
        inAgentsCategory: true,
        directReply: false,
        send: player.play(order.file)
      });
      return undefined;
    }
    if (order.type === "join") {
      // Everyone but the teacher joins muted, and unmutes only to speak:
      yield* player.join(order.channelId, npc.kind !== "teacher");
      return undefined;
    }
    if (order.type === "leave") {
      yield* player.leave();
      return undefined;
    }

    // The orders below belong to the teacher alone:
    if (npc.kind !== "teacher") return yield* new OrderRefusedError({ reason: "Only the teacher may do this" });

    // Open the course thread: the single Discord write of the school, checked by the charter first:
    if (order.type === "createThread") {
      const channel = yield* verifyCourseChannel();
      const thread = yield* tryDiscord(() =>
        channel.threads.create({
          name: order.name,
          autoArchiveDuration: ThreadAutoArchiveDuration.OneHour
        })
      );
      return thread.id;
    }

    // Set (or clear) the status line of an existing voice channel, only in an authorized category:
    if (order.type === "setVoiceStatus") {
      const channel = yield* tryDiscord(() => client.channels.fetch(order.channelId));

      if (channel?.isVoiceBased() !== true || channel.isThread() || channel.parentId === null || !AUTHORIZED_VOICE_CATEGORIES.includes(channel.parentId)) {
        return yield* new OrderRefusedError({ reason: "The voice channel is not in an authorized category" });
      }

      yield* tryDiscord(() =>
        client.rest.put(Routes.channelVoiceStatus(order.channelId), {
          body: { status: order.status }
        })
      );
      return undefined;
    }

    // Give the course voice room: the one a human chose (checked), or one drawn at random among the existing rooms of the audio category where everyone fits:
    if (order.type === "courseRoom") {
      const rooms = yield* listVoiceRooms();

      if (order.forcedRoomId !== undefined) {
        const forced = rooms.find((room) => room.id === order.forcedRoomId);

        if (forced === undefined || forced.categoryId === null || !AUTHORIZED_VOICE_CATEGORIES.includes(forced.categoryId)) {
          return yield* new OrderRefusedError({ reason: "The chosen voice channel is not in the audio category" });
        }

        if (!forced.canView || !forced.canConnect || !forced.canSpeak) return yield* new OrderRefusedError({
          reason: "The bots cannot join and speak in the chosen voice channel"
        });

        return forced.id;
      }

      const room = yield* pickVoiceRoom(rooms, {
        authorizedCategories: AUTHORIZED_VOICE_CATEGORIES,
        botsNeeded: order.botsNeeded
      });
      return room?.id ?? "none";
    }

    // Read what humans wrote in a channel (the questions of the thread):
    const channel = yield* tryDiscord(() => client.channels.fetch(order.channelId));

    if (channel?.isTextBased() !== true) return yield* new OrderRefusedError({ reason: "The channel cannot be read" });

    const messages = yield* tryDiscord(() =>
      channel.messages.fetch({
        limit: 50,
        ...(order.afterMessageId === undefined ? {} : { after: order.afterMessageId })
      })
    );
    const texts = [...messages.values()]
      .filter((message) => !message.author.bot && !message.system && message.content !== "")
      .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
      .map((message) => `${message.member?.displayName ?? message.author.username} : ${message.content.slice(0, 500)}`);
    return JSON.stringify(texts);
  });

  yield* trigger.processMessage({
    handler: (raw) =>
      Effect.gen(function* () {
        // The login signal is handled at startup, not an order:
        if (typeof raw === "object" && raw !== null && "type" in raw && raw.type === "go") return;

        const order = yield* Schema.decodeUnknownEffect(Order)(raw);
        const outcome = yield* execute(order).pipe(
          Effect.map((data) => ({
            ok: true,
            ...(data === undefined ? {} : { data })
          })),
          Effect.catch((error) =>
            Effect.succeed({
              ok: false,
              error: describeFailure(error)
            })
          )
        );
        yield* Effect.sync(() =>
          process.send?.({
            type: "reply",
            id: order.id,
            ...outcome
          })
        );
      })
  });
});

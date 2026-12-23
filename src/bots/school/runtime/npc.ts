import type { NpcDefinition } from "#school/npcs/definition";
import { npcEnv } from "#school/env";
import { findNpc } from "#school/npcs/registry";
import { Clock, Context, Effect, Layer, Schema } from "effect";

export class NpcNotFoundError extends Schema.TaggedError<NpcNotFoundError>()("NpcNotFoundError", { npcId: Schema.String }) {}

/** The NPC this process runs, picked by the supervisor through SCHOOL_NPC_ID */
export class CurrentNpc extends Context.Service<CurrentNpc, NpcDefinition>()("discord-agent/school/CurrentNpc") {
  public static readonly layer = Layer.effect(
    CurrentNpc,
    Effect.gen(function* () {
      const npcId = yield* npcEnv.SCHOOL_NPC_ID;
      const npc = findNpc(npcId);

      if (npc === undefined) return yield* new NpcNotFoundError({ npcId });

      return npc;
    })
  );
}

/** Recent human activity per channel of the AGENTS category, kept in memory (nothing is saved) */
export class ChannelActivity extends Context.Service<
  ChannelActivity,
  {
    /** A human wrote in an AGENTS channel */
    readonly note: (channelId: string) => Effect.Effect<void>;
    /** Channels with at least `minMessages` human messages in the last `windowMs` */
    readonly activeChannels: (minMessages: number, windowMs: number) => Effect.Effect<string[]>;
  }
>()("discord-agent/school/ChannelActivity") {
  public static readonly layer = Layer.sync(ChannelActivity, () => {
    const times = new Map<string, number[]>();
    return ChannelActivity.of({
      note: (channelId) =>
        Effect.map(Clock.currentTimeMillis, (now) => {
          const recent = (times.get(channelId) ?? []).filter((time) => now - time < 60 * 60 * 1000);
          recent.push(now);
          times.set(channelId, recent);
        }),
      activeChannels: (minMessages, windowMs) =>
        Effect.map(Clock.currentTimeMillis, (now) =>
          [...times.entries()].filter(([, list]) => list.filter((time) => now - time <= windowMs).length >= minMessages).map(([channelId]) => channelId)
        )
    });
  });
}

/** True outside the school hours of the time zone (the bots stay quiet at night) */
export const isQuietHour = (now: number, window: {
  startHour: number;
  endHour: number;
  timeZone: string;
}) => {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: window.timeZone,
      hourCycle: "h23",
      hour: "2-digit"
    }).format(new Date(now))
  );
  return hour < window.startHour || hour >= window.endHour;
};

/** Cut a text into messages of at most `limit` characters, at line breaks or spaces when possible */
export const splitMessage = (text: string, limit: number) => {
  const parts: string[] = [];
  let rest = text.trim();

  while (rest.length > limit) {
    const slice = rest.slice(0, limit);
    const cut = Math.max(slice.lastIndexOf("\n"), slice.lastIndexOf(" "));
    const end = cut > limit / 2 ? cut : limit;
    parts.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }

  if (rest !== "") parts.push(rest);
  return parts;
};

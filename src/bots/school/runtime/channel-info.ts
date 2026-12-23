import type { Channel } from "discord.js";
import { AGENTS_CATEGORY_ID, schoolEnv, splitList } from "#school/env";
import { Effect } from "effect";

/** Where a channel stands for the charter: its category (a thread uses its parent's) and its scope for the turn counter */
export const describeChannel = Effect.fn("describeChannel")(function* (channel: Channel) {
  const agentsCategoryId = AGENTS_CATEGORY_ID;
  const excluded = splitList(yield* schoolEnv.SCHOOL_EXCLUDED_CHANNEL_IDS);

  const categoryId = channel.isThread() ? (channel.parent?.parentId ?? null) : "parentId" in channel ? channel.parentId : null;
  const parentId = channel.isThread() ? channel.parentId : null;
  const scopeId = channel.isThread() ? `thread:${channel.id}` : channel.isVoiceBased() ? `voice:${channel.id}` : `channel:${channel.id}`;
  return {
    categoryId,
    scopeId,
    inAgentsCategory: categoryId === agentsCategoryId,
    excluded: excluded.includes(channel.id) || (parentId !== null && excluded.includes(parentId))
  };
});

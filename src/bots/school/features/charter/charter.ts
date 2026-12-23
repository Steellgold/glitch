import type { SchoolDbError } from "#school/integrations/database";
import { readConfig } from "#school/features/config/config";
import { SchoolDb } from "#school/integrations/database";
import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { Clock, Context, Effect, Layer, Schema } from "effect";

/** No agent exchange ever goes past this many consecutive agent turns without a human message */
export const HARD_TURN_LIMIT = 10;

/** Raised when the charter forbids speaking: the caller stays silent, nothing more */
export class CharterSilenceError extends Schema.TaggedError<CharterSilenceError>()("CharterSilenceError", { reason: Schema.String }) {}

/** Raised when an API write is not allowed by the charter */
export class CharterViolationError extends Schema.TaggedError<CharterViolationError>()("CharterViolationError", { reason: Schema.String }) {}

/** What the charter needs to know about a message sent by someone else */
export type MessageFacts = {
  readonly authorIsBot: boolean;
  readonly isWebhook: boolean;
  readonly isSystem: boolean;
  readonly inAgentsCategory: boolean;
  readonly mentionsBot: boolean;
  readonly repliesToBot: boolean;
};

/**
 * Decide how a bot may react to a message:
 * "ignore" for anything that is not a human message, "direct" when a human mentions the bot or replies to it,
 * "free" for any other human message inside the AGENTS category (the bot may chime in), "ignore" elsewhere
 */
export const decideReaction = (facts: MessageFacts): "direct" | "free" | "ignore" => {
  if (facts.authorIsBot || facts.isWebhook || facts.isSystem) return "ignore";
  if (facts.mentionsBot || facts.repliesToBot) return "direct";

  return facts.inAgentsCategory ? "free" : "ignore";
};

// Permissions needed to open a course thread and write in it:
const THREAD_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.CreatePublicThreads,
  PermissionFlagsBits.SendMessagesInThreads,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.ReadMessageHistory
];

/**
 * The only Discord write that runs without a per-action confirmation: opening a course thread
 * in the one configured text channel, which must belong to the AGENTS category, with every permission present.
 * Any other create, edit or delete action needs a separate flow with a permission check, a plan and an explicit confirmation.
 */
export const checkThreadCreation = (input: {
  readonly parentChannelId: string;
  readonly allowedParentChannelId: string;
  readonly parentCategoryId: string | null;
  readonly agentsCategoryId: string;
  readonly permissions: bigint;
  readonly parentAcceptsThreads: boolean;
}): CharterViolationError | null => {
  if (input.parentChannelId !== input.allowedParentChannelId) return new CharterViolationError({ reason: "Threads may only be created in the course channel" });
  if (input.parentCategoryId !== input.agentsCategoryId) return new CharterViolationError({ reason: "The course channel is not in the AGENTS category" });
  if (!input.parentAcceptsThreads) return new CharterViolationError({ reason: "The course channel does not accept threads" });

  const missing = new PermissionsBitField(input.permissions).missing(THREAD_PERMISSIONS);

  if (missing.length > 0) return new CharterViolationError({ reason: `Missing permissions: ${missing.join(", ")}` });

  return null;
};

/** Build the charter on top of the school database (the counters are shared by every school process) */
export const makeAgentCharter = (db: SchoolDb["Service"], configuredLimit: Effect.Effect<number, SchoolDbError>) => {
  // The limit is read at each use, so a change made with /config applies at once:
  const readLimit = configuredLimit.pipe(Effect.map((value) => Math.max(1, Math.min(value, HARD_TURN_LIMIT))));

  // Take one turn of the scope: false once the limit is reached (a single atomic statement, safe across processes):
  const reserveTurn = Effect.fn("AgentCharter.reserveTurn")(function* (scopeId: string) {
    const now = yield* Clock.currentTimeMillis;
    const limit = yield* readLimit;
    yield* db.run("INSERT OR IGNORE INTO agent_exchange_counters (scope_id, count, updated_at) VALUES (?, 0, ?)", scopeId, now);
    const { changes } = yield* db.run(
      "UPDATE agent_exchange_counters SET count = count + 1, updated_at = ? WHERE scope_id = ? AND count < ?",
      now,
      scopeId,
      limit
    );
    return changes === 1;
  });

  // A human wrote in the scope: the agents may talk again:
  const onHumanMessage = Effect.fn("AgentCharter.onHumanMessage")(function* (scopeId: string) {
    const now = yield* Clock.currentTimeMillis;
    yield* db.run(
      "INSERT INTO agent_exchange_counters (scope_id, count, updated_at) VALUES (?, 0, ?) ON CONFLICT (scope_id) DO UPDATE SET count = 0, updated_at = excluded.updated_at",
      scopeId,
      now
    );
  });

  const turnsSinceHuman = Effect.fn("AgentCharter.turnsSinceHuman")(function* (scopeId: string) {
    const row = yield* db.get<{
      count: number;
    }>("SELECT count FROM agent_exchange_counters WHERE scope_id = ?", scopeId);
    return row?.count ?? 0;
  });

  /** Run a send only when the charter allows it: right place, and a turn left in the scope */
  const guard = <A, E, R>(input: {
    scopeId: string;
    inAgentsCategory: boolean;
    directReply: boolean;
    send: Effect.Effect<A, E, R>;
  }): Effect.Effect<A, E | SchoolDbError | CharterSilenceError, R> =>
    Effect.gen(function* () {
      // Outside the AGENTS category, only a direct answer to a human who mentioned or replied to the bot is allowed:
      if (!input.inAgentsCategory && !input.directReply) return yield* new CharterSilenceError({ reason: "outside-agents-category" });
      if (!(yield* reserveTurn(input.scopeId))) return yield* new CharterSilenceError({ reason: "turn-limit-reached" });

      return yield* input.send;
    });

  // A direct message is only allowed to someone the bot already talked with:
  const recordContact = Effect.fn("AgentCharter.recordContact")(function* (userId: string, npcId: string) {
    const now = yield* Clock.currentTimeMillis;
    yield* db.run("INSERT OR IGNORE INTO dm_contacts (user_id, npc_id, first_seen_at) VALUES (?, ?, ?)", userId, npcId, now);
  });
  const canDm = Effect.fn("AgentCharter.canDm")(function* (userId: string, npcId: string) {
    return (yield* db.get("SELECT 1 AS found FROM dm_contacts WHERE user_id = ? AND npc_id = ?", userId, npcId)) !== undefined;
  });
  const forgetUser = Effect.fn("AgentCharter.forgetUser")(function* (userId: string) {
    yield* db.run("DELETE FROM dm_contacts WHERE user_id = ?", userId);
  });

  return AgentCharter.of({ readLimit, reserveTurn, onHumanMessage, turnsSinceHuman, guard, recordContact, canDm, forgetUser });
};

/** The deterministic guard every send of a school bot goes through */
export class AgentCharter extends Context.Service<
  AgentCharter,
  {
    /** The effective limit of consecutive agent turns (never above 10) */
    readonly readLimit: Effect.Effect<number, SchoolDbError>;
    readonly reserveTurn: (scopeId: string) => Effect.Effect<boolean, SchoolDbError>;
    readonly onHumanMessage: (scopeId: string) => Effect.Effect<void, SchoolDbError>;
    readonly turnsSinceHuman: (scopeId: string) => Effect.Effect<number, SchoolDbError>;
    readonly guard: <A, E, R>(input: {
      scopeId: string;
      inAgentsCategory: boolean;
      directReply: boolean;
      send: Effect.Effect<A, E, R>;
    }) => Effect.Effect<A, E | SchoolDbError | CharterSilenceError, R>;
    readonly recordContact: (userId: string, npcId: string) => Effect.Effect<void, SchoolDbError>;
    readonly canDm: (userId: string, npcId: string) => Effect.Effect<boolean, SchoolDbError>;
    readonly forgetUser: (userId: string) => Effect.Effect<void, SchoolDbError>;
  }
>()("discord-agent/school/AgentCharter") {
  public static readonly layer = Layer.effect(
    AgentCharter,
    Effect.gen(function* () {
      const db = yield* SchoolDb;
      return makeAgentCharter(
        db,
        readConfig().pipe(
          Effect.map((config) => config.agentTurnLimit),
          Effect.provideService(SchoolDb, db)
        )
      );
    })
  );
}

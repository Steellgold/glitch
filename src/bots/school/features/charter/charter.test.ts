import { assert, describe, it } from "@effect/vitest";
import { CharterSilenceError, checkThreadCreation, decideReaction, HARD_TURN_LIMIT, makeAgentCharter } from "#school/features/charter/charter";
import { makeSchoolDb } from "#school/integrations/database";
import { PermissionFlagsBits } from "discord.js";
import { Effect, Exit } from "effect";

const human = {
  authorIsBot: false,
  isWebhook: false,
  isSystem: false,
  inAgentsCategory: false,
  mentionsBot: false,
  repliesToBot: false
};
const allPermissions = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.CreatePublicThreads,
  PermissionFlagsBits.SendMessagesInThreads,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.ReadMessageHistory
].reduce((sum, flag) => sum | flag, 0n);
const threadInput = {
  parentChannelId: "course",
  allowedParentChannelId: "course",
  parentCategoryId: "agents",
  agentsCategoryId: "agents",
  permissions: allPermissions,
  parentAcceptsThreads: true
};

describe("decideReaction", () => {
  it("never reacts to a bot, a webhook or a system message, even when it mentions or replies to the bot", () => {
    assert.strictEqual(
      decideReaction({
        ...human,
        authorIsBot: true,
        mentionsBot: true,
        repliesToBot: true,
        inAgentsCategory: true
      }),
      "ignore"
    );
    assert.strictEqual(
      decideReaction({
        ...human,
        isWebhook: true,
        mentionsBot: true
      }),
      "ignore"
    );
    assert.strictEqual(
      decideReaction({
        ...human,
        isSystem: true,
        repliesToBot: true
      }),
      "ignore"
    );
  });

  it("answers a human mention or direct reply anywhere", () => {
    assert.strictEqual(
      decideReaction({
        ...human,
        mentionsBot: true
      }),
      "direct"
    );
    assert.strictEqual(
      decideReaction({
        ...human,
        repliesToBot: true
      }),
      "direct"
    );
  });

  it("lets the bots chime in only inside the AGENTS category, and ignores humans elsewhere", () => {
    assert.strictEqual(
      decideReaction({
        ...human,
        inAgentsCategory: true
      }),
      "free"
    );
    assert.strictEqual(decideReaction(human), "ignore");
  });
});

describe("AgentCharter", () => {
  it.effect("stops agents after the limit and starts again when a human writes", () =>
    Effect.gen(function* () {
      const charter = makeAgentCharter(yield* makeSchoolDb(":memory:"), Effect.succeed(8));

      for (let turn = 1; turn <= 8; turn += 1) assert.isTrue(yield* charter.reserveTurn("thread:1"));

      assert.isFalse(yield* charter.reserveTurn("thread:1"));
      assert.isTrue(yield* charter.reserveTurn("thread:2"));

      yield* charter.onHumanMessage("thread:1");
      assert.strictEqual(yield* charter.turnsSinceHuman("thread:1"), 0);
      assert.isTrue(yield* charter.reserveTurn("thread:1"));
    }).pipe(Effect.scoped)
  );

  it.effect("never allows more than ten consecutive agent turns, whatever the configuration", () =>
    Effect.gen(function* () {
      const charter = makeAgentCharter(yield* makeSchoolDb(":memory:"), Effect.succeed(99));
      assert.strictEqual(yield* charter.readLimit, HARD_TURN_LIMIT);

      for (let turn = 1; turn <= HARD_TURN_LIMIT; turn += 1) assert.isTrue(yield* charter.reserveTurn("voice:1"));

      assert.isFalse(yield* charter.reserveTurn("voice:1"));
    }).pipe(Effect.scoped)
  );

  it.effect("guards a send: silent outside AGENTS unless it answers a human, and silent past the limit", () =>
    Effect.gen(function* () {
      const charter = makeAgentCharter(yield* makeSchoolDb(":memory:"), Effect.succeed(2));
      let sent = 0;
      const send = Effect.sync(() => {
        sent += 1;
      });

      const outside = yield* Effect.exit(
        charter.guard({
          scopeId: "channel:1",
          inAgentsCategory: false,
          directReply: false,
          send
        })
      );
      assert.isTrue(Exit.isFailure(outside));
      assert.strictEqual(sent, 0);

      yield* charter.guard({
        scopeId: "channel:1",
        inAgentsCategory: false,
        directReply: true,
        send
      });
      yield* charter.guard({
        scopeId: "channel:1",
        inAgentsCategory: true,
        directReply: false,
        send
      });
      const tooMany = yield* Effect.flip(
        charter.guard({
          scopeId: "channel:1",
          inAgentsCategory: true,
          directReply: false,
          send
        })
      );
      assert.instanceOf(tooMany, CharterSilenceError);
      assert.strictEqual(sent, 2);
    }).pipe(Effect.scoped)
  );

  it.effect("allows a direct message only after a first interaction, and forgets contacts on request", () =>
    Effect.gen(function* () {
      const charter = makeAgentCharter(yield* makeSchoolDb(":memory:"), Effect.succeed(8));
      assert.isFalse(yield* charter.canDm("user", "leo"));
      yield* charter.recordContact("user", "leo");
      assert.isTrue(yield* charter.canDm("user", "leo"));
      assert.isFalse(yield* charter.canDm("user", "mia"));
      yield* charter.forgetUser("user");
      assert.isFalse(yield* charter.canDm("user", "leo"));
    }).pipe(Effect.scoped)
  );
});

describe("checkThreadCreation", () => {
  it("accepts the course channel of the AGENTS category with every permission", () => {
    assert.isNull(checkThreadCreation(threadInput));
  });

  it("refuses any other channel, a channel outside AGENTS, one without threads, and missing permissions", () => {
    assert.isNotNull(
      checkThreadCreation({
        ...threadInput,
        parentChannelId: "other"
      })
    );
    assert.isNotNull(
      checkThreadCreation({
        ...threadInput,
        parentCategoryId: "elsewhere"
      })
    );
    assert.isNotNull(
      checkThreadCreation({
        ...threadInput,
        parentAcceptsThreads: false
      })
    );
    assert.isNotNull(
      checkThreadCreation({
        ...threadInput,
        permissions: allPermissions & ~PermissionFlagsBits.CreatePublicThreads
      })
    );
  });
});

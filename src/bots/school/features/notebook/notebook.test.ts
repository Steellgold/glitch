import { assert, describe, it } from "@effect/vitest";
import { acceptProbability, averageScore, forgetUserData, liarsBoard, recordReputation, rememberBelief, saveEvaluation, scoreFor, trustFromCounts, trustOf, ungradedBeliefs } from "#school/features/notebook/notebook";
import { makeSchoolDb, SchoolDb } from "#school/integrations/database";
import { Effect } from "effect";

describe("credulity", () => {
  it("makes a credulous student believe more than a skeptical one, and more from a trusted human", () => {
    assert.isAbove(acceptProbability(0.9, 0.5), acceptProbability(0.05, 0.5));
    assert.isAbove(acceptProbability(0.5, 1), acceptProbability(0.5, 0));
    assert.strictEqual(acceptProbability(0, 1), 0);
    assert.isAtMost(acceptProbability(1, 1), 1);
  });

  it("starts at 0.5 trust and moves with true and false answers", () => {
    assert.strictEqual(trustFromCounts(0, 0), 0.5);
    assert.isAbove(trustFromCounts(5, 0), 0.5);
    assert.isBelow(trustFromCounts(0, 5), 0.5);
  });
});

describe("grades", () => {
  it("scores verdicts and averages them", () => {
    assert.deepStrictEqual(
      [
        scoreFor("correct"),
        scoreFor("partiel"),
        scoreFor("faux")
      ],
      [20, 10, 0]
    );
    assert.strictEqual(averageScore([20, 10, 0]), 10);
    assert.isNull(averageScore([]));
  });
});

describe("notebook", () => {
  it.effect("lowers the trust in a human who lied and ranks the liars", () =>
    Effect.gen(function* () {
      const db = yield* makeSchoolDb(":memory:");
      yield* Effect.gen(function* () {
        for (let lie = 0; lie < 3; lie += 1) {
          yield* rememberBelief({
            npcId: "max",
            subject: "histoire",
            lessonSessionId: null,
            question: "q",
            belief: "faux",
            referenceAnswer: "vrai",
            confidence: 0.9,
            sourceUserId: "liar"
          });
        }

        for (const belief of yield* ungradedBeliefs("max")) yield* saveEvaluation(belief, "faux", "non");

        assert.isBelow(yield* trustOf("max", "liar", "histoire"), 0.5);
        assert.deepStrictEqual(
          (yield* liarsBoard(5)).map((row) => [row.user_id, row.lies]),
          [["liar", 3]]
        );
        assert.lengthOf(yield* ungradedBeliefs("max"), 0);
      }).pipe(Effect.provideService(SchoolDb, db));
    }).pipe(Effect.scoped)
  );

  it.effect("forgets a human completely on request", () =>
    Effect.gen(function* () {
      const db = yield* makeSchoolDb(":memory:");
      yield* Effect.gen(function* () {
        yield* recordReputation("leo", "someone", "maths", false);
        yield* rememberBelief({
          npcId: "leo",
          subject: "maths",
          lessonSessionId: null,
          question: "q",
          belief: "b",
          referenceAnswer: "r",
          confidence: 0.5,
          sourceUserId: "someone"
        });
        yield* forgetUserData("someone");
        assert.strictEqual(yield* trustOf("leo", "someone", "maths"), 0.5);
        const row = yield* db.get<{
          source_user_id: string | null;
        }>("SELECT source_user_id FROM knowledge LIMIT 1");
        assert.isNull(row?.source_user_id);
      }).pipe(Effect.provideService(SchoolDb, db));
    }).pipe(Effect.scoped)
  );
});

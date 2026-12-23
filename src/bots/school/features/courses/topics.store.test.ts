import { assert, describe, it } from "@effect/vitest";
import { TOPICS } from "#school/features/courses/topics";
import { claimTopic, markTopicUsed, releaseTopic, seedTopics } from "#school/features/courses/topics.store";
import { makeSchoolDb, SchoolDb } from "#school/integrations/database";
import { Effect } from "effect";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("topics catalogue", () => {
  it("holds at least eighty unique topics", () => {
    assert.isAtLeast(TOPICS.length, 80);
    assert.strictEqual(new Set(TOPICS.map((topic) => topic.slug)).size, TOPICS.length);
  });
});

describe("topics", () => {
  it.effect("never gives the same topic twice, even after the database is reopened", () =>
    Effect.gen(function* () {
      const path = join(mkdtempSync(join(tmpdir(), "school-")), "school.sqlite");
      const used: string[] = [];

      // Use two topics, then reopen the database file:
      yield* Effect.gen(function* () {
        const db = yield* makeSchoolDb(path);
        yield* Effect.gen(function* () {
          yield* seedTopics();

          for (let session = 1; session <= 2; session += 1) {
            const topic = yield* claimTopic();
            assert.isDefined(topic);
            used.push(topic.slug);
            yield* markTopicUsed(topic.slug, session, "[]");
          }
        }).pipe(Effect.provideService(SchoolDb, db));
      }).pipe(Effect.scoped);

      yield* Effect.gen(function* () {
        const db = yield* makeSchoolDb(path);
        yield* Effect.gen(function* () {
          yield* seedTopics();
          const rows = yield* db.all<{
            status: string;
          }>("SELECT status FROM topics WHERE status = 'utilisé'");
          assert.lengthOf(rows, 2);

          for (let draw = 0; draw < TOPICS.length - 2; draw += 1) {
            const topic = yield* claimTopic();
            assert.isDefined(topic);
            assert.isFalse(used.includes(topic.slug));
            used.push(topic.slug);
          }

          assert.isUndefined(yield* claimTopic());
        }).pipe(Effect.provideService(SchoolDb, db));
      }).pipe(Effect.scoped);

      assert.strictEqual(new Set(used).size, TOPICS.length);
    })
  );

  it.effect("puts a reserved topic back when the course does not start", () =>
    Effect.gen(function* () {
      const db = yield* makeSchoolDb(":memory:");
      yield* Effect.gen(function* () {
        yield* seedTopics();
        const topic = yield* claimTopic();
        assert.isDefined(topic);
        yield* releaseTopic(topic.slug);
        const row = yield* db.get<{
          status: string;
        }>("SELECT status FROM topics WHERE slug = ?", topic.slug);
        assert.strictEqual(row?.status, "disponible");
      }).pipe(Effect.provideService(SchoolDb, db));
    }).pipe(Effect.scoped)
  );
});

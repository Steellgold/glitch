import { assert, describe, it } from "@effect/vitest";
import { makeSchoolDb } from "#school/integrations/database";
import { Effect } from "effect";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("school database", () => {
  it.effect("migrates persisted French NPC ids to their English names", () => {
    const folder = mkdtempSync(join(tmpdir(), "school-db-"));
    const path = join(folder, "school.sqlite");

    return Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const db = yield* makeSchoolDb(path);
        yield* db.run(
          "INSERT INTO knowledge (npc_id, subject, question, belief, reference_answer, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
          "professeur",
          "histoire",
          "Question ?",
          "Réponse.",
          "Réponse de référence.",
          0.9,
          1
        );
        yield* db.run(
          "INSERT INTO human_reputation (npc_id, user_id, subject, truths, lies, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
          "concierge",
          "42",
          "tri",
          2,
          1,
          1
        );
      }).pipe(Effect.scoped);

      yield* Effect.gen(function* () {
        const db = yield* makeSchoolDb(path);
        const knowledge = yield* db.get<{
          npc_id: string;
        }>("SELECT npc_id FROM knowledge LIMIT 1");
        const reputation = yield* db.get<{
          npc_id: string;
        }>("SELECT npc_id FROM human_reputation LIMIT 1");
        assert.strictEqual(knowledge?.npc_id, "teacher");
        assert.strictEqual(reputation?.npc_id, "caretaker");
      }).pipe(Effect.scoped);
    }).pipe(
      Effect.ensuring(
        Effect.sync(() =>
          rmSync(folder, {
            recursive: true,
            force: true
          })
        )
      )
    );
  });
});

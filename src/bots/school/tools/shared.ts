import { recentBeliefs } from "#school/features/notebook/notebook";
import { SchoolDb } from "#school/integrations/database";
import { defineTool } from "#school/npcs/definition";
import { Effect, Random, Schema } from "effect";

/** Pick one element of a non-empty list at random */
export const pickRandom = Effect.fn("pickRandom")(function* <A>(items: readonly [A, ...A[]]) {
  const index = yield* Random.nextIntBetween(0, items.length, { halfOpen: true });
  return items[index] ?? items[0];
});

/** A student rereads its notebook */
export const recallNotebook = defineTool({
  name: "recallNotebook",
  description: "Read the latest things you wrote in your notebook, with your confidence in each of them.",
  parameters: Schema.Struct({}),
  execute: (_input, { npcId }) =>
    recentBeliefs(npcId, 5).pipe(
      Effect.map((rows) =>
        rows.length === 0
          ? "Your notebook is empty."
          : rows.map((row) => `- ${row.subject}: ${row.belief} (confidence ${row.confidence.toFixed(1)})`).join("\n")
      )
    )
});

/** The teacher rereads the topics already taught */
export const recentLessons = defineTool({
  name: "recentLessons",
  description: "List the latest courses already given (a topic is never taught twice).",
  parameters: Schema.Struct({}),
  execute: () =>
    Effect.gen(function* () {
      const db = yield* SchoolDb;
      const rows = yield* db.all<{
        label: string;
        category: string;
      }>("SELECT label, category FROM topics WHERE status = 'utilisé' ORDER BY used_at DESC LIMIT 8");
      return rows.length === 0 ? "No course has been given yet." : rows.map((row) => `- ${row.label} (${row.category})`).join("\n");
    })
});

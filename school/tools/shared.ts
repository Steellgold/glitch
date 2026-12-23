import { recentBeliefs } from "#school/integrations/notebook.helper";
import { SchoolDb } from "#school/integrations/school-db.client";
import { defineTool } from "#school/sdk/npc";
import { Effect, Random, Schema } from "effect";

/** Pick one element of a non-empty list at random */
export const pickRandom = Effect.fn("pickRandom")(function* <A>(items: readonly [A, ...A[]]) {
  const index = yield* Random.nextIntBetween(0, items.length, { halfOpen: true });
  return items[index] ?? items[0];
});

/** A student rereads its notebook */
export const recallNotebook = defineTool({
  name: "recallNotebook",
  description: "Relis les dernières choses que tu as notées dans ton cahier, avec ta confiance dans chacune.",
  parameters: Schema.Struct({}),
  execute: (_input, { npcId }) => recentBeliefs(npcId, 5).pipe(Effect.map((rows) => rows.length === 0 ? "Ton cahier est vide." : rows.map((row) => `- ${row.subject} : ${row.belief} (confiance ${row.confidence.toFixed(1)})`).join("\n"))),
});

/** The teacher rereads the topics already taught */
export const recentLessons = defineTool({
  name: "recentLessons",
  description: "Liste les derniers cours déjà donnés (un sujet n'est jamais enseigné deux fois).",
  parameters: Schema.Struct({}),
  execute: () => Effect.gen(function* () {
    const db = yield* SchoolDb;
    const rows = yield* db.all<{ label: string; category: string }>("SELECT label, category FROM topics WHERE status = 'utilisé' ORDER BY used_at DESC LIMIT 8");
    return rows.length === 0 ? "Aucun cours donné pour l'instant." : rows.map((row) => `- ${row.label} (${row.category})`).join("\n");
  }),
});

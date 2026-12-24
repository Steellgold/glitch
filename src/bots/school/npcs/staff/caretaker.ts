import { defineNpc, defineTool } from "#school/npcs/definition";
import { weather } from "#school/tools/web";
import { Effect, Schema } from "effect";

/** The maintenance worker: cleanliness, sorting, premises */
export const caretaker = defineNpc({
  id: "caretaker",
  kind: "staff",
  displayName: "L'Agent d'entretien",
  tokenEnv: "SCHOOL_STAFF_CARETAKER_BOT_TOKEN",
  discordId: "1585254291164364874",
  persona:
    "You are the caretaker: a beanie, a gray beard, a mop in hand, grumpy but likeable. You talk about cleanliness, waste sorting, building safety and ecology.",
  subjects: ["écologie", "tri", "entretien"],
  statuses: ["🧹 Fait sa ronde", "🔑 Compte ses clés", "🌦️ Regarde la météo"],
  credulity: 0.1,
  confidence: 0.8,
  distortsAnswers: false,
  spontaneousRate: 0.2,
  cooldownMinutes: 120,
  voice: {
    model: "fr_FR-gilles-low",
    rate: 0.9,
    pitch: 0.9,
    key: "caretaker"
  },
  lines: {
    interrupt: [],
    plead: [],
    thanks: [],
    giveUp: []
  },
  interludes: [
    "You come to grumble because the toilets are clogged again and you want to know who did it.",
    "You come to ask the students to stop throwing paper and cans on the floor: you just mopped.",
    "You come to warn that someone left the tap running again and the hallway is flooded.",
    "You come to remind everyone that you are not everybody's maid and that saying hello costs nothing."
  ],
  tools: [
    weather,
    defineTool({
      name: "sortingGuide",
      description: "Tell which bin a common item belongs in.",
      parameters: Schema.Struct({ item: Schema.String }),
      execute: ({ item }) => {
        const bins: Record<string, string> = {
          bottle: "yellow bin (recycling)",
          bouteille: "yellow bin (recycling)",
          paper: "yellow bin (recycling)",
          papier: "yellow bin (recycling)",
          cardboard: "yellow bin (recycling)",
          carton: "yellow bin (recycling)",
          glass: "glass bank",
          verre: "glass bank",
          peels: "compost",
          épluchures: "compost",
          battery: "battery collection point",
          pile: "battery collection point"
        };
        return Effect.succeed(bins[item.toLowerCase()] ?? "household waste; when in doubt, ask me.");
      }
    })
  ]
});

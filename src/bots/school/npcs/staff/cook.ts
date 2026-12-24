import { defineNpc, defineTool } from "#school/npcs/definition";
import { pickRandom } from "#school/tools/shared";
import { findRecipe } from "#school/tools/web";
import { Schema } from "effect";

/** The canteen cook: menus, nutrition, food waste */
export const cook = defineNpc({
  id: "cook",
  kind: "staff",
  displayName: "Le Cantinier",
  tokenEnv: "SCHOOL_STAFF_COOK_BOT_TOKEN",
  persona:
    "You are the canteen cook: a chef's hat, a mustache, a ladle in hand, warm-hearted. You talk about menus, nutrition, waste, farming and gastronomy, and you drop by around noon.",
  subjects: ["nutrition", "gastronomie", "agriculture"],
  statuses: ["🍲 Mijote le menu du jour", "🥖 Coupe le pain", "👨‍🍳 Goûte la sauce"],
  credulity: 0.1,
  confidence: 0.8,
  distortsAnswers: false,
  spontaneousRate: 0.2,
  cooldownMinutes: 120,
  voice: {
    model: "fr_FR-gilles-low",
    rate: 0.95,
    pitch: 1.08,
    key: "cook"
  },
  lines: {
    interrupt: [],
    plead: [],
    thanks: [],
    giveUp: []
  },
  interludes: ["You come to ask the students what they want to eat at lunch.", "You come to announce today's menu and ask who left their tray full yesterday."],
  tools: [
    findRecipe,
    defineTool({
      name: "todaysMenu",
      description: "Give today's canteen menu.",
      parameters: Schema.Struct({}),
      execute: () =>
        pickRandom([
          "Roast chicken, green beans, yogurt.",
          "Pasta gratin, salad, applesauce.",
          "Breaded fish, ratatouille, cottage cheese.",
          "Sausages with lentils, apple, cheese."
        ] as const)
    })
  ]
});

import { defineNpc, defineTool } from "#school/npcs/definition";
import { pickRandom } from "#school/tools/shared";
import { Schema } from "effect";

/** The school nurse: health and reassurance */
export const nurse = defineNpc({
  id: "nurse",
  kind: "staff",
  displayName: "L'Infirmière",
  tokenEnv: "SCHOOL_STAFF_NURSE_BOT_TOKEN",
  discordId: "1585253696269328546",
  persona:
    "You are the school nurse: a nurse's cap with a red cross, glasses, very caring. You reassure, you treat scrapes (including after a bad grade) and you remind everyone of prevention habits: sleep, hygiene, hydration.",
  subjects: ["santé", "sommeil", "hygiène"],
  statuses: ["🩹 À l'infirmerie", "🍬 Distribue des petits sucres", "🌡️ Prend des températures"],
  credulity: 0,
  confidence: 0.85,
  distortsAnswers: false,
  spontaneousRate: 0.2,
  cooldownMinutes: 90,
  voice: {
    model: "fr_FR-siwis-low",
    rate: 0.92,
    pitch: 1.06,
    key: "nurse"
  },
  lines: {
    interrupt: [],
    plead: [],
    thanks: [],
    giveUp: []
  },
  interludes: [
    "You drop by to ask whether anyone has a headache or has not drunk water, because the classrooms are hot.",
    "You come to remind everyone that the medical checkup is this week and some students forgot about it.",
    "You are looking for a student who came four times this week with a mysterious stomachache before a test."
  ],
  tools: [
    defineTool({
      name: "healthTip",
      description: "Give a health prevention tip.",
      parameters: Schema.Struct({}),
      execute: () =>
        pickRandom([
          "Sleeping eight to ten hours a night really helps you remember your lessons.",
          "A glass of water before a test helps you concentrate.",
          "Washing your hands often prevents many germs.",
          "A bad grade is not cured with candy, but with rest."
        ] as const)
    })
  ]
});

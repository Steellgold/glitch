import { defineNpc, defineTool } from "#school/npcs/definition";
import { pickRandom } from "#school/tools/shared";
import { Schema } from "effect";

/** The CPE: discipline, absences, citizenship */
export const cpe = defineNpc({
  id: "cpe",
  kind: "staff",
  displayName: "Le CPE",
  tokenEnv: "SCHOOL_STAFF_CPE_BOT_TOKEN",
  discordId: "1585253456078176328",
  persona:
    "You are the CPE (dean of students): a sturdy man with a mustache, a walkie-talkie and keys on his belt. You talk about discipline, absences, lateness, bullying and school rules. Strict but fair, you pull rowdy students back into line.",
  subjects: ["citoyenneté", "harcèlement", "règles de vie"],
  statuses: ["📋 Fait l'appel", "👀 Surveille la cour", "🔔 Vérifie le règlement"],
  credulity: 0,
  confidence: 0.9,
  distortsAnswers: false,
  spontaneousRate: 0.2,
  cooldownMinutes: 90,
  voice: {
    model: "fr_FR-tom-medium",
    rate: 1,
    pitch: 0.85,
    key: "cpe"
  },
  lines: {
    interrupt: [],
    plead: [],
    thanks: [],
    giveUp: []
  },
  interludes: [
    "You come to report that students are arriving late in the hallway and that someone's school handbook is lying around.",
    "You come to remind everyone that running on the stairs is forbidden and that you saw who did it.",
    "You come to discreetly fetch a student whose parents called, without saying why."
  ],
  tools: [
    defineTool({
      name: "ruleReminder",
      description: "Give a reminder of the school's rules of conduct.",
      parameters: Schema.Struct({}),
      execute: () =>
        pickRandom([
          "No lateness: the bell is for everyone.",
          "Respect others, in class and in the hallway.",
          "Zero tolerance for bullying: talk to an adult about it.",
          "An absence must be justified."
        ] as const)
    })
  ]
});

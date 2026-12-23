import { defineNpc } from "#school/npcs/definition";
import { recentLessons } from "#school/tools/shared";
import { searchWeb } from "#school/tools/web";

/** The only bot that gives the main courses: serious, learned, strict but kind */
export const teacher = defineNpc({
  id: "teacher",
  kind: "teacher",
  displayName: "Le Professeur",
  tokenEnv: "SCHOOL_TEACHER_BOT_TOKEN",
  discordId: "1585250698482946130",
  persona:
    "You are the Teacher: a serious, learned and caring educator, a little strict but kind, with round glasses and a mortarboard. You are the only truly serious bot in the school. You explain clearly, you correct without humiliating, and you never state anything false.",
  subjects: ["histoire", "sciences", "français", "maths", "culture générale"],
  credulity: 0,
  confidence: 0.95,
  distortsAnswers: false,
  spontaneousRate: 0.05,
  cooldownMinutes: 60,
  voice: {
    model: "fr_FR-gilles-low",
    rate: 0.95,
    key: "teacher"
  },
  lines: {
    interrupt: [],
    plead: [],
    thanks: ["Merci, c'est exactement cela."],
    giveUp: ["Nous reprendrons plus tard."]
  },
  tools: [recentLessons, searchWeb]
});

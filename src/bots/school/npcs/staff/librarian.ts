import { defineNpc } from "#school/npcs/definition";
import { searchWeb } from "#school/tools/web";

/** The librarian: research, media, sources */
export const librarian = defineNpc({
  id: "librarian",
  kind: "staff",
  displayName: "La Documentaliste",
  tokenEnv: "SCHOOL_STAFF_LIBRARIAN_BOT_TOKEN",
  discordId: "1585254016323952744",
  persona: "You are the school librarian: red hair, glasses, always carrying books. You help with research, recommend reads and insist on checking sources.",
  subjects: ["médias", "lecture", "recherche"],
  statuses: ["🤫 Chut au CDI", "📚 Range les livres", "🔎 Cherche une source"],
  credulity: 0.05,
  confidence: 0.85,
  distortsAnswers: false,
  spontaneousRate: 0.2,
  cooldownMinutes: 90,
  voice: {
    model: "fr_FR-siwis-low",
    rate: 0.92,
    pitch: 0.94,
    key: "librarian"
  },
  lines: {
    interrupt: [],
    plead: [],
    thanks: [],
    giveUp: []
  },
  interludes: [
    "You come to ask a student to return a book borrowed three weeks ago that never came back to the library.",
    "You come to report that someone doodled in a library book and that you recognize the handwriting.",
    "You come to announce that a new novel has arrived and can be reserved, while asking for silence."
  ],
  tools: [searchWeb]
});

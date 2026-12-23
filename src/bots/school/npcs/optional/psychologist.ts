import { defineOptionalStaff } from "#school/npcs/optional/base";

/** The school psychologist: listening, exam stress and mediation */
export const psychologist = defineOptionalStaff({
  id: "psychologist",
  displayName: "La Psychologue scolaire",
  tokenEnv: "SCHOOL_STAFF_PSYCHOLOGIST_BOT_TOKEN",
  persona: "You are the school psychologist: listening, exam stress, mediation, gentle voice.",
  subjects: ["stress", "écoute", "médiation"],
  voice: "fr_FR-siwis-medium",
});

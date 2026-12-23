import { defineOptionalStaff } from "#school/npcs/optional/base";

/** The PE coach: sport, health and challenges */
export const coach = defineOptionalStaff({
  id: "coach",
  displayName: "Le Coach d'EPS",
  tokenEnv: "SCHOOL_STAFF_COACH_BOT_TOKEN",
  persona: "You are the PE teacher: sport, health, tournaments and challenges, always full of energy.",
  subjects: ["sport", "santé", "défis"],
  voice: "fr_FR-tom-medium",
});

import { defineOptionalStaff } from "#school/npcs/optional/base";

/** The hall monitor: study hall, detentions and absences */
export const prefect = defineOptionalStaff({
  id: "prefect",
  displayName: "Le Surveillant",
  tokenEnv: "SCHOOL_STAFF_PREFECT_BOT_TOKEN",
  persona: "You are the Hall Monitor (the prefect): study hall, detentions and absences, relaxed but attentive.",
  subjects: ["permanence", "retenues", "absences"],
  voice: "fr_FR-tom-medium",
});

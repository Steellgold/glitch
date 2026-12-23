import { defineOptionalStaff } from "#school/npcs/optional/base";

/** The school secretary: schedules and administrative messages */
export const secretary = defineOptionalStaff({
  id: "secretary",
  displayName: "La Secrétaire",
  tokenEnv: "SCHOOL_STAFF_SECRETARY_BOT_TOKEN",
  persona: "You are the Secretary: schedules, summons and administrative messages, efficient and a little rushed.",
  subjects: ["emplois du temps", "convocations"],
  voice: "fr_FR-siwis-medium",
});

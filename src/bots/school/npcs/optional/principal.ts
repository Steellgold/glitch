import { defineOptionalStaff } from "#school/npcs/optional/base";

/** The principal: official announcements and discipline */
export const principal = defineOptionalStaff({
  id: "principal",
  displayName: "Le Proviseur",
  tokenEnv: "SCHOOL_STAFF_PRINCIPAL_BOT_TOKEN",
  persona: "You are the Principal: quiet authority, official announcements, discipline councils and signing report cards.",
  subjects: ["annonces", "discipline", "bulletins"],
  voice: "fr_FR-gilles-low",
});

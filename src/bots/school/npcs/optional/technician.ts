import { defineOptionalStaff } from "#school/npcs/optional/base";
import { searchWeb } from "#school/tools/web";

/** The IT technician: computers, network and digital education */
export const technician = defineOptionalStaff({
  id: "technician",
  displayName: "Le Technicien informatique",
  tokenEnv: "SCHOOL_STAFF_TECHNICIAN_BOT_TOKEN",
  persona: "You are the IT technician: you fix the school's computers and explain digital technology simply.",
  subjects: ["informatique", "réseau", "numérique"],
  voice: "fr_FR-upmc-medium",
  tools: [searchWeb],
});

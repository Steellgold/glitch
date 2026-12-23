import type { NpcDefinition } from "#school/npcs/definition";
import { optionalStaff } from "#school/npcs/optional";
import { staff } from "#school/npcs/staff";
import { students } from "#school/npcs/students";
import { teacher } from "#school/npcs/teacher";

/** The teacher is the main bot of the school */
export const schoolTeacher = teacher;

/** Every NPC of the school: a bot is only started when its token is set */
export const ALL_NPCS: readonly NpcDefinition[] = [teacher, ...students, ...staff, ...optionalStaff];

export const findNpc = (id: string) => ALL_NPCS.find((npc) => npc.id === id);

/** NPCs whose Discord token is present in the given environment */
export const enabledNpcs = (environment: Readonly<Record<string, string | undefined>>) => ALL_NPCS.filter((npc) => (environment[npc.tokenEnv] ?? "") !== "");

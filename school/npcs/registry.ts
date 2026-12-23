import type { NpcDefinition } from "#school/sdk/npc";
import { optionalStaff } from "#school/npcs/optional";
import { withPersonality } from "#school/npcs/personalities";
import { staff } from "#school/npcs/staff";
import { students } from "#school/npcs/students";
import { teacher } from "#school/npcs/teacher";

/** The teacher with its personality */
export const schoolTeacher = withPersonality(teacher);

/** Every NPC of the school: a bot is only started when its token is set */
export const ALL_NPCS: readonly NpcDefinition[] = [schoolTeacher, ...[...students, ...staff, ...optionalStaff].map(withPersonality)];

export const findNpc = (id: string) => ALL_NPCS.find((npc) => npc.id === id);

/** NPCs whose Discord token is present in the given environment */
export const enabledNpcs = (environment: Readonly<Record<string, string | undefined>>) => ALL_NPCS.filter((npc) => (environment[npc.tokenEnv] ?? "") !== "");

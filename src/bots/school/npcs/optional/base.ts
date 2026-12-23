import type { NpcTool } from "#school/npcs/definition";
import { defineNpc } from "#school/npcs/definition";

/** Optional staff: disabled until their token is set in the environment */
export const defineOptionalStaff = (input: {
  id: string;
  displayName: string;
  tokenEnv: string;
  persona: string;
  subjects: readonly string[];
  voice: string;
  tools?: readonly NpcTool[];
}) =>
  defineNpc({
    id: input.id,
    kind: "staff",
    displayName: input.displayName,
    tokenEnv: input.tokenEnv,
    persona: input.persona,
    subjects: input.subjects,
    credulity: 0.05,
    confidence: 0.85,
    distortsAnswers: false,
    spontaneousRate: 0.1,
    cooldownMinutes: 180,
    voice: {
      model: input.voice,
      rate: 1,
      key: input.id
    },
    lines: {
      interrupt: [],
      plead: [],
      thanks: [],
      giveUp: []
    },
    tools: input.tools ?? []
  });

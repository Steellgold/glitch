import type { AgentCharter } from "#school/features/charter/charter";
import type { SchoolAi } from "#school/integrations/ai";
import type { SchoolDb } from "#school/integrations/database";
import type { Effect, Schema } from "effect";

/** Services a tool may use while it runs */
export type ToolServices = SchoolDb | AgentCharter | SchoolAi;

/** What a tool knows about the NPC that calls it */
export type ToolContext = {
  readonly npcId: string;
};

/** A capability the model can call: validated input, a text result handed back to the model */
export type NpcTool = {
  readonly name: string;
  readonly description: string;
  readonly parameters: Schema.Constraint;
  readonly execute: (input: unknown, context: ToolContext) => Effect.Effect<string, unknown, ToolServices>;
};

/** Define a tool with the schema of its input (the type of `execute` follows the schema) */
export const defineTool = <S extends Schema.Constraint>(tool: {
  readonly name: string;
  readonly description: string;
  readonly parameters: S;
  readonly execute: (input: S["Type"], context: ToolContext) => Effect.Effect<string, unknown, ToolServices>;
}): NpcTool => tool;

export type NpcKind = "teacher" | "student" | "staff";

/** How the NPC sounds in a voice channel */
export type VoiceProfile = {
  /** Piper model file name inside SCHOOL_VOICES_DIR (without extension) */
  readonly model: string;
  /** Speech rate multiplier (1 is the model default) */
  readonly rate: number;
  /** Pitch multiplier (1 is the model default): above 1 is higher, below 1 is deeper, at the same speed; lets one model serve several characters */
  readonly pitch?: number;
  /** Numeric speaker id inside a multi-speaker model (the model's speaker_id_map); omitted for single-speaker models */
  readonly speaker?: number;
  /** Stable key that separates the audio cache of two voices */
  readonly key: string;
};

/** Pre-written spoken lines, picked at random and cached as audio */
export type NpcLines = {
  /** Said when the NPC interrupts the teacher */
  readonly interrupt: readonly string[];
  /** Said while a question stays unanswered, from a polite call to a loud one */
  readonly plead: readonly string[];
  readonly thanks: readonly string[];
  readonly giveUp: readonly string[];
};

/** The description of one bot: everything the shared runtime needs to make it live */
export type NpcDefinition = {
  readonly id: string;
  readonly kind: NpcKind;
  readonly displayName: string;
  /** Name of the environment variable that holds this bot's Discord token (the bot is disabled without it) */
  readonly tokenEnv: string;
  readonly persona: string;
  /** Subjects this NPC likes to talk about, used to match guests and spontaneous remarks */
  readonly subjects: readonly string[];
  /** 0 never believes anything, 1 believes everything (students) */
  readonly credulity: number;
  /** How sure the NPC sounds when it states something, from 0 to 1 */
  readonly confidence: number;
  /** The NPC twists what it learns into jokes */
  readonly distortsAnswers: boolean;
  /** Chance per quiet check that the NPC speaks without being asked, inside the AGENTS category */
  readonly spontaneousRate: number;
  /** Minimum minutes between two spontaneous remarks */
  readonly cooldownMinutes: number;
  readonly voice: VoiceProfile;
  readonly lines: NpcLines;
  readonly tools: readonly NpcTool[];
  /** How many previous messages of the channel the NPC remembers when it answers (a short memory for the dunces, a long one for the studious) */
  readonly memory?: number;
  /** Custom statuses shown in the member list, one picked at random every half hour */
  readonly statuses?: readonly string[];
  /** Discord id of the bot account, used to mention it */
  readonly discordId?: string;
  /** How a student reacts to others: "model" answers politely, "rowdy" jokes and talks back */
  readonly conduct?: "model" | "rowdy";
  /** Scenes a staff member plays when it walks into a class (a short situation each) */
  readonly interludes?: readonly string[];
};

/** Declare an NPC (a plain value: shared behaviour lives in the runtime, role behaviour in the tools and fields) */
export const defineNpc = (npc: NpcDefinition): NpcDefinition => npc;

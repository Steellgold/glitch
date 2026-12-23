import { coreEnv } from "#core/env";
import { Config } from "effect";

/** Set by the supervisor for each NPC process: which NPC this process runs and its own Discord token (never another one) */
export const npcEnv = {
  SCHOOL_NPC_ID: Config.String("SCHOOL_NPC_ID"),
  SCHOOL_NPC_TOKEN: Config.Redacted("SCHOOL_NPC_TOKEN"),
};

/** The Discord server of the school (the same as Glitch's), its AGENTS category and the one text channel where course threads are created */
export const GUILD_ID = "1095123126746099834";
export const AGENTS_CATEGORY_ID = "1574094410830844105";
export const COURSE_PARENT_CHANNEL_ID = "1571542249051783228";
/** Categories whose existing voice channels may be drawn for a course: the AGENTS category */
export const AUTHORIZED_VOICE_CATEGORIES: readonly string[] = [AGENTS_CATEGORY_ID];

/** Environment variables of the school, read where they are used and validated together at startup */
export const schoolEnv = {
  ...coreEnv,

  // SQLite file shared by every school process (mount a persistent volume on its folder):
  SCHOOL_DB_PATH: Config.String("SCHOOL_DB_PATH").pipe(Config.withDefault("data/school.sqlite")),

  // Channels where the school never speaks, comma separated:
  SCHOOL_EXCLUDED_CHANNEL_IDS: Config.String("SCHOOL_EXCLUDED_CHANNEL_IDS").pipe(Config.withDefault("")),

  // Folder of the alert sound files:
  SCHOOL_SOUNDS_DIR: Config.String("SCHOOL_SOUNDS_DIR").pipe(Config.withDefault("data/sounds")),

  // AI: the Vercel AI Gateway (the school has its own model and budget):
  AI_GATEWAY_API_KEY: Config.Redacted("AI_GATEWAY_API_KEY").pipe(Config.option),
  SCHOOL_AI_MODEL: Config.String("SCHOOL_AI_MODEL").pipe(Config.withDefault("deepseek/deepseek-v4-flash")),
  // Debug: answer with canned text and never call a model:
  SCHOOL_DISABLE_AI: Config.Boolean("SCHOOL_DISABLE_AI").pipe(Config.withDefault(false)),

  // Courses use voice (existing voice channel, audio clips) only when this is on and the voice library is installed:
  SCHOOL_VOICE_ENABLED: Config.Boolean("SCHOOL_VOICE_ENABLED").pipe(Config.withDefault(false)),
  // Voice: TTS engine ("none" or "piper"), folder of the voice models and folder of the audio cache:
  TTS_ENGINE: Config.String("TTS_ENGINE").pipe(Config.withDefault("none")),
  PIPER_BINARY: Config.String("PIPER_BINARY").pipe(Config.withDefault("piper")),
  FFMPEG_BINARY: Config.String("FFMPEG_BINARY").pipe(Config.withDefault("ffmpeg")),
  VOICES_DIR: Config.String("VOICES_DIR").pipe(Config.withDefault("assets/voices")),
  SCHOOL_AUDIO_DIR: Config.String("SCHOOL_AUDIO_DIR").pipe(Config.withDefault("data/audio")),

  // Optional: the Glitch bot ID, to recognise a lie that a human repeats from Glitch:
  GLITCH_BOT_ID: Config.String("GLITCH_BOT_ID").pipe(Config.option),
};

/** Split a comma separated variable into trimmed, non-empty values */
export const splitList = (value: string) => value.split(",").map((item) => item.trim()).filter((item) => item !== "");

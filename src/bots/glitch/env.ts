import { coreEnv } from "#shared/env";
import { Config } from "effect";

/** Environment variables of Glitch, read where they are used and validated together at startup */
export const env = {
  // Token used to authenticate the bot with Discord:
  GLITCH_BOT_TOKEN: Config.Redacted("GLITCH_BOT_TOKEN"),
  // Bot name used in the model instructions:
  GLITCH_BOT_NAME: Config.String("GLITCH_BOT_NAME"),

  // OpenRouter API key used for model requests and quota checks:
  GLITCH_OPENROUTER_API_KEY: Config.Redacted("GLITCH_OPENROUTER_API_KEY"),
  // OpenRouter model ID used for replies:
  GLITCH_OPENROUTER_MODEL: Config.String("GLITCH_OPENROUTER_MODEL").pipe(Config.withDefault("deepseek/deepseek-v4.1-flash-1017")),

  // Optional fallback providers, used in this order when OpenRouter is unavailable (a provider without its keys is skipped):
  GLITCH_BAZAARLINK_API_KEY: Config.Redacted("GLITCH_BAZAARLINK_API_KEY").pipe(Config.option),
  // Cloudflare account shared by every bot family:
  CLOUDFLARE_ACCOUNT_ID: Config.String("CLOUDFLARE_ACCOUNT_ID").pipe(Config.option),
  CLOUDFLARE_API_TOKEN: Config.Redacted("CLOUDFLARE_API_TOKEN").pipe(Config.option),
  // Neurons per UTC day Glitch may spend on Cloudflare Workers AI (the free allocation is 10 000 and may be shared with other uses):
  GLITCH_CLOUDFLARE_DAILY_NEURON_BUDGET: Config.Int("GLITCH_CLOUDFLARE_DAILY_NEURON_BUDGET").pipe(Config.withDefault(3000)),

  // SQLite file where every AI request is counted (mount a persistent volume on its folder to keep it across deployments):
  GLITCH_STATS_DB_PATH: Config.String("GLITCH_STATS_DB_PATH").pipe(Config.withDefault("data/stats.sqlite")),

  ...coreEnv,
};

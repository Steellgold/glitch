import { Config } from "effect";
import "dotenv/config";

/** Environment variables, read where they are used and validated together at startup */
export const env = {
  // Token used to authenticate the bot with Discord:
  DISCORD_BOT_TOKEN: Config.Redacted("DISCORD_BOT_TOKEN"),
  // Bot name used in the model instructions:
  DISCORD_BOT_NAME: Config.String("DISCORD_BOT_NAME"),

  // OpenRouter API key used for model requests and quota checks:
  OPENROUTER_API_KEY: Config.Redacted("OPENROUTER_API_KEY"),
  // OpenRouter model ID used for replies:
  OPENROUTER_MODEL: Config.String("OPENROUTER_MODEL").pipe(Config.withDefault("deepseek/deepseek-v4.1-flash-1017")),

  // Optional fallback providers, used in this order when OpenRouter is unavailable (a provider without its keys is skipped):
  BAZAARLINK_API_KEY: Config.Redacted("BAZAARLINK_API_KEY").pipe(Config.option),
  CLOUDFLARE_ACCOUNT_ID: Config.String("CLOUDFLARE_ACCOUNT_ID").pipe(Config.option),
  CLOUDFLARE_API_TOKEN: Config.Redacted("CLOUDFLARE_API_TOKEN").pipe(Config.option),
  // Neurons per UTC day the bot may spend on Cloudflare Workers AI (the free allocation is 10 000 and may be shared with other uses):
  CLOUDFLARE_DAILY_NEURON_BUDGET: Config.Int("CLOUDFLARE_DAILY_NEURON_BUDGET").pipe(Config.withDefault(3000)),

  // SQLite file where every AI request is counted (mount a persistent volume on its folder to keep it across deployments):
  STATS_DB_PATH: Config.String("STATS_DB_PATH").pipe(Config.withDefault("data/stats.sqlite")),

  // Set by Railway: delay between SIGTERM and SIGKILL, used to finish in-flight work before a deployment stops:
  RAILWAY_DEPLOYMENT_DRAINING_SECONDS: Config.Int("RAILWAY_DEPLOYMENT_DRAINING_SECONDS").pipe(Config.withDefault(0)),
};

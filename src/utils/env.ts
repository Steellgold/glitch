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

  // Set by Railway: delay between SIGTERM and SIGKILL, used to finish in-flight work before a deployment stops:
  RAILWAY_DEPLOYMENT_DRAINING_SECONDS: Config.Int("RAILWAY_DEPLOYMENT_DRAINING_SECONDS").pipe(Config.withDefault(0)),
};

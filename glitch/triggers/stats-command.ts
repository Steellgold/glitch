import { makeStatsCommand } from "#core/stats-command";

export const statsCommandTrigger = makeStatsCommand({ providers: ["openrouter", "bazaarlink", "cloudflare"], fileNamePrefix: "glitch" });

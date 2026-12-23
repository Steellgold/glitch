import { makeStatsCommand } from "#shared/stats/command";

export const statsCommandTrigger = makeStatsCommand({
  providers: ["openrouter", "bazaarlink", "cloudflare"],
  fileNamePrefix: "glitch"
});

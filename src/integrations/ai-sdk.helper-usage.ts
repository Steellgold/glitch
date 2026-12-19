import type { LanguageModelUsage } from "ai";

const formatTokenCount = (tokens: number | undefined, details: readonly string[]): string => {
  const tokenCount = tokens === undefined ? "n/a" : String(tokens);

  return `${tokenCount}${details.length > 0 ? ` (${details.join(", ")})` : ""}`;
};

export const aiUsage = {
  /** Format token usage: "15320 input tokens (11200 cached) | 245 output tokens (31 reasoning)" */
  formatTokens: (usage: LanguageModelUsage): string => {
    // Include cached input only when the provider reports a positive count:
    const inputDetails: string[] = [];

    const cacheReadTokens = usage.inputTokenDetails.cacheReadTokens;
    if (cacheReadTokens !== undefined && cacheReadTokens > 0) inputDetails.push(`${String(cacheReadTokens)} cached`);

    const cacheWriteTokens = usage.inputTokenDetails.cacheWriteTokens;
    if (cacheWriteTokens !== undefined && cacheWriteTokens > 0) inputDetails.push(`${String(cacheWriteTokens)} written`);

    // Include reported reasoning tokens in the output breakdown:
    const outputDetails: string[] = [];

    const reasoningTokens = usage.outputTokenDetails.reasoningTokens;
    if (reasoningTokens !== undefined && reasoningTokens > 0) outputDetails.push(`${String(reasoningTokens)} reasoning`);

    return `${formatTokenCount(usage.inputTokens, inputDetails)} input tokens | ${formatTokenCount(usage.outputTokens, outputDetails)} output tokens`;
  },
};

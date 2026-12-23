import type { NpcLines } from "#school/npcs/definition";

/** A student gives up on a question after this long */
export const QUESTION_TIMEOUT_MS = 15 * 60 * 1000;

/** First wait before the student starts calling for help: 30 to 45 seconds */
export const firstWaitMs = (random: number) => 30_000 + Math.floor(random * 15_000);

/** Wait between two calls: 45 to 90 seconds, a little shorter each time so the tone rises (never under 30 seconds) */
export const pleadDelayMs = (attempt: number, random: number) => Math.max(30_000, 45_000 + Math.floor(random * 45_000) - attempt * 5_000);

/** The line for the Nth call, from the polite one to the loudest (the last line repeats) */
export const pleadLine = (lines: NpcLines, attempt: number) => lines.plead[Math.min(attempt, lines.plead.length - 1)];

/**
 * A message stops the calls only when it is explicitly addressed to the student:
 * a reply to its question message, or a mention of the student while its question is open in that channel
 */
export const isExplicitAnswer = (message: { readonly repliesToQuestionMessage: boolean; readonly mentionsBot: boolean; readonly inQuestionChannel: boolean }) =>
  message.repliesToQuestionMessage || (message.mentionsBot && message.inQuestionChannel);

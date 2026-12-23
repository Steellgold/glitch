const BAR_SIZE = 10;

/** The cringe meter text shown for a score: the score itself (it can be faked, above 100 included) and a ten-block bar */
export const renderCringeMeter = (score: number): string => {
  const filled = Math.round((Math.min(100, score) / 100) * BAR_SIZE);
  return `Baromètre de gênance : **${String(score)}/100**\n${"▓".repeat(filled)}${"░".repeat(BAR_SIZE - filled)}`;
};

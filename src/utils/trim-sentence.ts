/** Cut a reply that was stopped by the token limit back to its last complete sentence (unchanged when it has none) */
export const trimToLastSentence = (text: string): string => {
  const lastEnd = Math.max(text.lastIndexOf("."), text.lastIndexOf("!"), text.lastIndexOf("?"), text.lastIndexOf("…"));
  return lastEnd > 0 ? text.slice(0, lastEnd + 1) : text;
};

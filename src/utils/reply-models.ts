// Model behind each recent reply, kept in memory only (nothing is saved to disk) and lost on restart:
const MAX_REMEMBERED_REPLIES = 500;
export const replyModels = new Map<string, string>();

/** Remember which provider and model wrote a reply, forgetting the oldest replies past the limit */
export const rememberReplyModel = (replyId: string, description: string) => {
  replyModels.set(replyId, description);
  if (replyModels.size > MAX_REMEMBERED_REPLIES) replyModels.delete(replyModels.keys().next().value ?? "");
};

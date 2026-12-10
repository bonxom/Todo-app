export const isSuggestedRepliesEnabled = (): boolean =>
  (process.env.CHAT_SUGGESTED_REPLIES_ENABLED ?? "true") === "true";

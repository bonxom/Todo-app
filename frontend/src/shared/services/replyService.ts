import { useAuthStore } from "@/stores/useAuthStore";
import type { SuggestedReplies } from "@/shared/types/domain";
import type { PublicReply } from "@/shared/types/replyBlocks";
import { chatStreamService } from "./chatStreamService";
import { parsePublicReply } from "./replyValidation";
import { parseSuggestedReplies } from "./suggestedReplyValidation";

export type HydratedReply = {
  skillDraftRef?: import("./agentDraftService").DraftRef;
  skillDraft?: import("@/shared/types/domain").SkillDraft;
  reply?: PublicReply;
  suggestedReplies?: SuggestedReplies;
};

const inflightHydrations = new Map<string, Promise<HydratedReply>>();
const completedHydrations = new Map<string, HydratedReply>();
const MAX_HYDRATION_CACHE_ENTRIES = 200;

function cacheKey(
  sessionRevision: number,
  conversationId: string,
  turnId: string,
): string {
  return `${sessionRevision}:${conversationId}:${turnId}`;
}

export function resetReplyHydrationCache(): void {
  inflightHydrations.clear();
  completedHydrations.clear();
}

export async function hydrateReply(
  turnId: string,
  conversationId: string,
  sessionRevision: number,
): Promise<HydratedReply> {
  if (useAuthStore.getState().sessionRevision !== sessionRevision) {
    throw new Error("Session changed before reply hydration");
  }

  const key = cacheKey(sessionRevision, conversationId, turnId);
  const cached = completedHydrations.get(key);
  if (cached) {
    return cached;
  }

  const inflight = inflightHydrations.get(key);
  if (inflight) {
    return inflight;
  }

  const promise = (async () => {
    try {
      const snapshot = await chatStreamService.getTurn(conversationId, turnId);
      if (useAuthStore.getState().sessionRevision !== sessionRevision) {
        throw new Error("Session changed during reply hydration");
      }
      const rawReply = snapshot.result?.reply ?? snapshot.reply;
      const reply =
        rawReply !== undefined ? parsePublicReply(rawReply) : undefined;
      const suggestedReplies =
        snapshot.status === "completed"
          ? parseSuggestedReplies(snapshot.result?.suggestedReplies)
          : undefined;
      const hydrated: HydratedReply = {
        ...(snapshot.status === "completed" && snapshot.result?.skillDraftRef
          ? { skillDraftRef: snapshot.result.skillDraftRef }
          : {}),
        ...(snapshot.status === "completed" && snapshot.result?.skillDraft
          ? { skillDraft: snapshot.result.skillDraft }
          : {}),
        ...(reply ? { reply } : {}),
        ...(suggestedReplies ? { suggestedReplies } : {}),
      };
      if (completedHydrations.size >= MAX_HYDRATION_CACHE_ENTRIES) {
        const oldest = completedHydrations.keys().next().value;
        if (oldest !== undefined) completedHydrations.delete(oldest);
      }
      if (!hydrated.skillDraftRef) completedHydrations.set(key, hydrated);
      return hydrated;
    } finally {
      inflightHydrations.delete(key);
    }
  })();

  inflightHydrations.set(key, promise);
  return promise;
}

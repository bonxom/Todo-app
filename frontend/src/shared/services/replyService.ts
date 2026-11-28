import { useAuthStore } from "@/stores/useAuthStore";
import type { PublicReply } from "@/shared/types/replyBlocks";
import { chatStreamService } from "./chatStreamService";
import { parsePublicReply } from "./replyValidation";

const inflightHydrations = new Map<string, Promise<PublicReply>>();
const completedHydrations = new Map<string, PublicReply>();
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
): Promise<PublicReply> {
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
      const parsed = parsePublicReply(snapshot.result?.reply);
      if (completedHydrations.size >= MAX_HYDRATION_CACHE_ENTRIES) {
        const oldest = completedHydrations.keys().next().value;
        if (oldest !== undefined) completedHydrations.delete(oldest);
      }
      completedHydrations.set(key, parsed);
      return parsed;
    } finally {
      inflightHydrations.delete(key);
    }
  })();

  inflightHydrations.set(key, promise);
  return promise;
}

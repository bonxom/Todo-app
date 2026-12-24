import { randomUUID } from "node:crypto";
import type { StoredUiSurface } from "../src/modules/a2ui/index.js";
import type { StoredReply, StoredReplyBlock } from "../types/IReplyBlock.js";
import { parseStoredReply } from "../validations/replyValidation.js";

export type ReplyBuilder = {
  readonly reply: StoredReply;
  readonly emissions: Record<string, string>;
  appendText(
    text: string,
    sourceId: string,
    sourceMessageId?: string,
  ): StoredReply;
  appendSurface(
    surface: StoredUiSurface,
    toolCallId: string,
    proposalId?: string,
  ): StoredReply;
  replaceSurface(
    updatedBlock: Extract<StoredReplyBlock, { kind: "ui" }>,
    toolCallId: string,
  ): StoredReply;
  getBlockId(sourceId: string): string | undefined;
};

export function createReplyBuilder(
  initialReply: StoredReply = { version: 1, blocks: [] },
  initialEmissions: Record<string, string> = {},
): ReplyBuilder {
  let currentReply = parseStoredReply(structuredClone(initialReply));
  const currentEmissions: Record<string, string> = { ...initialEmissions };

  const commit = (
    nextBlock: StoredReplyBlock,
    sourceId: string,
  ): StoredReply => {
    const candidate: StoredReply = {
      version: 1,
      blocks: [...currentReply.blocks, nextBlock],
    };
    const validated = parseStoredReply(candidate);
    currentReply = validated;
    currentEmissions[sourceId] = nextBlock.id;
    return currentReply;
  };

  return {
    get reply(): StoredReply {
      return structuredClone(currentReply);
    },
    get emissions(): Record<string, string> {
      return { ...currentEmissions };
    },
    getBlockId(sourceId: string): string | undefined {
      return Object.prototype.hasOwnProperty.call(currentEmissions, sourceId)
        ? currentEmissions[sourceId]
        : undefined;
    },
    appendText(
      text: string,
      sourceId: string,
      sourceMessageId?: string,
    ): StoredReply {
      if (Object.prototype.hasOwnProperty.call(currentEmissions, sourceId)) {
        return currentReply;
      }
      const nextBlock: StoredReplyBlock = {
        id: randomUUID(),
        kind: "text",
        revision: 1,
        text,
        ...(sourceMessageId ? { sourceMessageId } : {}),
      };
      return commit(nextBlock, sourceId);
    },
    appendSurface(
      surface: StoredUiSurface,
      toolCallId: string,
      proposalId?: string,
    ): StoredReply {
      if (Object.prototype.hasOwnProperty.call(currentEmissions, toolCallId)) {
        return currentReply;
      }
      const nextBlock: StoredReplyBlock = {
        id: randomUUID(),
        kind: "ui",
        revision: 1,
        surface,
        ...(proposalId ? { proposalId } : {}),
      };
      return commit(nextBlock, toolCallId);
    },
    replaceSurface(
      updatedBlock: Extract<StoredReplyBlock, { kind: "ui" }>,
      toolCallId: string,
    ): StoredReply {
      if (Object.prototype.hasOwnProperty.call(currentEmissions, toolCallId)) {
        throw new Error(`Duplicate emission for tool call '${toolCallId}'`);
      }
      const idx = currentReply.blocks.findIndex(
        (b) => b.id === updatedBlock.id,
      );
      if (idx < 0) {
        throw new Error(`Reply block '${updatedBlock.id}' not found`);
      }
      const nextBlocks = currentReply.blocks.map((block, i) =>
        i === idx ? updatedBlock : block,
      );
      const validated = parseStoredReply({
        version: 1,
        blocks: nextBlocks,
      });
      currentReply = validated;
      currentEmissions[toolCallId] = updatedBlock.id;
      return currentReply;
    },
  };
}

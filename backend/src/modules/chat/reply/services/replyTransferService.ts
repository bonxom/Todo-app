import { createHash, randomUUID } from "node:crypto";
import type { ProposalView } from "../../../a2ui/index.js";
import type { ChatEventInput } from "../../types/IChatStream.js";
import type {
  PublicReplyBlock,
  ReplyTransferRecord,
  StoredReply,
  StoredReplyBlock,
} from "../../types/IReplyBlock.js";
import {
  parsePublicReplyBlock,
  parseStoredReply,
} from "../../validations/replyValidation.js";
import {
  REPLY_TRANSFER_LIMITS,
  replyBlockCommittedPayloadSchema,
  replyPartPayloadSchema,
} from "../../validations/replyTransferValidation.js";
import type { DurableChatEventWriter } from "../../streaming/services/durableChatEventWriter.js";
import { presentReplyBlock, projectReply } from "./replyPresentationService.js";

export type EncodedReplyTransfer = {
  inline: boolean;
  sha256: string;
  events: ChatEventInput[];
  transferRecord?: ReplyTransferRecord;
};

export function encodeReplyTransfer(input: {
  block: PublicReplyBlock;
  revision: number;
  transferId?: string;
}): EncodedReplyTransfer {
  const validatedBlock = parsePublicReplyBlock(input.block);
  const rawUtf8 = Buffer.from(JSON.stringify(validatedBlock), "utf8");
  if (rawUtf8.length > REPLY_TRANSFER_LIMITS.MAX_TRANSFER_BYTES)
    throw new Error("Reply transfer exceeds 160 KiB");
  const sha256 = createHash("sha256").update(rawUtf8).digest("hex");

  const inlinePayload = {
    blockId: validatedBlock.id,
    kind: validatedBlock.kind,
    revision: input.revision,
    sha256,
    inline: true,
    block: validatedBlock,
  };

  if (
    Buffer.byteLength(JSON.stringify(inlinePayload), "utf8") <=
    REPLY_TRANSFER_LIMITS.INLINE_MAX_BYTES
  ) {
    replyBlockCommittedPayloadSchema.parse(inlinePayload);
    return {
      inline: true,
      sha256,
      events: [{ type: "reply.block.committed", payload: inlinePayload }],
    };
  }

  const transferId = input.transferId ?? randomUUID();
  const base64 = rawUtf8.toString("base64");
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += REPLY_TRANSFER_LIMITS.CHUNK_CHARS) {
    chunks.push(base64.slice(i, i + REPLY_TRANSFER_LIMITS.CHUNK_CHARS));
  }
  const totalParts = Math.max(1, chunks.length);

  const events: ChatEventInput[] = chunks.map((chunk, partIndex) => {
    const partPayload = {
      transferId,
      blockId: validatedBlock.id,
      revision: input.revision,
      partIndex,
      totalParts,
      chunk,
    };
    replyPartPayloadSchema.parse(partPayload);
    return {
      type: "reply.part",
      payload: partPayload,
    };
  });

  const commitPayload = {
    blockId: validatedBlock.id,
    kind: validatedBlock.kind,
    revision: input.revision,
    sha256,
    inline: false,
    transferId,
    totalParts,
  };
  replyBlockCommittedPayloadSchema.parse(commitPayload);
  events.push({ type: "reply.block.committed", payload: commitPayload });

  return {
    inline: false,
    sha256,
    events,
    transferRecord: {
      transferId,
      blockId: validatedBlock.id,
      revision: input.revision,
      totalParts,
      sha256,
    },
  };
}

export async function commitReplyBlock(input: {
  writer: DurableChatEventWriter;
  storedBlock: StoredReplyBlock;
  toolCallId?: string;
  currentReply: StoredReply;
  currentEmissions: Record<string, string>;
  nextRevision: number;
  proposals?: Map<string, ProposalView>;
}): Promise<{
  reply: StoredReply;
  emissions: Record<string, string>;
  revision: number;
  publicBlock: PublicReplyBlock;
}> {
  const nextReply = parseStoredReply({
    version: 1,
    blocks: [...input.currentReply.blocks, input.storedBlock],
  });
  const nextEmissions = input.toolCallId
    ? { ...input.currentEmissions, [input.toolCallId]: input.storedBlock.id }
    : { ...input.currentEmissions };

  projectReply(nextReply, input.proposals ?? new Map(), new Map());
  const publicBlock = presentReplyBlock(
    input.storedBlock,
    input.proposals,
    new Map(),
  );
  const encoded = encodeReplyTransfer({
    block: publicBlock,
    revision: input.storedBlock.revision ?? 1,
  });

  await input.writer.enqueueImmediate(encoded.events, {
    reply: nextReply,
    replyEmissions: nextEmissions,
    replyRevision: input.nextRevision,
    ...(encoded.transferRecord
      ? {
          replyTransfers: {
            [encoded.transferRecord.transferId]: encoded.transferRecord,
          },
        }
      : {}),
  });

  return {
    reply: nextReply,
    emissions: nextEmissions,
    revision: input.storedBlock.revision ?? 1,
    publicBlock,
  };
}

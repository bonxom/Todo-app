import { parsePublicReply } from "@/shared/services/replyValidation";
import type {
  ReplyBlockCommittedPayload,
  ReplyPartPayload,
} from "@/shared/types/chatStream";
import type { PublicReplyBlock } from "@/shared/types/replyBlocks";

export const MAX_TRANSFER_PARTS = 64;
export const MAX_TRANSFER_BYTES = 512 * 1024;

export interface PendingReplyTransfer {
  transferId: string;
  blockId: string;
  revision: number;
  totalParts: number;
  parts: Record<number, string>;
}

export interface ReplyTransferState {
  transfers: Record<string, PendingReplyTransfer>;
  blocks: PublicReplyBlock[];
  replyRevision: number;
  committedBlockRevisions: Record<string, number>;
  failedTransfers: string[];
}

export function createInitialReplyTransferState(): ReplyTransferState {
  return {
    transfers: {},
    blocks: [],
    replyRevision: 0,
    committedBlockRevisions: {},
    failedTransfers: [],
  };
}

export function reduceReplyPart(
  state: ReplyTransferState,
  payload: ReplyPartPayload,
): ReplyTransferState {
  if (
    !payload ||
    typeof payload.transferId !== "string" ||
    typeof payload.blockId !== "string" ||
    !Number.isInteger(payload.partIndex) ||
    !Number.isInteger(payload.totalParts) ||
    payload.totalParts < 1 ||
    payload.totalParts > MAX_TRANSFER_PARTS ||
    payload.partIndex < 0 ||
    payload.partIndex >= payload.totalParts ||
    typeof payload.chunk !== "string"
  ) {
    return state;
  }

  const existing = state.transfers[payload.transferId];
  const currentTotalChars = existing
    ? Object.values(existing.parts).reduce((s, c) => s + c.length, 0)
    : 0;
  if (currentTotalChars + payload.chunk.length > MAX_TRANSFER_BYTES * 2) {
    return state;
  }

  const nextTransfer: PendingReplyTransfer = {
    transferId: payload.transferId,
    blockId: payload.blockId,
    revision: payload.revision,
    totalParts: payload.totalParts,
    parts: {
      ...(existing?.parts ?? {}),
      [payload.partIndex]: payload.chunk,
    },
  };

  return {
    ...state,
    transfers: {
      ...state.transfers,
      [payload.transferId]: nextTransfer,
    },
  };
}

export function upsertCommittedBlock(
  state: ReplyTransferState,
  block: PublicReplyBlock,
  revision: number,
): ReplyTransferState {
  const prevRev = state.committedBlockRevisions[block.id] ?? 0;
  if (revision <= prevRev) {
    return state;
  }

  const validated = parsePublicReply({
    version: 1,
    blocks: [block],
  }).blocks[0];

  const existingIdx = state.blocks.findIndex((b) => b.id === validated.id);
  const nextBlocks =
    existingIdx >= 0
      ? state.blocks.map((b, i) => (i === existingIdx ? validated : b))
      : [...state.blocks, validated];

  return {
    ...state,
    blocks: nextBlocks,
    replyRevision: Math.max(state.replyRevision, revision),
    committedBlockRevisions: {
      ...state.committedBlockRevisions,
      [validated.id]: revision,
    },
  };
}

export function reduceInlineBlockCommitted(
  state: ReplyTransferState,
  payload: ReplyBlockCommittedPayload,
): ReplyTransferState {
  if (!payload.inline || !payload.block) {
    return state;
  }
  const prevRev = state.committedBlockRevisions[payload.blockId] ?? 0;
  if (payload.revision <= prevRev) {
    return state;
  }
  try {
    return upsertCommittedBlock(state, payload.block, payload.revision);
  } catch {
    return {
      ...state,
      failedTransfers: [...state.failedTransfers, payload.blockId],
    };
  }
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function commitReplyTransfer(
  state: ReplyTransferState,
  payload: ReplyBlockCommittedPayload,
): Promise<{
  verified: boolean;
  state: ReplyTransferState;
  block?: PublicReplyBlock;
}> {
  const prevRev = state.committedBlockRevisions[payload.blockId] ?? 0;
  if (payload.revision <= prevRev) {
    return { verified: true, state };
  }

  let candidateBlock: PublicReplyBlock;
  let utf8Bytes: Uint8Array;

  if (payload.inline && payload.block) {
    utf8Bytes = new TextEncoder().encode(JSON.stringify(payload.block));
    candidateBlock = payload.block;
  } else if (payload.transferId) {
    const staged = state.transfers[payload.transferId];
    const remainingTransfers = { ...state.transfers };
    delete remainingTransfers[payload.transferId];

    if (!staged) {
      return {
        verified: false,
        state: {
          ...state,
          transfers: remainingTransfers,
          failedTransfers: [...state.failedTransfers, payload.blockId],
        },
      };
    }

    const total = staged.totalParts;
    let joined = "";
    for (let i = 0; i < total; i++) {
      const chunk = staged.parts[i];
      if (typeof chunk !== "string") {
        return {
          verified: false,
          state: {
            ...state,
            transfers: remainingTransfers,
            failedTransfers: [...state.failedTransfers, payload.blockId],
          },
        };
      }
      joined += chunk;
    }

    try {
      utf8Bytes = decodeBase64ToBytes(joined);
      if (utf8Bytes.byteLength > MAX_TRANSFER_BYTES) {
        return {
          verified: false,
          state: {
            ...state,
            transfers: remainingTransfers,
            failedTransfers: [...state.failedTransfers, payload.blockId],
          },
        };
      }
      const jsonStr = new TextDecoder("utf-8", { fatal: true }).decode(
        utf8Bytes,
      );
      candidateBlock = JSON.parse(jsonStr) as PublicReplyBlock;
      state = { ...state, transfers: remainingTransfers };
    } catch {
      return {
        verified: false,
        state: {
          ...state,
          transfers: remainingTransfers,
          failedTransfers: [...state.failedTransfers, payload.blockId],
        },
      };
    }
  } else {
    return {
      verified: false,
      state: {
        ...state,
        failedTransfers: [...state.failedTransfers, payload.blockId],
      },
    };
  }

  const actualSha = await computeSha256Hex(utf8Bytes);
  if (actualSha !== payload.sha256) {
    return {
      verified: false,
      state: {
        ...state,
        failedTransfers: [...state.failedTransfers, payload.blockId],
      },
    };
  }

  try {
    const nextState = upsertCommittedBlock(
      state,
      candidateBlock,
      payload.revision,
    );
    return { verified: true, state: nextState, block: candidateBlock };
  } catch {
    return {
      verified: false,
      state: {
        ...state,
        failedTransfers: [...state.failedTransfers, payload.blockId],
      },
    };
  }
}

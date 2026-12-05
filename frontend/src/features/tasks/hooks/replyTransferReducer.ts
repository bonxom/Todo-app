import { parsePublicReply } from "@/shared/services/replyValidation";
import type {
  ReplyBlockCommittedPayload,
  ReplyPartPayload,
} from "@/shared/types/chatStream";
import type { PublicReplyBlock } from "@/shared/types/replyBlocks";

export const MAX_TRANSFER_PARTS = 32;
export const MAX_TRANSFER_BYTES = 160 * 1024;
const MAX_CHUNK_CHARS = 8192;
const MAX_ENCODED_BYTES = 4 * 1024 * 1024;
const safeId = (id: unknown): id is string =>
  typeof id === "string" &&
  id.length > 0 &&
  id.length <= 200 &&
  !Object.prototype.hasOwnProperty.call(Object.prototype, id) &&
  id !== "__proto__";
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
  needsResync: boolean;
  encodedBytes: number;
}
export function createInitialReplyTransferState(): ReplyTransferState {
  return {
    transfers: {},
    blocks: [],
    replyRevision: 0,
    committedBlockRevisions: {},
    failedTransfers: [],
    needsResync: false,
    encodedBytes: 0,
  };
}
function fail(state: ReplyTransferState): ReplyTransferState {
  return { ...state, transfers: {}, needsResync: true };
}
export function reduceReplyPart(
  state: ReplyTransferState,
  payload: ReplyPartPayload,
): ReplyTransferState {
  if (state.needsResync) return state;
  if (
    !payload ||
    !safeId(payload.transferId) ||
    !safeId(payload.blockId) ||
    !Number.isSafeInteger(payload.revision) ||
    payload.revision !==
      (state.committedBlockRevisions[payload.blockId] ?? 0) + 1 ||
    !Number.isSafeInteger(payload.totalParts) ||
    payload.totalParts < 1 ||
    payload.totalParts > MAX_TRANSFER_PARTS ||
    !Number.isSafeInteger(payload.partIndex) ||
    payload.partIndex < 0 ||
    payload.partIndex >= payload.totalParts ||
    typeof payload.chunk !== "string" ||
    !payload.chunk.length ||
    payload.chunk.length > MAX_CHUNK_CHARS ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(payload.chunk)
  )
    return fail(state);
  const existing = state.transfers[payload.transferId];
  if (
    (!existing && Object.keys(state.transfers).length) ||
    (existing &&
      (existing.blockId !== payload.blockId ||
        existing.revision !== payload.revision ||
        existing.totalParts !== payload.totalParts))
  )
    return fail(state);
  const prior = existing?.parts[payload.partIndex];
  if (prior !== undefined) return prior === payload.chunk ? state : fail(state);
  const parts = {
    ...(existing?.parts ?? {}),
    [payload.partIndex]: payload.chunk,
  };
  const chars = Object.values(parts).reduce(
    (sum, part) => sum + part.length,
    0,
  );
  const eventBytes = new TextEncoder().encode(JSON.stringify(payload)).length;
  if (
    chars > Math.ceil(MAX_TRANSFER_BYTES / 3) * 4 ||
    state.encodedBytes + eventBytes > MAX_ENCODED_BYTES
  )
    return fail(state);
  return {
    ...state,
    encodedBytes: state.encodedBytes + eventBytes,
    transfers: {
      [payload.transferId]: {
        transferId: payload.transferId,
        blockId: payload.blockId,
        revision: payload.revision,
        totalParts: payload.totalParts,
        parts,
      },
    },
  };
}
export function upsertCommittedBlock(
  state: ReplyTransferState,
  block: PublicReplyBlock,
  revision: number,
): ReplyTransferState {
  const prevRev = state.committedBlockRevisions[block.id] ?? 0;
  if (revision <= prevRev) return state;
  if (
    !Number.isSafeInteger(revision) ||
    revision !== prevRev + 1 ||
    revision > 16
  )
    throw new Error("Skipped or excessive block revision");
  const previous = state.blocks.find((b) => b.id === block.id);
  if (
    previous &&
    (previous.kind !== block.kind ||
      (previous.kind === "ui" &&
        block.kind === "ui" &&
        (previous.surface.a2ui.surfaceId !== block.surface.a2ui.surfaceId ||
          previous.surface.a2ui.catalogId !== block.surface.a2ui.catalogId ||
          JSON.stringify(previous.actionBindings) !==
            JSON.stringify(block.actionBindings))))
  )
    throw new Error("Block identity changed");
  const candidate = previous
    ? state.blocks.map((b) => (b.id === block.id ? block : b))
    : [...state.blocks, block];
  const reply = parsePublicReply({ version: 1, blocks: candidate });
  return {
    ...state,
    transfers: {},
    blocks: reply.blocks,
    replyRevision: Math.max(state.replyRevision, revision),
    committedBlockRevisions: {
      ...state.committedBlockRevisions,
      [block.id]: revision,
    },
  };
}
// Only called by the stream hook after asynchronous digest verification.
export function reduceInlineBlockCommitted(
  state: ReplyTransferState,
  payload: ReplyBlockCommittedPayload,
): ReplyTransferState {
  if (!payload.inline || !payload.block) return state;
  try {
    return upsertCommittedBlock(state, payload.block, payload.revision);
  } catch {
    return fail(state);
  }
}
async function digest(bytes: Uint8Array): Promise<string> {
  const result = await crypto.subtle.digest(
    "SHA-256",
    new Uint8Array(bytes).buffer,
  );
  return Array.from(new Uint8Array(result), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function commitReplyTransfer(
  state: ReplyTransferState,
  payload: ReplyBlockCommittedPayload,
): Promise<{
  verified: boolean;
  state: ReplyTransferState;
  block?: PublicReplyBlock;
}> {
  const bad = () => ({ verified: false, state: fail(state) });
  if (
    state.needsResync ||
    !payload ||
    !safeId(payload.blockId) ||
    !Number.isSafeInteger(payload.revision) ||
    !/^[a-f0-9]{64}$/.test(payload.sha256)
  )
    return bad();
  const prior = state.committedBlockRevisions[payload.blockId] ?? 0;
  if (payload.revision <= prior) return { verified: true, state };
  if (payload.revision !== prior + 1 || payload.revision > 16) return bad();
  try {
    let bytes: Uint8Array;
    let block: PublicReplyBlock;
    if (payload.inline && payload.block) {
      bytes = new TextEncoder().encode(JSON.stringify(payload.block));
      block = payload.block;
      if (bytes.length > 12 * 1024) return bad();
    } else {
      const staged = payload.transferId && state.transfers[payload.transferId];
      if (
        !staged ||
        staged.blockId !== payload.blockId ||
        staged.revision !== payload.revision ||
        staged.totalParts !== payload.totalParts
      )
        return bad();
      let base64 = "";
      for (let i = 0; i < staged.totalParts; i++) {
        if (typeof staged.parts[i] !== "string") return bad();
        base64 += staged.parts[i];
      }
      bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
      if (bytes.length > MAX_TRANSFER_BYTES) return bad();
      block = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
    }
    const eventBytes = new TextEncoder().encode(JSON.stringify(payload)).length;
    if (
      state.encodedBytes + eventBytes > MAX_ENCODED_BYTES ||
      block.id !== payload.blockId ||
      block.kind !== payload.kind ||
      (block.revision !== undefined && block.revision !== payload.revision) ||
      (await digest(bytes)) !== payload.sha256
    )
      return bad();
    const nextState = upsertCommittedBlock(state, block, payload.revision);
    return {
      verified: true,
      state: { ...nextState, encodedBytes: state.encodedBytes + eventBytes },
      block,
    };
  } catch {
    return bad();
  }
}

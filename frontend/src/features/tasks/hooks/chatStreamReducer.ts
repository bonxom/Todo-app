import type {
  TurnSnapshot,
  TurnStatus,
  ChatStreamEvent,
  ReasoningBlock,
  ReplyBlockCommittedPayload,
  ReplyPartPayload,
  ToolProgress,
} from "@/shared/types/chatStream";
import type {
  ConversationMessage,
  SuggestedReplies,
} from "@/shared/types/domain";
import {
  hasEditableOrProposalUi,
  parseSuggestedReplies,
} from "@/shared/services/suggestedReplyValidation";
import type {
  PublicReply,
  PublicReplyBlock,
  TerminalResultRef,
} from "@/shared/types/replyBlocks";
import {
  createInitialReplyTransferState,
  reduceInlineBlockCommitted,
  reduceReplyPart,
  upsertCommittedBlock,
  type ReplyTransferState,
} from "./replyTransferReducer";

export type ConnectionState =
  "idle" | "connecting" | "live" | "reconnecting" | "offline" | "error";

export interface ChatRunState {
  snapshot: TurnSnapshot | null;
  connection: ConnectionState;
  reconnectAttempts: number;
  messages: ConversationMessage[];
  replyLoadFailed?: boolean;
  transfer?: ReplyTransferState;
  committedDeltaLengths?: Record<string, number>;
}

export type ChatRunAction =
  | { type: "RESET"; snapshot?: TurnSnapshot | null }
  | { type: "SET_SNAPSHOT"; snapshot: TurnSnapshot }
  | { type: "SET_CONNECTION"; connection: ConnectionState }
  | { type: "SET_RECONNECT_ATTEMPTS"; attempts: number }
  | {
      type: "HYDRATE_REPLY_SUCCESS";
      turnId: string;
      reply?: PublicReply;
      skillDraftRef?: ConversationMessage["skillDraftRef"];
      skillDraft?: ConversationMessage["skillDraft"];
      suggestedReplies?: SuggestedReplies;
    }
  | { type: "HYDRATE_REPLY_FAILED"; turnId: string }
  | {
      type: "COMMIT_REPLY_BLOCK";
      turnId: string;
      block: PublicReplyBlock;
      revision: number;
      verifiedTransfer?: ReplyTransferState;
    }
  | {
      type: "MARK_REPLY_TRANSFER_FAILED";
      turnId: string;
      transferId: string;
    }
  | { type: "EVENT"; event: ChatStreamEvent };

interface ResultEnvelope {
  turnId?: string;
  response?: string;
  data?: string;
  companionText?: string;
  terminalReason?: string;
  activities?: ConversationMessage["activities"];
  interaction?: ConversationMessage["interaction"];
  proposal?: ConversationMessage["proposal"];
  a2ui?: ConversationMessage["a2ui"];
  surface?: ConversationMessage["surface"];
  actionBindings?: ConversationMessage["actionBindings"];
  uiActionOutcomes?: ConversationMessage["uiActionOutcomes"];
  reply?: PublicReply;
  resultRef?: TerminalResultRef;
  skillDraftRef?: ConversationMessage["skillDraftRef"];
  skillDraft?: ConversationMessage["skillDraft"];
  suggestedReplies?: SuggestedReplies;
}

interface EventPayload {
  text?: string;
  blockId?: string;
  toolCallId?: string;
  toolName?: string;
  label?: string;
  status?: TurnStatus | ToolProgress["status"];
  summary?: string;
  terminalReason?: string;
  result?: TurnSnapshot["result"];
  resultRef?: TerminalResultRef;
}

export function projectMessage(
  snapshot: TurnSnapshot | null,
  replyLoadFailed = false,
  transfer?: ReplyTransferState,
  committedDeltaLengths?: Record<string, number>,
): ConversationMessage[] {
  if (!snapshot) return [];
  const res = snapshot.result as ResultEnvelope | undefined;
  const terminal = !["processing", "stopping"].includes(snapshot.status);

  const streamedBlocks = transfer?.blocks.length
    ? { version: 1 as const, blocks: transfer.blocks }
    : undefined;
  const effectiveReply = res?.reply ?? snapshot.reply ?? streamedBlocks;

  const botMessageId = `${snapshot.turnId}:bot`;
  // Entries are offsets in the shared partialResponse, keyed by provider round.
  const consumedLen = Math.max(
    0,
    ...Object.values(committedDeltaLengths ?? {}),
  );
  const remainingPartial =
    consumedLen > 0
      ? (snapshot.partialResponse ?? "").slice(consumedLen)
      : (snapshot.partialResponse ?? "");

  const text = terminal
    ? (res?.data ?? res?.response ?? snapshot.partialResponse ?? "")
    : remainingPartial;
  const streamedCompanion =
    terminal && (res?.surface || res?.proposal)
      ? snapshot.partialResponse?.trim() || undefined
      : undefined;
  const companionText =
    res?.companionText?.trim() ||
    (streamedCompanion && streamedCompanion !== text.trim()
      ? streamedCompanion
      : undefined);

  const awaitingHydration = Boolean(
    res?.resultRef && !res?.reply && !snapshot.reply && !replyLoadFailed,
  );
  const hasAnswer = Boolean(
    text.trim() ||
    companionText ||
    effectiveReply?.blocks?.length ||
    res?.surface?.text?.trim(),
  );
  const suggestedReplies =
    snapshot.status === "completed" &&
    !awaitingHydration &&
    hasAnswer &&
    !hasEditableOrProposalUi({
      interaction: res?.interaction,
      proposal: res?.proposal,
      surface: res?.surface,
      reply: effectiveReply,
    })
      ? parseSuggestedReplies(res?.suggestedReplies)
      : undefined;

  const botMessage: ConversationMessage = {
    id: botMessageId,
    turnId: res?.turnId ?? snapshot.turnId,
    sender: "bot",
    ...([
      "completed",
      "failed",
      "cancelled",
      "timed_out",
      "interrupted",
    ].includes(snapshot.status)
      ? { turnStatus: snapshot.status as ConversationMessage["turnStatus"] }
      : {}),
    ...(["failed", "cancelled", "timed_out", "interrupted"].includes(
      snapshot.status,
    ) &&
    (snapshot.terminalReason || res?.terminalReason)
      ? { terminalReason: snapshot.terminalReason ?? res?.terminalReason }
      : {}),
    ...(res?.activities?.length ? { activities: res.activities } : {}),
    ...(snapshot.toolProgress?.length
      ? { toolProgress: snapshot.toolProgress }
      : {}),
    ...(snapshot.reasoningBlocks?.length
      ? { reasoningBlocks: snapshot.reasoningBlocks }
      : {}),
    text,
    ...(companionText ? { companionText } : {}),
    timestamp: snapshot.deadlineAt || new Date().toISOString(),
    ...(res?.interaction ? { interaction: res.interaction } : {}),
    ...(effectiveReply ? { reply: effectiveReply } : {}),
    ...(res?.resultRef ? { resultRef: res.resultRef } : {}),
    ...(snapshot.status === "completed" && res?.skillDraftRef
      ? { skillDraftRef: res.skillDraftRef }
      : {}),
    ...(snapshot.status === "completed" && res?.skillDraft
      ? { skillDraft: res.skillDraft }
      : {}),
    ...(suggestedReplies ? { suggestedReplies } : {}),
    ...(replyLoadFailed ? { replyLoadFailed: true } : {}),
    ...(!effectiveReply && res?.proposal ? { proposal: res.proposal } : {}),
    ...(!effectiveReply && res?.a2ui ? { a2ui: res.a2ui } : {}),
    ...(!effectiveReply && res?.surface ? { surface: res.surface } : {}),
    ...(!effectiveReply && res?.actionBindings
      ? { actionBindings: res.actionBindings }
      : {}),
    ...(res?.uiActionOutcomes
      ? { uiActionOutcomes: res.uiActionOutcomes }
      : {}),
  };
  return [botMessage];
}

function syncTransferFromSnapshot(
  snapshot: TurnSnapshot | null,
): ReplyTransferState {
  const initial = createInitialReplyTransferState();
  const blocks = snapshot?.result?.reply?.blocks ?? snapshot?.reply?.blocks;
  if (!blocks?.length) return initial;
  const rev = snapshot?.replyRevision ?? 1;
  return {
    ...initial,
    blocks: [...blocks],
    replyRevision: rev,
    committedBlockRevisions: Object.fromEntries(
      blocks.map((b) => [b.id, b.revision ?? 1]),
    ),
  };
}

export function createInitialChatRunState(
  snapshot: TurnSnapshot | null,
): ChatRunState {
  const transfer = syncTransferFromSnapshot(snapshot);
  const committedDeltaLengths = snapshotPreviewOffsets(snapshot);
  return {
    snapshot,
    connection:
      snapshot && ["processing", "stopping"].includes(snapshot.status)
        ? "connecting"
        : "idle",
    reconnectAttempts: 0,
    transfer,
    committedDeltaLengths,
    messages: projectMessage(snapshot, false, transfer, committedDeltaLengths),
  };
}

function snapshotPreviewOffsets(
  snapshot: TurnSnapshot | null,
): Record<string, number> {
  if (!snapshot) return {};
  const partial = snapshot.partialResponse ?? "";
  const blocks = snapshot.result?.reply?.blocks ?? snapshot.reply?.blocks ?? [];
  let prefix = 0;
  for (const block of blocks) {
    if (block.kind !== "text" || !block.sourceMessageId) continue;
    const remaining = partial.slice(prefix);
    // Provider content is trimmed when committed, while deltas preserve whitespace.
    const leadingWhitespace = remaining.length - remaining.trimStart().length;
    if (!remaining.startsWith(block.text, leadingWhitespace)) break;
    prefix += leadingWhitespace + block.text.length;
  }
  return prefix ? { [`${snapshot.turnId}:snapshot`]: prefix } : {};
}

export function reduceChatRun(
  state: ChatRunState,
  action: ChatRunAction,
): ChatRunState {
  switch (action.type) {
    case "RESET": {
      return createInitialChatRunState(action.snapshot ?? null);
    }
    case "SET_SNAPSHOT": {
      const transfer = syncTransferFromSnapshot(action.snapshot);
      const committedDeltaLengths = snapshotPreviewOffsets(action.snapshot);
      return {
        ...state,
        snapshot: action.snapshot,
        replyLoadFailed: false,
        transfer,
        committedDeltaLengths,
        messages: projectMessage(
          action.snapshot,
          false,
          transfer,
          committedDeltaLengths,
        ),
      };
    }
    case "SET_CONNECTION": {
      return {
        ...state,
        connection: action.connection,
      };
    }
    case "SET_RECONNECT_ATTEMPTS": {
      return {
        ...state,
        reconnectAttempts: action.attempts,
      };
    }
    case "HYDRATE_REPLY_SUCCESS": {
      if (!state.snapshot || state.snapshot.turnId !== action.turnId) {
        return state;
      }
      const nextReply = action.reply ?? state.snapshot.reply;
      const baseResult = state.snapshot.result ?? {
        success: state.snapshot.status === "completed",
        message: "Chat response",
        data: state.snapshot.partialResponse ?? "",
      };
      const { resultRef: existingRef, ...restResult } = baseResult;
      const nextSuggested =
        action.suggestedReplies ?? baseResult.suggestedReplies;
      const nextSnapshot: TurnSnapshot = {
        ...state.snapshot,
        ...(nextReply ? { reply: nextReply } : {}),
        result: {
          ...restResult,
          ...(action.skillDraftRef
            ? { skillDraftRef: action.skillDraftRef }
            : {}),
          ...(action.skillDraft ? { skillDraft: action.skillDraft } : {}),
          ...(nextReply ? { reply: nextReply } : {}),
          ...(nextReply && existingRef ? { resultRef: existingRef } : {}),
          ...(nextSuggested ? { suggestedReplies: nextSuggested } : {}),
        },
      };
      const transfer = syncTransferFromSnapshot(nextSnapshot);
      return {
        ...state,
        snapshot: nextSnapshot,
        replyLoadFailed: false,
        transfer,
        messages: projectMessage(
          nextSnapshot,
          false,
          transfer,
          state.committedDeltaLengths,
        ),
      };
    }
    case "HYDRATE_REPLY_FAILED": {
      if (!state.snapshot || state.snapshot.turnId !== action.turnId) {
        return state;
      }
      return {
        ...state,
        replyLoadFailed: true,
        messages: projectMessage(
          state.snapshot,
          true,
          state.transfer,
          state.committedDeltaLengths,
        ),
      };
    }
    case "COMMIT_REPLY_BLOCK": {
      if (!state.snapshot || state.snapshot.turnId !== action.turnId) {
        return state;
      }
      const nextTransfer =
        action.verifiedTransfer ??
        upsertCommittedBlock(
          state.transfer ?? createInitialReplyTransferState(),
          action.block,
          action.revision,
        );
      const nextDeltas = { ...(state.committedDeltaLengths ?? {}) };
      if (action.block.kind === "text" && action.block.sourceMessageId) {
        nextDeltas[action.block.sourceMessageId] = (
          state.snapshot.partialResponse ?? ""
        ).length;
      }
      const nextSnapshot: TurnSnapshot = {
        ...state.snapshot,
        replyRevision: nextTransfer.replyRevision,
        reply: { version: 1, blocks: nextTransfer.blocks },
      };
      return {
        ...state,
        snapshot: nextSnapshot,
        transfer: nextTransfer,
        committedDeltaLengths: nextDeltas,
        messages: projectMessage(
          nextSnapshot,
          Boolean(state.replyLoadFailed),
          nextTransfer,
          nextDeltas,
        ),
      };
    }
    case "MARK_REPLY_TRANSFER_FAILED": {
      if (!state.snapshot || state.snapshot.turnId !== action.turnId) {
        return state;
      }
      const curTransfer = state.transfer ?? createInitialReplyTransferState();
      const nextTransfer: ReplyTransferState = {
        ...curTransfer,
        failedTransfers: [...curTransfer.failedTransfers, action.transferId],
      };
      return {
        ...state,
        transfer: nextTransfer,
      };
    }
    case "EVENT": {
      const { event } = action;
      if (!state.snapshot || event.data.turnId !== state.snapshot.turnId) {
        return state;
      }

      const currentSeq = state.snapshot.lastEventSeq;

      // Duplicate or old event
      if (event.data.seq <= currentSeq) {
        return state;
      }

      // Gap detected in event sequence: trigger reconnect to replay from last cursor
      // Note: If turn.finished arrives, the turn is terminal and carries the final canonical result.
      // We should accept it to complete cleanly rather than getting stuck in reconnecting.
      if (event.data.seq > currentSeq + 1 && event.event !== "turn.finished") {
        return {
          ...state,
          connection: "reconnecting",
        };
      }

      // Expected next event in strictly ascending order
      const updatedSnapshot: TurnSnapshot = {
        ...state.snapshot,
        lastEventSeq: event.data.seq,
      };

      const baseNextState: ChatRunState = {
        ...state,
        connection: event.event === "turn.finished" ? "idle" : "live",
        reconnectAttempts: 0,
      };

      const payload = event.data.payload as EventPayload | undefined;

      if (event.event === "assistant.delta") {
        const deltaText = payload?.text || "";
        const nextPartial = (updatedSnapshot.partialResponse || "") + deltaText;
        updatedSnapshot.partialResponse = nextPartial;
        return {
          ...baseNextState,
          snapshot: updatedSnapshot,
          messages: projectMessage(
            updatedSnapshot,
            Boolean(state.replyLoadFailed),
            state.transfer,
            state.committedDeltaLengths,
          ),
        };
      }

      if (event.event === "reply.part") {
        const partPayload = event.data.payload as ReplyPartPayload;
        const nextTransfer = reduceReplyPart(
          state.transfer ?? createInitialReplyTransferState(),
          partPayload,
        );
        return {
          ...baseNextState,
          snapshot: updatedSnapshot,
          transfer: nextTransfer,
        };
      }

      if (event.event === "reply.block.committed") {
        const commitPayload = event.data.payload as ReplyBlockCommittedPayload;
        const curTransfer = state.transfer ?? createInitialReplyTransferState();
        if (commitPayload.inline && commitPayload.block) {
          const nextTransfer = reduceInlineBlockCommitted(
            curTransfer,
            commitPayload,
          );
          const nextDeltas = { ...(state.committedDeltaLengths ?? {}) };
          if (
            commitPayload.block.kind === "text" &&
            commitPayload.block.sourceMessageId
          ) {
            nextDeltas[commitPayload.block.sourceMessageId] = (
              updatedSnapshot.partialResponse ?? ""
            ).length;
          }
          updatedSnapshot.replyRevision = nextTransfer.replyRevision;
          updatedSnapshot.reply = {
            version: 1,
            blocks: nextTransfer.blocks,
          };
          return {
            ...baseNextState,
            snapshot: updatedSnapshot,
            transfer: nextTransfer,
            committedDeltaLengths: nextDeltas,
            messages: projectMessage(
              updatedSnapshot,
              Boolean(state.replyLoadFailed),
              nextTransfer,
              nextDeltas,
            ),
          };
        }
        return {
          ...baseNextState,
          snapshot: updatedSnapshot,
        };
      }

      if (event.event === "surface.updated") {
        const updatePayload = event.data.payload as
          { revision?: number } | undefined;
        if (
          typeof updatePayload?.revision === "number" &&
          Number.isInteger(updatePayload.revision)
        ) {
          updatedSnapshot.replyRevision = Math.max(
            updatedSnapshot.replyRevision ?? 0,
            updatePayload.revision,
          );
        }
        return {
          ...baseNextState,
          snapshot: updatedSnapshot,
        };
      }

      if (event.event === "reasoning.delta") {
        const deltaText = payload?.text || "";
        const blockId = payload?.blockId || `${updatedSnapshot.turnId}:r0`;
        if (!deltaText) {
          return {
            ...baseNextState,
            snapshot: updatedSnapshot,
          };
        }
        const existingBlocks = updatedSnapshot.reasoningBlocks ?? [];
        const existingIndex = existingBlocks.findIndex(
          (b) => b.blockId === blockId,
        );
        let nextBlocks: ReasoningBlock[];
        if (existingIndex >= 0) {
          nextBlocks = [...existingBlocks];
          nextBlocks[existingIndex] = {
            ...nextBlocks[existingIndex],
            text: nextBlocks[existingIndex].text + deltaText,
          };
        } else {
          nextBlocks = [
            ...existingBlocks,
            { blockId, text: deltaText, order: event.data.seq },
          ];
        }
        updatedSnapshot.reasoningBlocks = nextBlocks;
        return {
          ...baseNextState,
          snapshot: updatedSnapshot,
          messages: projectMessage(
            updatedSnapshot,
            Boolean(state.replyLoadFailed),
            state.transfer,
            state.committedDeltaLengths,
          ),
        };
      }

      if (event.event === "tool.started") {
        const toolCallId = payload?.toolCallId;
        if (!toolCallId) {
          return {
            ...baseNextState,
            snapshot: updatedSnapshot,
          };
        }
        const label = payload?.label;
        const toolName = payload?.toolName;
        const existingIndex = updatedSnapshot.toolProgress.findIndex(
          (t) => t.toolCallId === toolCallId,
        );
        let nextToolProgress: ToolProgress[];
        if (existingIndex >= 0) {
          nextToolProgress = [...updatedSnapshot.toolProgress];
          nextToolProgress[existingIndex] = {
            ...nextToolProgress[existingIndex],
            ...(toolName ? { toolName } : {}),
            label,
            status: "started",
          };
        } else {
          nextToolProgress = [
            ...updatedSnapshot.toolProgress,
            {
              toolCallId,
              ...(toolName ? { toolName } : {}),
              label,
              status: "started",
              order: event.data.seq,
            },
          ];
        }
        updatedSnapshot.toolProgress = nextToolProgress;
        return {
          ...baseNextState,
          snapshot: updatedSnapshot,
          messages: projectMessage(
            updatedSnapshot,
            Boolean(state.replyLoadFailed),
            state.transfer,
            state.committedDeltaLengths,
          ),
        };
      }

      if (event.event === "tool.finished") {
        const toolCallId = payload?.toolCallId;
        const status = payload?.status;
        const summary = payload?.summary;
        const toolName = payload?.toolName;
        const nextToolProgress = updatedSnapshot.toolProgress.map((t) =>
          t.toolCallId === toolCallId
            ? {
                ...t,
                ...(toolName ? { toolName } : {}),
                status: (status as ToolProgress["status"]) || t.status,
                summary: summary || t.summary,
              }
            : t,
        );
        updatedSnapshot.toolProgress = nextToolProgress;
        return {
          ...baseNextState,
          snapshot: updatedSnapshot,
          messages: projectMessage(
            updatedSnapshot,
            Boolean(state.replyLoadFailed),
            state.transfer,
            state.committedDeltaLengths,
          ),
        };
      }

      if (event.event === "turn.stopping") {
        updatedSnapshot.status = "stopping";
        return {
          ...baseNextState,
          snapshot: updatedSnapshot,
        };
      }

      if (event.event === "turn.finished") {
        const terminalStatus = (payload?.status as TurnStatus) || "completed";
        updatedSnapshot.status = terminalStatus;
        updatedSnapshot.terminalReason = payload?.terminalReason;
        if (payload?.result || payload?.resultRef) {
          updatedSnapshot.result = {
            ...(payload?.result ?? {
              success: terminalStatus === "completed",
              message: "Chat response",
              data: updatedSnapshot.partialResponse ?? "",
            }),
            ...(payload?.resultRef ? { resultRef: payload.resultRef } : {}),
          };
        }
        return {
          ...baseNextState,
          snapshot: updatedSnapshot,
          transfer: state.transfer
            ? { ...state.transfer, transfers: {} }
            : undefined,
          replyLoadFailed: false,
          connection: "idle",
          messages: projectMessage(
            updatedSnapshot,
            false,
            state.transfer,
            state.committedDeltaLengths,
          ),
        };
      }

      return {
        ...baseNextState,
        snapshot: updatedSnapshot,
      };
    }
    default:
      return state;
  }
}

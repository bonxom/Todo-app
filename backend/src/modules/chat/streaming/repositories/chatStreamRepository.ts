import { finishDraft, presentDrafts } from "../../../skills/index.js";
import mongoose from "mongoose";
import {
  publicInteraction,
  sanitizeTerminalReason,
} from "../../utils/conversationView.js";
import ChatTurn from "../models/ChatTurn.js";
import ChatTurnEvent from "../models/ChatTurnEvent.js";
import ChatRunSlot from "../models/ChatRunSlot.js";
import Conversation from "../../conversations/models/conversation.model.js";
import { AppError } from "../../../../shared/errors/AppError.js";
import { AI_ERROR } from "../../../../shared/errors/definitions/aiErrors.js";
import { deduplicateActivities } from "../../utils/agentActivity.js";
import { chatStreamBus } from "../services/chatStreamBus.js";
import { getWebPushConfig } from "../../../../shared/config/webPush.js";
import { pushDispatchService } from "../../../notifications/index.js";
import { assertCurrentSession } from "../../../users/index.js";
import { AUTH_ERROR } from "../../../../shared/errors/definitions/authErrors.js";
import {
  contextualActionService,
  taskProposalStore,
  toProposalView,
} from "../../../a2ui/index.js";
import {
  collectContextualLocationsFromTurns,
  replyPresentationService,
  terminalReplyNotification,
  truncateUtf8,
} from "../../reply/services/replyPresentationService.js";
import {
  publicSuggestedReplies,
  suggestedReplyPublication,
  recordSuggestionPublication,
  type SuggestionPublication,
} from "../../agent/services/agentSuggestedReplyService.js";
import type {
  ChatEventInput,
  ChatStreamEvent,
  PublicChatResult,
  TurnOutcome,
  TurnSnapshot,
} from "../../types/IChatStream.js";
import type { ChatTurn as IChatTurn } from "../../types/IChatTurn.js";
import type {
  ReplyTransferRecord,
  StoredReply,
} from "../../types/IReplyBlock.js";

let limits = {
  maxTextBytes: 1024 * 1024,
  maxPayloadBytes: 16 * 1024,
  maxEventCount: 20000,
};

const dispatchedPushTurns = new Set<string>();
const MAX_PUSH_DEDUP_ENTRIES = 2000;

function trackCompletedPushTurn(turnId: string): boolean {
  if (dispatchedPushTurns.has(turnId)) return false;
  if (dispatchedPushTurns.size >= MAX_PUSH_DEDUP_ENTRIES) {
    const oldest = dispatchedPushTurns.values().next().value;
    if (oldest !== undefined) dispatchedPushTurns.delete(oldest);
  }
  dispatchedPushTurns.add(turnId);
  return true;
}

async function dispatchAgentReplyPush(conversationId: string): Promise<void> {
  try {
    const conversation = await Conversation.findById(conversationId)
      .select("userId title")
      .lean();
    if (!conversation?.userId) return;
    await pushDispatchService.notifyAgentReply({
      userId: String(conversation.userId),
      conversationId,
      conversationTitle: conversation.title ?? null,
    });
  } catch {
    // Best-effort push delivery must never disrupt stream finalization.
  }
}

export const _setChatStreamLimitsForTest = (
  overrides?: Partial<typeof limits>,
) => {
  if (overrides) {
    limits = { ...limits, ...overrides };
  } else {
    limits = {
      maxTextBytes: 1024 * 1024,
      maxPayloadBytes: 16 * 1024,
      maxEventCount: 20000,
    };
  }
};

export function toSnapshot(turn: IChatTurn): TurnSnapshot {
  const terminalStatuses = [
    "completed",
    "failed",
    "cancelled",
    "timed_out",
    "interrupted",
  ];
  const isTerminal = terminalStatuses.includes(turn.status);
  const publishedSuggestions = publicSuggestedReplies(turn);

  let result: PublicChatResult | undefined;
  if (isTerminal) {
    result = {
      turnId: turn._id,
      conversationId: turn.conversationId,
      status: turn.status as PublicChatResult["status"],
      mode: turn.mode ?? "auto",
      response: turn.response || turn.partialResponse || "",
      ...(turn.interactions?.find((i) => i.status === "pending")
        ? {
            interaction: publicInteraction(
              turn.interactions.find((i) => i.status === "pending")!,
            ),
          }
        : {}),
      activities: turn.activities,
      skillsRead: turn.skillsRead,
      uiSurface: turn.uiSurface,
      proposalId: turn.proposalId,
      terminalReason: sanitizeTerminalReason(turn.terminalReason),
      ...(publishedSuggestions
        ? { suggestedReplies: publishedSuggestions }
        : {}),
    };
  }

  const deadlineDate = turn.deadlineAt ?? turn.expiresAt ?? new Date();
  const filteredFinalResult = turn.finalResult
    ? (() => {
        const { suggestedReplies: _omitted, ...rest } = turn.finalResult;
        return publishedSuggestions
          ? { ...rest, suggestedReplies: publishedSuggestions }
          : rest;
      })()
    : undefined;

  return {
    turnId: turn._id,
    conversationId: turn.conversationId,
    requestId: turn.requestId,
    status: turn.status,
    partialResponse: turn.partialResponse ?? "",
    lastEventSeq: turn.lastEventSeq ?? 0,
    toolProgress: turn.toolProgress ?? [],
    ...(turn.reasoningBlocks?.length
      ? { reasoningBlocks: turn.reasoningBlocks }
      : {}),
    deadlineAt: deadlineDate.toISOString(),
    ...(turn.terminalReason
      ? { terminalReason: sanitizeTerminalReason(turn.terminalReason) }
      : {}),
    ...(turn.replyRevision !== undefined
      ? { replyRevision: turn.replyRevision }
      : {}),
    ...(result ? { result: filteredFinalResult ?? result } : {}),
  };
}

function applyEventToTurn(
  turn: mongoose.Document & IChatTurn,
  event: ChatEventInput,
  seq: number,
): void {
  if (event.type === "assistant.delta") {
    const newText = (turn.partialResponse || "") + event.payload.text;
    if (Buffer.byteLength(newText, "utf8") > limits.maxTextBytes) {
      throw new AppError(AI_ERROR.CHAT_OUTPUT_LIMIT);
    }
    turn.partialResponse = newText;
  } else if (event.type === "reasoning.delta") {
    const blocks = turn.reasoningBlocks ? [...turn.reasoningBlocks] : [];
    const totalChars = blocks.reduce((sum, b) => sum + b.text.length, 0);
    const remaining = Math.max(0, 32_000 - totalChars);
    if (remaining > 0) {
      const slice = event.payload.text.slice(0, remaining);
      const idx = blocks.findIndex((b) => b.blockId === event.payload.blockId);
      if (idx >= 0) {
        blocks[idx] = {
          ...blocks[idx],
          text: blocks[idx].text + slice,
        };
      } else {
        blocks.push({
          blockId: event.payload.blockId,
          text: slice,
          order: seq,
        });
      }
      turn.reasoningBlocks = blocks;
      turn.markModified("reasoningBlocks");
    }
  } else if (event.type === "tool.started") {
    const list = turn.toolProgress ? [...turn.toolProgress] : [];
    const idx = list.findIndex(
      (t) => t.toolCallId === event.payload.toolCallId,
    );
    if (idx >= 0) {
      list[idx] = {
        ...list[idx],
        ...(event.payload.toolName ? { toolName: event.payload.toolName } : {}),
        label: event.payload.label,
        status: "started",
      };
    } else {
      list.push({
        toolCallId: event.payload.toolCallId,
        ...(event.payload.toolName ? { toolName: event.payload.toolName } : {}),
        label: event.payload.label,
        status: "started",
        order: seq,
      });
    }
    turn.toolProgress = list;
    turn.markModified("toolProgress");
  } else if (event.type === "tool.finished") {
    const list = turn.toolProgress ? [...turn.toolProgress] : [];
    const idx = list.findIndex(
      (t) => t.toolCallId === event.payload.toolCallId,
    );
    if (idx >= 0) {
      list[idx] = {
        ...list[idx],
        ...(event.payload.toolName ? { toolName: event.payload.toolName } : {}),
        status: event.payload.status,
        ...(event.payload.summary ? { summary: event.payload.summary } : {}),
      };
    } else {
      list.push({
        toolCallId: event.payload.toolCallId,
        ...(event.payload.toolName ? { toolName: event.payload.toolName } : {}),
        label: "Đang xử lý tác vụ",
        status: event.payload.status,
        ...(event.payload.summary ? { summary: event.payload.summary } : {}),
        order: seq,
      });
    }
    turn.toolProgress = list;
    turn.markModified("toolProgress");
  } else if (event.type === "activity.recorded") {
    turn.activities = deduplicateActivities([
      ...(turn.activities ?? []),
      event.payload.activity,
    ]);
  } else if (event.type === "turn.stopping") {
    turn.status = "stopping";
    turn.stopRequestedAt = new Date();
    turn.stopReason = event.payload.reason;
  }
}

export function boundedTerminalPayload(
  payload: Extract<ChatEventInput, { type: "turn.finished" }>["payload"],
  turnId: string,
): Extract<ChatEventInput, { type: "turn.finished" }>["payload"] {
  if (
    !payload.resultRef &&
    Buffer.byteLength(JSON.stringify(payload), "utf8") <= limits.maxPayloadBytes
  )
    return payload;
  const response = truncateUtf8(
    payload.result.response ?? payload.result.data ?? "",
    2048,
  );
  const compact = {
    status: payload.status,
    ...(payload.terminalReason
      ? { terminalReason: truncateUtf8(payload.terminalReason, 512) }
      : {}),
    result: {
      turnId,
      conversationId: payload.result.conversationId,
      status: payload.status,
      response,
      data: response,
      ...(payload.result.suggestedReplies
        ? { suggestedReplies: payload.result.suggestedReplies }
        : {}),
    },
    resultRef: payload.resultRef ?? { turnId },
  };
  if (
    Buffer.byteLength(JSON.stringify(compact), "utf8") > limits.maxPayloadBytes
  )
    throw new AppError(AI_ERROR.CHAT_OUTPUT_LIMIT);
  return compact;
}

export const chatStreamRepository = {
  _resetPushDedupForTest() {
    dispatchedPushTurns.clear();
  },
  toSnapshot,

  async assertSubscriberSession(
    userId: string,
    conversationId: string,
    turnId: string,
    sessionVersion: number,
  ): Promise<void> {
    const turn = await ChatTurn.findOne(
      { _id: turnId, userId, conversationId },
      { sessionVersion: 1 },
    ).lean();
    if (!turn) throw new AppError(AI_ERROR.TURN_NOT_FOUND);
    if ((turn.sessionVersion ?? 0) !== sessionVersion) {
      throw new AppError(AUTH_ERROR.SESSION_REVOKED);
    }
    await assertCurrentSession(userId, sessionVersion);
  },

  async snapshotEventSeq(
    userId: string,
    conversationId: string,
    turnId: string,
  ): Promise<number> {
    await ChatTurn.init();
    const turn = await ChatTurn.findOne(
      { _id: turnId, userId, conversationId },
      { lastEventSeq: 1 },
    ).lean();
    if (!turn) {
      throw new AppError(AI_ERROR.TURN_NOT_FOUND);
    }
    return turn.lastEventSeq ?? 0;
  },

  async getSnapshot(
    userId: string,
    conversationId: string,
    turnId: string,
  ): Promise<TurnSnapshot> {
    await ChatTurn.init();
    const turn = await ChatTurn.findOne({
      _id: turnId,
      userId,
      conversationId,
    }).lean();

    if (!turn) {
      throw new AppError(AI_ERROR.TURN_NOT_FOUND);
    }

    const baseSnapshot = toSnapshot(turn as unknown as IChatTurn);
    const contextualLocations = collectContextualLocationsFromTurns([
      turn as unknown as IChatTurn,
    ]);
    const contextualResolutions =
      contextualLocations.length > 0
        ? await contextualActionService.resolutions(userId, contextualLocations)
        : new Map();
    if (turn.reply != null) {
      const proposals = await taskProposalStore.findByUserAndTurn(
        String(turn.userId),
        turnId,
      );
      const proposalsById = new Map(
        proposals.map((p) => [p.proposalId, toProposalView(p)]),
      );
      const presented = replyPresentationService.forTurn(
        turn as unknown as IChatTurn,
        proposalsById,
        contextualResolutions,
      );
      if (presented.reply) {
        baseSnapshot.reply = presented.reply;
      }
      if (baseSnapshot.result) {
        const publishedSuggestions = publicSuggestedReplies(
          turn as unknown as IChatTurn,
          presented,
        );
        const text =
          turn.status === "cancelled" &&
          turn.partialResponse?.trim() === presented.text
            ? turn.partialResponse
            : presented.text;
        const cleanResult: PublicChatResult = {
          turnId: baseSnapshot.result.turnId ?? turn._id,
          conversationId:
            baseSnapshot.result.conversationId ?? turn.conversationId,
          requestId: baseSnapshot.result.requestId ?? turn.requestId,
          status: baseSnapshot.result.status,
          mode: baseSnapshot.result.mode ?? turn.mode ?? "auto",
          data: text,
          response: text,
          ...(baseSnapshot.result.interaction
            ? { interaction: baseSnapshot.result.interaction }
            : {}),
          activities: baseSnapshot.result.activities ?? turn.activities ?? [],
          skillDraftRef: baseSnapshot.result.skillDraftRef,
          ...(baseSnapshot.result.skillDraft
            ? { skillDraft: baseSnapshot.result.skillDraft }
            : {}),
          skillsRead: baseSnapshot.result.skillsRead ?? turn.skillsRead ?? [],
          ...(baseSnapshot.result.terminalReason
            ? {
                terminalReason: sanitizeTerminalReason(
                  baseSnapshot.result.terminalReason,
                ),
              }
            : {}),
          ...(presented.reply ? { reply: presented.reply } : {}),
          ...(publishedSuggestions
            ? { suggestedReplies: publishedSuggestions }
            : {}),
        };
        baseSnapshot.result = cleanResult;
      }
    } else if (contextualLocations.length > 0 && baseSnapshot.result) {
      const presented = replyPresentationService.forTurn(
        turn as unknown as IChatTurn,
        new Map(),
        contextualResolutions,
      );
      baseSnapshot.result = {
        ...baseSnapshot.result,
        data: presented.text,
        response: presented.text,
        ...(presented.surface ? { surface: presented.surface } : {}),
        ...(presented.actionBindings
          ? { actionBindings: presented.actionBindings }
          : {}),
        ...(presented.companionText
          ? { companionText: presented.companionText }
          : {}),
      };
    }
    // Canonical blocks and cursor must come from the same database read.
    // Every live event is already durable; overlaying a later bus cursor can skip a transfer.
    await presentDrafts(userId, [baseSnapshot.result]);
    return baseSnapshot;
  },

  async readEvents(
    userId: string,
    conversationId: string,
    turnId: string,
    after: number,
    limit = 100,
  ): Promise<ChatStreamEvent[]> {
    await ChatTurnEvent.init();
    const turn = await ChatTurn.findOne(
      { _id: turnId, userId, conversationId },
      { _id: 1, lastEventSeq: 1 },
    ).lean();

    if (!turn) {
      throw new AppError(AI_ERROR.TURN_NOT_FOUND);
    }

    const liveEvents = chatStreamBus.getLiveEvents(turnId, after, limit);
    // A transaction can commit before its notification reaches the bus.
    // Read the durable events when the in-memory cursor is behind MongoDB.
    if (liveEvents !== null && after >= 0) {
      const live = chatStreamBus.getLiveSnapshot(turnId);
      if (live && live.lastEventSeq >= (turn.lastEventSeq ?? 0)) {
        if (after > live.lastEventSeq)
          throw new AppError(AI_ERROR.CHAT_CURSOR_INVALID);
        return liveEvents;
      }
    }

    if (
      after < 0 ||
      (turn.lastEventSeq !== undefined && after > turn.lastEventSeq)
    ) {
      throw new AppError(AI_ERROR.CHAT_CURSOR_INVALID);
    }

    const events = await ChatTurnEvent.find({
      turnId,
      seq: { $gt: after },
    })
      .sort({ seq: 1 })
      .limit(limit)
      .lean();

    return events.map((e) => ({
      id: String(e.seq),
      event: e.type,
      data: {
        version: 1,
        turnId: e.turnId,
        seq: e.seq,
        occurredAt: (e.createdAt ?? new Date()).toISOString(),
        payload: e.payload,
      },
    }));
  },

  async appendBatch(
    turnId: string,
    executionToken: string,
    events: readonly ChatEventInput[],
    options?: {
      reply?: StoredReply;
      replyEmissions?: Record<string, string>;
      replyRevision?: number;
      replyTransfers?: Record<string, ReplyTransferRecord>;
      replyUpdateReceipts?: Record<
        string,
        import("../../types/IReplyBlock.js").ReplyUpdateReceipt
      >;
    },
  ): Promise<ChatStreamEvent[]> {
    if (events.length === 0 && !options) {
      return [];
    }

    for (const ev of events) {
      const payloadBytes = Buffer.byteLength(
        JSON.stringify(ev.payload ?? {}),
        "utf8",
      );
      if (payloadBytes > limits.maxPayloadBytes) {
        throw new AppError(AI_ERROR.CHAT_OUTPUT_LIMIT);
      }
    }

    const committedEvents = await mongoose.connection.transaction(
      async (session) => {
        const turn = await ChatTurn.findOne({
          _id: turnId,
          executionToken,
          status: { $in: ["processing", "stopping"] },
          expiresAt: { $gt: new Date() },
        }).session(session);

        if (!turn) {
          throw new AppError(AI_ERROR.PROVIDER_TIMEOUT);
        }
        await assertCurrentSession(
          String(turn.userId),
          turn.sessionVersion ?? 0,
        );

        const transferBytes = events.reduce(
          (total, event) =>
            total +
            (event.type === "reply.part" ||
            event.type === "reply.block.committed"
              ? Buffer.byteLength(JSON.stringify(event.payload), "utf8")
              : 0),
          0,
        );
        if ((turn.replyTransferBytes ?? 0) + transferBytes > 4 * 1024 * 1024)
          throw new AppError(AI_ERROR.CHAT_OUTPUT_LIMIT);
        turn.replyTransferBytes =
          (turn.replyTransferBytes ?? 0) + transferBytes;
        const currentSeq = turn.lastEventSeq ?? 0;
        if (currentSeq + events.length >= limits.maxEventCount) {
          throw new AppError(AI_ERROR.CHAT_OUTPUT_LIMIT);
        }

        const docsToInsert: Array<{
          turnId: string;
          userId: mongoose.Types.ObjectId;
          conversationId: string;
          seq: number;
          type: ChatEventInput["type"];
          payload: ChatEventInput["payload"];
          createdAt: Date;
        }> = [];
        const baseNow = Date.now();

        for (let i = 0; i < events.length; i++) {
          const seq = currentSeq + 1 + i;
          const ev = events[i];
          applyEventToTurn(
            turn as unknown as mongoose.Document & IChatTurn,
            ev,
            seq,
          );
          docsToInsert.push({
            turnId,
            userId: turn.userId,
            conversationId: turn.conversationId,
            seq,
            type: ev.type,
            payload: ev.payload,
            createdAt: new Date(baseNow + i),
          });
        }

        if (options?.reply !== undefined) {
          turn.reply = options.reply;
          turn.markModified("reply");
        }
        if (options?.replyEmissions !== undefined) {
          turn.replyEmissions = options.replyEmissions;
          turn.markModified("replyEmissions");
        }
        if (options?.replyRevision !== undefined) {
          turn.replyRevision = options.replyRevision;
        }
        if (options?.replyUpdateReceipts !== undefined) {
          turn.replyUpdateReceipts = options.replyUpdateReceipts;
          turn.markModified("replyUpdateReceipts");
        }
        if (options?.replyTransfers !== undefined) {
          turn.replyTransfers = {
            ...(turn.replyTransfers ?? {}),
            ...options.replyTransfers,
          };
          turn.markModified("replyTransfers");
        }

        if (events.length > 0) {
          turn.lastEventSeq = currentSeq + events.length;
        }
        await turn.save({ session });

        if (docsToInsert.length === 0) {
          return [];
        }

        const createdDocs = await ChatTurnEvent.insertMany(docsToInsert, {
          session,
        });

        return createdDocs.map((doc, idx) => ({
          id: String(doc.seq),
          event: events[idx].type,
          data: {
            version: 1 as const,
            turnId,
            seq: doc.seq,
            occurredAt: (doc.createdAt ?? new Date()).toISOString(),
            payload: events[idx].payload,
          },
        })) as ChatStreamEvent[];
      },
    );

    if (committedEvents.length > 0) {
      chatStreamBus.publishCommitted(turnId, committedEvents);
    }

    return committedEvents;
  },

  async append(
    turnId: string,
    executionToken: string,
    event: ChatEventInput,
  ): Promise<ChatStreamEvent> {
    const [streamEvent] = await this.appendBatch(turnId, executionToken, [
      event,
    ]);
    return streamEvent;
  },

  async requestStop(
    userId: string,
    conversationId: string,
    turnId: string,
    reason: "user" | "deadline",
  ): Promise<TurnSnapshot> {
    const { snapshot, stopEvent } = await mongoose.connection.transaction(
      async (session) => {
        const turn = await ChatTurn.findOne({
          _id: turnId,
          userId,
          conversationId,
        }).session(session);

        if (!turn) {
          throw new AppError(AI_ERROR.TURN_NOT_FOUND);
        }

        const terminalStatuses = [
          "completed",
          "failed",
          "cancelled",
          "timed_out",
          "interrupted",
        ];
        if (
          terminalStatuses.includes(turn.status) ||
          turn.status === "stopping"
        ) {
          return {
            snapshot: toSnapshot(turn as unknown as IChatTurn),
            stopEvent: undefined,
          };
        }

        turn.status = "stopping";
        turn.stopRequestedAt = new Date();
        turn.stopReason = reason;

        const nextSeq = (turn.lastEventSeq ?? 0) + 1;
        if (nextSeq >= limits.maxEventCount) {
          // Persist stop state without consuming the reserved terminal event slot.
          await turn.save({ session });
          return {
            snapshot: toSnapshot(turn as unknown as IChatTurn),
            stopEvent: undefined,
          };
        }
        turn.lastEventSeq = nextSeq;
        await turn.save({ session });

        const [createdStop] = await ChatTurnEvent.create(
          [
            {
              turnId,
              userId: turn.userId,
              conversationId: turn.conversationId,
              seq: nextSeq,
              type: "turn.stopping",
              payload: { reason },
              createdAt: new Date(),
            },
          ],
          { session },
        );

        const committedStopEvent: ChatStreamEvent = {
          id: String(nextSeq),
          event: "turn.stopping",
          data: {
            version: 1,
            turnId,
            seq: nextSeq,
            occurredAt: (createdStop.createdAt ?? new Date()).toISOString(),
            payload: { reason },
          },
        };

        return {
          snapshot: toSnapshot(turn as unknown as IChatTurn),
          stopEvent: committedStopEvent,
        };
      },
    );

    if (stopEvent) {
      chatStreamBus.publishCommitted(turnId, stopEvent);
    }

    return snapshot;
  },

  async postFinishNotification(
    turnId: string,
    _outcome: TurnOutcome,
    snapshot: TurnSnapshot,
  ): Promise<void> {
    if (chatStreamBus.hasLiveTurn(turnId)) {
      const committed = await ChatTurnEvent.findOne({
        turnId,
        type: "turn.finished",
      })
        .sort({ seq: -1 })
        .lean();
      if (committed) {
        chatStreamBus.publishCommitted(turnId, {
          id: String(committed.seq),
          event: committed.type,
          data: {
            version: 1,
            turnId,
            seq: committed.seq,
            occurredAt: committed.createdAt.toISOString(),
            payload: committed.payload,
          },
        });
        chatStreamBus.scheduleCleanup(turnId, 60_000);
      }
    } else {
      chatStreamBus.publish(turnId);
    }
    if (
      snapshot.status === "completed" &&
      getWebPushConfig().supported &&
      trackCompletedPushTurn(turnId)
    ) {
      void dispatchAgentReplyPush(snapshot.conversationId);
    }
  },

  async interruptRevokedRun(
    turnId: string,
    executionToken: string,
  ): Promise<void> {
    await mongoose.connection.transaction(async (session) => {
      const turn = await ChatTurn.findOne({
        _id: turnId,
        executionToken,
        status: { $in: ["processing", "stopping"] },
      }).session(session);
      if (!turn) return;

      if (Array.isArray(turn.toolProgress)) {
        turn.toolProgress = turn.toolProgress.map((tp) =>
          tp.status === "started" ? { ...tp, status: "unknown" } : tp,
        );
      }
      const terminalStatus = "interrupted";
      const terminalReason = "session_revoked";
      turn.status = terminalStatus;
      turn.terminalReason = terminalReason;
      turn.response = turn.partialResponse || "";
      turn.finishedAt = new Date();
      turn.suggestedReplies = null;

      const nextSeq = (turn.lastEventSeq ?? 0) + 1;
      turn.lastEventSeq = nextSeq;
      await turn.save({ session });

      await ChatTurnEvent.create(
        [
          {
            turnId: turn._id,
            userId: turn.userId,
            conversationId: turn.conversationId,
            seq: nextSeq,
            type: "turn.finished",
            payload: {
              status: terminalStatus,
              terminalReason,
              result: {
                turnId: turn._id,
                conversationId: turn.conversationId,
                status: terminalStatus,
                mode: turn.mode ?? "auto",
                response: turn.response,
                terminalReason,
              },
            },
            createdAt: new Date(),
          },
        ],
        { session },
      );

      await ChatRunSlot.deleteMany({ turnId: turn._id }, { session });
      await Conversation.updateOne(
        { _id: turn.conversationId, activeTurn: turn._id },
        { $set: { activeTurn: null, busyUntil: null } },
        { session },
      );
    });
  },

  async finish(
    turnId: string,
    executionToken: string,
    outcome: TurnOutcome,
  ): Promise<TurnSnapshot> {
    let transitioned = false;
    let publication: SuggestionPublication | undefined;
    const snapshot = await mongoose.connection.transaction(async (session) => {
      publication = undefined;
      const prev = await ChatTurn.findById(turnId)
        .select("status")
        .session(session)
        .lean();
      const terminalStatuses = [
        "completed",
        "failed",
        "cancelled",
        "timed_out",
        "interrupted",
      ];
      transitioned = Boolean(prev && !terminalStatuses.includes(prev.status));
      return this.finishInSession(
        turnId,
        executionToken,
        outcome,
        session,
        (decision) => {
          publication = decision;
        },
      );
    });
    if (transitioned) {
      if (publication) recordSuggestionPublication(publication);
      await this.postFinishNotification(turnId, outcome, snapshot);
    }
    return snapshot;
  },

  async finishInSession(
    turnId: string,
    executionToken: string,
    outcome: TurnOutcome,
    session: mongoose.ClientSession,
    onSuggestionPublication?: (decision: SuggestionPublication) => void,
  ): Promise<TurnSnapshot> {
    const turn = await ChatTurn.findOne({ _id: turnId }).session(session);
    if (!turn) {
      throw new AppError(AI_ERROR.TURN_NOT_FOUND);
    }

    const terminalStatuses = [
      "completed",
      "failed",
      "cancelled",
      "timed_out",
      "interrupted",
    ];
    if (terminalStatuses.includes(turn.status)) {
      return toSnapshot(turn.toObject() as unknown as IChatTurn);
    }

    if (turn.executionToken !== executionToken) {
      throw new AppError(AI_ERROR.PROVIDER_TIMEOUT);
    }
    await assertCurrentSession(String(turn.userId), turn.sessionVersion ?? 0);

    // Stop/deadline wins over a completion that has not committed yet.
    if (
      outcome.status === "completed" &&
      (turn.status === "stopping" ||
        (turn.deadlineAt && turn.deadlineAt.getTime() <= Date.now()))
    ) {
      const status =
        turn.stopReason === "deadline" ||
        (turn.deadlineAt && turn.deadlineAt.getTime() <= Date.now())
          ? "timed_out"
          : "cancelled";
      outcome = {
        status,
        terminalReason:
          status === "timed_out" ? "deadline_exceeded" : "user_cancelled",
        result: {
          conversationId: turn.conversationId,
          status,
          response: turn.partialResponse || "",
        },
      };
    }
    if (outcome.reply !== undefined) turn.reply = outcome.reply;
    if (outcome.replyEmissions !== undefined) {
      turn.replyEmissions = outcome.replyEmissions;
    }

    const finalPartial = turn.partialResponse || "";
    const finalToolProgress = turn.toolProgress || [];
    const finalReasoningBlocks = turn.reasoningBlocks || [];
    const finalLastSeq = turn.lastEventSeq ?? 0;

    let presentedReply:
      ReturnType<typeof replyPresentationService.forTurn> | undefined;
    if (turn.reply != null) {
      const proposals = await taskProposalStore.findByUserAndTurn(
        String(turn.userId),
        turnId,
        session,
      );
      const proposalsById = new Map(
        proposals.map((p) => [p.proposalId, toProposalView(p)]),
      );
      presentedReply = replyPresentationService.forTurn(
        turn as unknown as IChatTurn,
        proposalsById,
        new Map(),
      );
    }

    // A cancelled text stream can end in significant whitespace. Keep the
    // acknowledged prefix if presentation only stripped its outer spaces.
    const cancelledPrefix =
      outcome.status === "cancelled" &&
      finalPartial &&
      presentedReply?.text === finalPartial.trim()
        ? finalPartial
        : undefined;
    const persistedResponse =
      cancelledPrefix ??
      (presentedReply
        ? presentedReply.text || finalPartial
        : outcome.result.companionText ||
          outcome.result.response ||
          finalPartial);
    const publicResponse =
      cancelledPrefix ??
      (presentedReply
        ? presentedReply.text || persistedResponse
        : outcome.result.response || persistedResponse);

    const sanitizedReason = sanitizeTerminalReason(outcome.terminalReason);
    turn.status = outcome.status;
    turn.terminalReason = sanitizedReason;
    turn.response = persistedResponse;
    turn.partialResponse = persistedResponse;
    if (finalToolProgress.length > 0) {
      turn.toolProgress = finalToolProgress;
    }
    if (finalReasoningBlocks.length > 0) {
      turn.reasoningBlocks = finalReasoningBlocks;
    }
    turn.finishedAt = new Date();
    if (outcome.interaction)
      turn.interactions = [...turn.interactions, outcome.interaction];
    if (outcome.uiSurface !== undefined) turn.uiSurface = outcome.uiSurface;
    if (outcome.proposalId) turn.proposalId = outcome.proposalId;

    const publication = suggestedReplyPublication(
      {
        ...(turn.toObject() as IChatTurn),
        suggestedReplies:
          outcome.status !== "completed"
            ? (outcome.suggestedReplies ?? turn.suggestedReplies)
            : outcome.suggestedReplies !== undefined
              ? outcome.suggestedReplies
              : turn.suggestedReplies,
      },
      presentedReply,
    );
    const publishedSuggestions = publication.suggestedReplies;
    turn.suggestedReplies = publishedSuggestions ?? null;

    const { suggestedReplies: _staleOutcomeSuggestions, ...restOutcomeResult } =
      outcome.result;
    const canonicalResult: PublicChatResult = presentedReply
      ? {
          turnId,
          conversationId: turn.conversationId,
          requestId: turn.requestId,
          status: outcome.status,
          mode: turn.mode ?? "auto",
          data: publicResponse,
          response: publicResponse,
          ...(outcome.result.interaction
            ? { interaction: outcome.result.interaction }
            : {}),
          activities: outcome.result.activities ?? turn.activities ?? [],
          ...(outcome.result.skillDraft
            ? { skillDraft: outcome.result.skillDraft }
            : {}),
          skillsRead: outcome.result.skillsRead ?? turn.skillsRead ?? [],
          ...(publishedSuggestions
            ? { suggestedReplies: publishedSuggestions }
            : {}),
          ...(sanitizedReason ? { terminalReason: sanitizedReason } : {}),
        }
      : {
          ...restOutcomeResult,
          requestId: turn.requestId,
          turnId,
          status: outcome.status,
          data: publicResponse,
          response: publicResponse,
          ...(outcome.result.companionText
            ? { companionText: outcome.result.companionText }
            : {}),
          activities: outcome.result.activities ?? turn.activities ?? [],
          skillsRead: outcome.result.skillsRead ?? turn.skillsRead ?? [],
          ...(publishedSuggestions
            ? { suggestedReplies: publishedSuggestions }
            : {}),
          ...(sanitizedReason ? { terminalReason: sanitizedReason } : {}),
        };
    if (canonicalResult.skillDraft) {
      const proposal = canonicalResult.skillDraft;
      delete canonicalResult.skillDraft;
      if (
        outcome.status === "completed" &&
        !outcome.interaction &&
        !outcome.result.interaction
      ) {
        canonicalResult.skillDraftRef = await finishDraft(
          String(turn.userId),
          turn.pageContext,
          proposal,
          turnId,
          session,
        );
      }
    }
    turn.finalResult = canonicalResult;

    if (!presentedReply && outcome.result.uiSurface !== undefined) {
      turn.uiSurface = outcome.result.uiSurface;
    }
    if (outcome.result.activities) {
      turn.activities = deduplicateActivities(outcome.result.activities);
    }
    if (outcome.result.skillsRead) {
      turn.skillsRead = outcome.result.skillsRead;
    }
    if (outcome.status === "interrupted" && Array.isArray(turn.toolProgress)) {
      turn.toolProgress = turn.toolProgress.map((tp) =>
        tp.status === "started" ? { ...tp, status: "unknown" } : tp,
      );
    }

    let finishPayload: {
      status: TurnOutcome["status"];
      terminalReason?: string;
      result: PublicChatResult;
      resultRef?: import("../../types/IReplyBlock.js").TerminalResultRef;
    } = presentedReply?.reply
      ? terminalReplyNotification(
          {
            _id: turnId,
            conversationId: turn.conversationId,
            requestId: turn.requestId,
            mode: turn.mode ?? "auto",
            status: outcome.status,
            terminalReason: sanitizedReason,
          },
          presentedReply.reply,
        )
      : {
          status: outcome.status,
          ...(sanitizedReason ? { terminalReason: sanitizedReason } : {}),
          result: canonicalResult,
        };
    if (presentedReply?.reply) {
      finishPayload.result.activities = canonicalResult.activities;
      finishPayload.result.skillsRead = canonicalResult.skillsRead;
      if (canonicalResult.skillDraftRef)
        finishPayload.result.skillDraftRef = canonicalResult.skillDraftRef;
      if (canonicalResult.skillDraft)
        finishPayload.result.skillDraft = canonicalResult.skillDraft;
      if (canonicalResult.interaction) {
        finishPayload.result.interaction = canonicalResult.interaction;
      }
      if (publishedSuggestions) {
        finishPayload.result.suggestedReplies = publishedSuggestions;
      }
    }
    finishPayload = boundedTerminalPayload(finishPayload, turnId);
    turn.finalResult = {
      ...canonicalResult,
      ...(finishPayload.resultRef
        ? { resultRef: finishPayload.resultRef }
        : {}),
    };

    const nextSeq = finalLastSeq + 1;
    turn.lastEventSeq = nextSeq;
    await turn.save({ session });

    await ChatTurnEvent.create(
      [
        {
          turnId,
          userId: turn.userId,
          conversationId: turn.conversationId,
          seq: nextSeq,
          type: "turn.finished",
          payload: finishPayload,
          createdAt: new Date(),
        },
      ],
      { session },
    );

    await ChatRunSlot.deleteOne({ turnId, executionToken }, { session });
    await Conversation.updateOne(
      { _id: turn.conversationId, activeTurn: turnId },
      { $set: { activeTurn: null, busyUntil: null } },
      { session },
    );

    onSuggestionPublication?.(publication);
    return toSnapshot(turn.toObject() as unknown as IChatTurn);
  },
};

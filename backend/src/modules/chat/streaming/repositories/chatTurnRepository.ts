import { pinDraft, readCatalogHead } from "../../../skills/index.js";
import {
  pageContextOf,
  type PageContext,
} from "../../validations/pageContext.js";
import { createAgentTimeContext } from "../../utils/agentTimeContext.js";
import type { AttachmentView } from "../../../attachments/index.js";
import mongoose from "mongoose";
import { createHash, randomUUID } from "node:crypto";
import Conversation, {
  type ConversationContextSummary,
} from "../../conversations/models/conversation.model.js";
import ChatTurn from "../models/ChatTurn.js";
import ChatRunSlot from "../models/ChatRunSlot.js";
import ChatTurnEvent from "../models/ChatTurnEvent.js";
import type {
  DeveloperSkillUse,
  InteractionSelection,
  SkillReadMetadata,
} from "../../types/IChatTurn.js";
import type { SuggestedReplies } from "../../types/ISuggestedReplies.js";
import {
  suggestedReplyPublication,
  recordSuggestionPublication,
} from "../../agent/services/agentSuggestedReplyService.js";
import type { AgentInteraction, AgentMode } from "../../types/IAgent.js";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import { AppError } from "../../../../shared/errors/AppError.js";
import { completeMenuMessages } from "../../utils/agentMessages.js";
import { AI_ERROR } from "../../../../shared/errors/definitions/aiErrors.js";
import { deduplicateActivities } from "../../utils/agentActivity.js";
import type { AgentActivity } from "../../types/IAgentActivity.js";
import {
  TASK_PROPOSAL_ERROR,
  isTaskProposalsEnabled,
  taskProposalStore,
  type ITaskProposal,
  type ProposalItem,
  type ProposalIntent,
  type ProposalResolution,
  type StoredUiSurface,
} from "../../../a2ui/index.js";
import type { StoredReply } from "../../types/IReplyBlock.js";
import { resolveReplyControls } from "../../../../shared/libs/replyControlPort.js";

const turnId = (userId: string, requestId: string) =>
  createHash("sha256").update(`${userId}:${requestId}`).digest("hex");

async function captureSkillGeneration(): Promise<number | undefined> {
  return process.env.SYSTEM_SKILLS_CATALOG_ENABLED === "true"
    ? readCatalogHead()
    : undefined;
}

const selectionKey = (s?: InteractionSelection) =>
  JSON.stringify([
    s?.interactionId ?? null,
    s?.optionId ?? null,
    s?.customAnswer ?? null,
    s?.cancel ?? false,
  ]);
const HISTORY_PAGE_SIZE = 200;

const liveConversationCasFilter = (
  userId: string,
  conversationId: string,
  turnId: string,
  now: Date,
  expectedCursor: number,
) => ({
  _id: conversationId,
  userId,
  activeTurn: turnId,
  busyUntil: { $gt: now },
  ...(expectedCursor > 0
    ? { "contextSummary.upToSequence": expectedCursor }
    : {
        $or: [{ contextSummary: { $exists: false } }, { contextSummary: null }],
      }),
});

const clearCoveredSummary = async (
  conversation: {
    _id: string;
    userId: mongoose.Types.ObjectId;
    contextSummary?: ConversationContextSummary | null;
  } | null,
  sequence: number,
  session: mongoose.ClientSession,
) => {
  if (
    !conversation?.contextSummary ||
    conversation.contextSummary.upToSequence < sequence
  )
    return;
  await Conversation.updateOne(
    {
      _id: conversation._id,
      userId: conversation.userId,
      "contextSummary.upToSequence": { $gte: sequence },
    },
    { $set: { contextSummary: null } },
    { session },
  );
};

const liveTurnFence = async (
  userId: string,
  conversationId: string,
  turnId: string,
  executionToken: string,
  session: mongoose.ClientSession,
) => {
  const now = new Date();
  const turn = await ChatTurn.findOne({
    _id: turnId,
    userId,
    conversationId,
    status: "processing",
    executionToken,
    expiresAt: { $gt: now },
  })
    .select({ _id: 1, sequence: 1 })
    .session(session);
  return turn ? { turn, now } : null;
};

const pendingMenuQuery = (userId: string, conversationId: string) =>
  ChatTurn.findOne({
    userId,
    conversationId,
    status: { $in: ["completed", "awaiting_user"] },
    "interactions.status": "pending",
  }).sort({ sequence: -1 });

export const chatTurnRepository = {
  pendingMenu: (userId: string, conversationId: string) =>
    pendingMenuQuery(userId, conversationId).lean(),
  turns: (
    userId: string,
    conversationId: string,
    before = Number.MAX_SAFE_INTEGER,
    limit = 50,
  ) =>
    ChatTurn.find({ userId, conversationId, sequence: { $lt: before } })
      .sort({ sequence: -1 })
      .limit(limit)
      .lean(),
  historyPage: (
    userId: string,
    conversationId: string,
    after: number,
    before: number,
  ) =>
    ChatTurn.find({
      userId,
      conversationId,
      sequence: { $gt: after, $lt: before },
    })
      .select(
        "_id conversationId userId sequence status userInput response messages attachments proposalId proposalResolution contextProjectId",
      )
      .sort({ sequence: 1 })
      .limit(HISTORY_PAGE_SIZE)
      .lean(),
  async readContextSummary(
    userId: string,
    conversationId: string,
  ): Promise<ConversationContextSummary | null> {
    const conversation = await Conversation.findOne({
      _id: conversationId,
      userId,
    })
      .select("+contextSummary")
      .lean();
    return conversation?.contextSummary ?? null;
  },
  async clearStaleContextSummary(
    userId: string,
    conversationId: string,
    turnId: string,
    executionToken: string,
    expectedCursor: number,
  ): Promise<boolean> {
    return mongoose.connection.transaction(async (session) => {
      const fence = await liveTurnFence(
        userId,
        conversationId,
        turnId,
        executionToken,
        session,
      );
      if (!fence || expectedCursor < fence.turn.sequence) return false;
      const result = await Conversation.updateOne(
        liveConversationCasFilter(
          userId,
          conversationId,
          turnId,
          fence.now,
          expectedCursor,
        ),
        { $set: { contextSummary: null } },
        { session },
      );
      return result.matchedCount === 1;
    });
  },
  async saveContextSummary(
    userId: string,
    conversationId: string,
    turnId: string,
    executionToken: string,
    expectedCursor: number,
    next: ConversationContextSummary,
  ): Promise<boolean> {
    return mongoose.connection.transaction(async (session) => {
      const fence = await liveTurnFence(
        userId,
        conversationId,
        turnId,
        executionToken,
        session,
      );
      if (!fence) return false;
      if (
        next.upToSequence <= expectedCursor ||
        next.upToSequence >= fence.turn.sequence
      )
        return false;
      const summary = {
        ...next,
        updatedAt: next.updatedAt ?? fence.now,
      };
      const result = await Conversation.updateOne(
        liveConversationCasFilter(
          userId,
          conversationId,
          turnId,
          fence.now,
          expectedCursor,
        ),
        { $set: { contextSummary: summary } },
        { session },
      );
      return result.matchedCount === 1;
    });
  },
  active: (
    userId: string,
    conversationId: string,
    id: string | null | undefined,
  ) =>
    id
      ? ChatTurn.findOne({ _id: id, userId, conversationId }).lean()
      : Promise.resolve(null),
  findByProposal: (
    userId: string,
    conversationId: string,
    proposalId: string,
  ) => ChatTurn.findOne({ userId, conversationId, proposalId }).lean(),
  async claim(
    userId: string,
    conversationId: string,
    requestId: string,
    userInput: string,
    mode: AgentMode = "auto",
    intent?: ProposalIntent,
    selection?: InteractionSelection,
    resolveSelection: (
      pending?: AgentInteraction,
    ) => AgentInteraction | undefined = () => undefined,
    attachmentIds: string[] = [],
    bindAttachments: (
      session: mongoose.ClientSession,
    ) => Promise<AttachmentView[]> = async () => [],
    timeZone?: string,
    continuation?: {
      session: mongoose.ClientSession;
      resolution: ProposalResolution;
    },
    pageContext?: PageContext,
    opening?: { session: mongoose.ClientSession; locale: "en" | "vi" },
    sessionVersion = 0,
  ) {
    await Promise.all([
      ChatTurn.init(),
      ChatRunSlot.init(),
      ChatTurnEvent.init(),
    ]);
    const id = turnId(userId, requestId);
    // Retry a duplicate-key race after the winning transaction commits.
    const claimInSession = async (session: mongoose.ClientSession) => {
      const fingerprint = createHash("sha256")
        .update(JSON.stringify(pageContext ?? null))
        .digest("hex");
      const previous = await ChatTurn.findById(id).session(session);
      if (previous) {
        if (
          previous.conversationId !== conversationId ||
          previous.userInput !== userInput ||
          (previous.contextFingerprint
            ? previous.contextFingerprint !== fingerprint
            : JSON.stringify(pageContextOf(previous)) !==
              JSON.stringify(pageContext)) ||
          (previous.mode ?? "auto") !== mode ||
          (previous.requestIntent === undefined
            ? previous.intent
            : (previous.requestIntent ?? undefined)) !== intent ||
          selectionKey(previous.selection) !== selectionKey(selection) ||
          JSON.stringify(
            (previous.attachments ?? []).map((file) => file.id),
          ) !== JSON.stringify(attachmentIds)
        ) {
          throw new AppError(AI_ERROR.CHAT_REQUEST_CONFLICT);
        }
        return { turn: previous, claimed: false };
      }
      const pendingTurn = continuation
        ? null
        : await pendingMenuQuery(userId, conversationId).session(session);
      // Compatibility for menus saved by the previous pause/resume implementation.
      if (pendingTurn?.status === "awaiting_user") {
        await Conversation.updateOne(
          {
            _id: conversationId,
            userId,
            activeTurn: pendingTurn._id,
            busyUntil: null,
          },
          { $set: { activeTurn: null, busyUntil: null } },
          { session },
        );
      }
      const effectiveIntent: ProposalIntent | undefined =
        selection && pendingTurn?.intent === "task_proposal"
          ? "task_proposal"
          : intent;
      if (effectiveIntent === "task_proposal" && !isTaskProposalsEnabled())
        throw new AppError(TASK_PROPOSAL_ERROR.DISABLED);

      // Admission control: Maximum 3 active runs per user account
      const userSlots = await ChatRunSlot.find({ userId }).session(session);
      if (userSlots.length > 0) {
        const turnIds = userSlots.map((s) => s.turnId);
        const activeTurns = await ChatTurn.find({
          _id: { $in: turnIds },
          status: { $in: ["processing", "stopping"] },
          expiresAt: { $gt: new Date() },
        })
          .select({ _id: 1 })
          .session(session);
        const activeTurnIds = new Set(activeTurns.map((t) => t._id));
        const staleTurnIds = turnIds.filter((tid) => !activeTurnIds.has(tid));
        if (staleTurnIds.length > 0) {
          await ChatRunSlot.deleteMany(
            { userId, turnId: { $in: staleTurnIds } },
            { session },
          );
        }
      }

      const refreshedSlots = await ChatRunSlot.find({ userId }).session(
        session,
      );
      const occupied = new Set(refreshedSlots.map((s) => s.slot));
      const availableSlot = [0, 1, 2].find((s) => !occupied.has(s));
      if (availableSlot === undefined) {
        throw new AppError(AI_ERROR.CHAT_CONCURRENCY_LIMIT);
      }

      const deadlineAt = new Date(Date.now() + 5 * 60_000);
      const expiresAt = new Date(deadlineAt.getTime() + 30_000);
      const executionToken = randomUUID();

      const conversation = await Conversation.findOneAndUpdate(
        {
          _id: conversationId,
          userId,
          $or: [
            { activeTurn: null },
            { busyUntil: { $type: "date", $lt: new Date() } },
          ],
        },
        {
          $set: {
            activeTurn: id,
            busyUntil: expiresAt,
            ...(!continuation ? { mode, title: userInput.slice(0, 100) } : {}),
          },
          $inc: { sequence: 1 },
        },
        { new: true, session },
      );
      if (!conversation) {
        const exists = await Conversation.exists({
          _id: conversationId,
          userId,
        }).session(session);
        throw new AppError(
          exists ? AI_ERROR.CONVERSATION_BUSY : AI_ERROR.CONVERSATION_NOT_FOUND,
        );
      }
      const pendingInteraction = pendingTurn?.interactions.find(
        (i) => i.status === "pending",
      );
      const selectedInteraction = resolveSelection(pendingInteraction);
      if (pendingTurn && selectedInteraction) {
        pendingTurn.interactions = pendingTurn.interactions.map((item) =>
          item.id === selectedInteraction.id ? selectedInteraction : item,
        );
        if (pendingTurn.status === "awaiting_user") {
          pendingTurn.messages = completeMenuMessages(
            pendingTurn.messages,
            selectedInteraction,
          );
          pendingTurn.response = selectedInteraction.question;
          pendingTurn.status = "completed";
        }
        pendingTurn.markModified("interactions");
        await pendingTurn.save({ session });
      }
      const attachments = await bindAttachments(session);

      await ChatRunSlot.create(
        [
          {
            userId,
            slot: availableSlot,
            turnId: id,
            executionToken,
          },
        ],
        { session },
      );

      await ChatTurnEvent.create(
        [
          {
            turnId: id,
            userId,
            conversationId,
            seq: 1,
            type: "turn.started",
            payload: { deadlineAt: deadlineAt.toISOString() },
            createdAt: new Date(),
          },
        ],
        { session },
      );

      const replyPolicy = await resolveReplyControls(userId);
      const skillGeneration = await captureSkillGeneration();
      const [turn] = await ChatTurn.create(
        [
          {
            _id: id,
            userId,
            conversationId,
            requestId,
            sessionVersion,
            userInput,
            replyPolicy,
            ...(skillGeneration === undefined ? {} : { skillGeneration }),
            contextFingerprint: fingerprint,
            skillOpening:
              pageContext?.kind === "skill" ? opening?.locale : undefined,
            taskOpening:
              pageContext?.kind === "task" ? opening?.locale : undefined,
            pageContext: await pinDraft(userId, pageContext, id, session),
            ...(continuation
              ? { proposalResolution: continuation.resolution }
              : {}),
            selection,
            attachments,
            sequence: conversation.sequence,
            deadlineAt,
            expiresAt,
            lastEventSeq: 1,
            partialResponse: "",
            toolProgress: [],
            status: "processing",
            mode,
            intent: effectiveIntent,
            requestIntent: intent ?? null,
            executionToken,
            messages: continuation
              ? []
              : [{ role: "user", content: userInput }],
            contextProjectId: conversation.contextProjectId ?? null,
            timeContext: createAgentTimeContext(new Date(), timeZone),
          },
        ],
        { session },
      );
      return { turn, claimed: true, selectedInteraction };
    };
    if (opening) return claimInSession(opening.session);
    if (continuation) return claimInSession(continuation.session);
    const attempt = () => mongoose.connection.transaction(claimInSession);
    try {
      return await attempt();
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return attempt();
      throw error;
    }
  },
  async claimRetry(
    userId: string,
    conversationId: string,
    targetTurnId: string,
    requestId: string,
    timeZone?: string,
    sessionVersion = 0,
  ) {
    await Promise.all([
      ChatTurn.init(),
      ChatRunSlot.init(),
      ChatTurnEvent.init(),
    ]);
    const id = turnId(userId, requestId);
    const retryInSession = async (session: mongoose.ClientSession) => {
      const existing = await ChatTurn.findById(id).session(session);
      if (existing) {
        if (existing.conversationId !== conversationId) {
          throw new AppError(AI_ERROR.CHAT_REQUEST_CONFLICT);
        }
        return { turn: existing, claimed: false };
      }

      const target = await ChatTurn.findOne({
        _id: targetTurnId,
        userId,
        conversationId,
      }).session(session);
      if (!target) {
        throw new AppError(AI_ERROR.TURN_NOT_FOUND);
      }

      const newerExists = await ChatTurn.exists({
        userId,
        conversationId,
        sequence: { $gt: target.sequence },
      }).session(session);
      const readonlySkillLoaderTools = new Set([
        "load_skill",
        "read_skill_document",
        "list_skills",
        "read_skill",
      ]);
      const hasToolCalls = (target.messages ?? []).some(
        (msg) =>
          msg.role === "assistant" &&
          Array.isArray(msg.tool_calls) &&
          msg.tool_calls.some(
            (call) =>
              call.type !== "function" ||
              !readonlySkillLoaderTools.has(call.function.name),
          ),
      );
      const isCleanRetryable =
        !newerExists &&
        ["failed", "timed_out", "interrupted"].includes(target.status) &&
        !target.response?.trim() &&
        !target.partialResponse?.trim() &&
        (target.toolProgress?.length ?? 0) === 0 &&
        (target.activities?.length ?? 0) === 0 &&
        !target.uiSurface &&
        !target.reply &&
        !target.proposalId &&
        !target.proposalResolution &&
        !target.selection &&
        (target.interactions?.length ?? 0) === 0 &&
        !hasToolCalls;
      if (!isCleanRetryable) {
        throw new AppError(AI_ERROR.CHAT_REQUEST_CONFLICT);
      }

      // Admission control: Maximum 3 active runs per user account
      const userSlots = await ChatRunSlot.find({ userId }).session(session);
      if (userSlots.length > 0) {
        const slotTurnIds = userSlots.map((s) => s.turnId);
        const activeTurns = await ChatTurn.find({
          _id: { $in: slotTurnIds },
          status: { $in: ["processing", "stopping"] },
          expiresAt: { $gt: new Date() },
        })
          .select({ _id: 1 })
          .session(session);
        const activeTurnIds = new Set(activeTurns.map((t) => t._id));
        const staleTurnIds = slotTurnIds.filter(
          (tid) => !activeTurnIds.has(tid),
        );
        if (staleTurnIds.length > 0) {
          await ChatRunSlot.deleteMany(
            { userId, turnId: { $in: staleTurnIds } },
            { session },
          );
        }
      }

      const refreshedSlots = await ChatRunSlot.find({ userId }).session(
        session,
      );
      const occupied = new Set(refreshedSlots.map((s) => s.slot));
      const availableSlot = [0, 1, 2].find((s) => !occupied.has(s));
      if (availableSlot === undefined) {
        throw new AppError(AI_ERROR.CHAT_CONCURRENCY_LIMIT);
      }

      const deadlineAt = new Date(Date.now() + 5 * 60_000);
      const expiresAt = new Date(deadlineAt.getTime() + 30_000);
      const executionToken = randomUUID();

      const conversation = await Conversation.findOneAndUpdate(
        {
          _id: conversationId,
          userId,
          $or: [
            { activeTurn: null },
            { busyUntil: { $type: "date", $lt: new Date() } },
          ],
        },
        {
          $set: {
            activeTurn: id,
            busyUntil: expiresAt,
          },
        },
        { new: true, session, select: "+contextSummary" },
      );
      if (!conversation) {
        const exists = await Conversation.exists({
          _id: conversationId,
          userId,
        }).session(session);
        throw new AppError(
          exists ? AI_ERROR.CONVERSATION_BUSY : AI_ERROR.CONVERSATION_NOT_FOUND,
        );
      }
      await clearCoveredSummary(conversation, target.sequence, session);

      const preservedAttachments = (target.attachments ?? []).map((file) => ({
        id: file.id,
        name: file.name,
        mimeType: file.mimeType,
        size: file.size,
      }));
      const effectiveTimeZone = timeZone ?? target.timeContext?.timeZone;

      await ChatTurnEvent.deleteMany(
        { turnId: targetTurnId, userId, conversationId },
        { session },
      );
      await ChatTurn.deleteOne(
        { _id: targetTurnId, userId, conversationId },
        { session },
      );

      await ChatRunSlot.create(
        [
          {
            userId,
            slot: availableSlot,
            turnId: id,
            executionToken,
          },
        ],
        { session },
      );

      await ChatTurnEvent.create(
        [
          {
            turnId: id,
            userId,
            conversationId,
            seq: 1,
            type: "turn.started",
            payload: { deadlineAt: deadlineAt.toISOString() },
            createdAt: new Date(),
          },
        ],
        { session },
      );

      const replyPolicy = await resolveReplyControls(userId);
      const skillGeneration = await captureSkillGeneration();
      const [turn] = await ChatTurn.create(
        [
          {
            _id: id,
            userId,
            conversationId,
            requestId,
            sessionVersion,
            userInput: target.userInput,
            replyPolicy,
            ...(skillGeneration === undefined ? {} : { skillGeneration }),
            skillOpening: target.skillOpening,
            taskOpening: target.taskOpening,
            pageContext: await pinDraft(
              userId,
              pageContextOf(target),
              id,
              session,
              true,
            ),
            attachments: preservedAttachments,
            sequence: target.sequence,
            deadlineAt,
            expiresAt,
            lastEventSeq: 1,
            partialResponse: "",
            toolProgress: [],
            status: "processing",
            mode: target.mode ?? "auto",
            intent: target.intent,
            requestIntent: target.requestIntent ?? null,
            executionToken,
            messages: [{ role: "user", content: target.userInput }],
            contextProjectId:
              target.contextProjectId ?? conversation.contextProjectId ?? null,
            timeContext: createAgentTimeContext(new Date(), effectiveTimeZone),
          },
        ],
        { session },
      );

      return { turn, claimed: true };
    };
    const attempt = () => mongoose.connection.transaction(retryInSession);
    try {
      return await attempt();
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return attempt();
      throw error;
    }
  },
  async claimEdit(
    userId: string,
    conversationId: string,
    targetTurnId: string,
    input: {
      requestId: string;
      userInput: string;
      mode?: AgentMode;
      timeZone?: string;
      sessionVersion?: number;
    },
  ) {
    await Promise.all([
      ChatTurn.init(),
      ChatRunSlot.init(),
      ChatTurnEvent.init(),
    ]);
    const id = turnId(userId, input.requestId);
    const editInSession = async (session: mongoose.ClientSession) => {
      const existing = await ChatTurn.findById(id).session(session);
      if (existing) {
        if (
          existing.conversationId !== conversationId ||
          existing.userInput !== input.userInput
        ) {
          throw new AppError(AI_ERROR.CHAT_REQUEST_CONFLICT);
        }
        return { turn: existing, claimed: false };
      }

      const target = await ChatTurn.findOne({
        _id: targetTurnId,
        userId,
        conversationId,
      }).session(session);
      if (!target) {
        throw new AppError(AI_ERROR.TURN_NOT_FOUND);
      }

      const isNonEditable = Boolean(
        target.selection ||
        target.taskOpening ||
        target.skillOpening ||
        target.proposalResolution,
      );
      if (isNonEditable) {
        throw new AppError(AI_ERROR.CHAT_REQUEST_CONFLICT);
      }

      // Admission control: Maximum 3 active runs per user account
      const userSlots = await ChatRunSlot.find({ userId }).session(session);
      if (userSlots.length > 0) {
        const slotTurnIds = userSlots.map((s) => s.turnId);
        const activeTurns = await ChatTurn.find({
          _id: { $in: slotTurnIds },
          status: { $in: ["processing", "stopping"] },
          expiresAt: { $gt: new Date() },
        })
          .select({ _id: 1 })
          .session(session);
        const activeTurnIds = new Set(activeTurns.map((t) => t._id));
        const staleTurnIds = slotTurnIds.filter(
          (tid) => !activeTurnIds.has(tid),
        );
        if (staleTurnIds.length > 0) {
          await ChatRunSlot.deleteMany(
            { userId, turnId: { $in: staleTurnIds } },
            { session },
          );
        }
      }

      const refreshedSlots = await ChatRunSlot.find({ userId }).session(
        session,
      );
      const occupied = new Set(refreshedSlots.map((s) => s.slot));
      const availableSlot = [0, 1, 2].find((s) => !occupied.has(s));
      if (availableSlot === undefined) {
        throw new AppError(AI_ERROR.CHAT_CONCURRENCY_LIMIT);
      }

      const deadlineAt = new Date(Date.now() + 5 * 60_000);
      const expiresAt = new Date(deadlineAt.getTime() + 30_000);
      const executionToken = randomUUID();
      const nextMode: AgentMode = input.mode ?? target.mode ?? "auto";

      const conversation = await Conversation.findOneAndUpdate(
        {
          _id: conversationId,
          userId,
          $or: [
            { activeTurn: null },
            { busyUntil: { $type: "date", $lt: new Date() } },
          ],
        },
        {
          $set: {
            activeTurn: id,
            busyUntil: expiresAt,
            sequence: target.sequence,
            mode: nextMode,
          },
          $inc: { executionRevision: 1 },
        },
        { new: true, session, select: "+contextSummary" },
      );
      if (!conversation) {
        const exists = await Conversation.exists({
          _id: conversationId,
          userId,
        }).session(session);
        throw new AppError(
          exists ? AI_ERROR.CONVERSATION_BUSY : AI_ERROR.CONVERSATION_NOT_FOUND,
        );
      }
      await clearCoveredSummary(conversation, target.sequence, session);

      const truncatedTurns = await ChatTurn.find({
        userId,
        conversationId,
        sequence: { $gte: target.sequence },
      })
        .select({ _id: 1 })
        .session(session);
      const truncatedTurnIds = truncatedTurns.map((t) => t._id);

      if (truncatedTurnIds.length > 0) {
        await ChatTurnEvent.deleteMany(
          { userId, conversationId, turnId: { $in: truncatedTurnIds } },
          { session },
        );
      }
      await ChatTurn.deleteMany(
        { userId, conversationId, sequence: { $gte: target.sequence } },
        { session },
      );

      const preservedAttachments = (target.attachments ?? []).map((file) => ({
        id: file.id,
        name: file.name,
        mimeType: file.mimeType,
        size: file.size,
      }));
      const effectiveTimeZone = input.timeZone ?? target.timeContext?.timeZone;

      await ChatRunSlot.create(
        [
          {
            userId,
            slot: availableSlot,
            turnId: id,
            executionToken,
          },
        ],
        { session },
      );

      await ChatTurnEvent.create(
        [
          {
            turnId: id,
            userId,
            conversationId,
            seq: 1,
            type: "turn.started",
            payload: { deadlineAt: deadlineAt.toISOString() },
            createdAt: new Date(),
          },
        ],
        { session },
      );

      const replyPolicy = await resolveReplyControls(userId);
      const skillGeneration = await captureSkillGeneration();
      const [turn] = await ChatTurn.create(
        [
          {
            _id: id,
            userId,
            conversationId,
            requestId: input.requestId,
            sessionVersion: input.sessionVersion ?? 0,
            userInput: input.userInput,
            replyPolicy,
            ...(skillGeneration === undefined ? {} : { skillGeneration }),
            pageContext: await pinDraft(
              userId,
              pageContextOf(target),
              id,
              session,
              true,
            ),
            attachments: preservedAttachments,
            sequence: target.sequence,
            deadlineAt,
            expiresAt,
            lastEventSeq: 1,
            partialResponse: "",
            toolProgress: [],
            status: "processing",
            mode: nextMode,
            intent: target.intent,
            requestIntent: target.requestIntent ?? null,
            executionToken,
            messages: [{ role: "user", content: input.userInput }],
            contextProjectId:
              target.contextProjectId ?? conversation.contextProjectId ?? null,
            timeContext: createAgentTimeContext(new Date(), effectiveTimeZone),
          },
        ],
        { session },
      );

      return { turn, claimed: true };
    };
    const attempt = () => mongoose.connection.transaction(editInSession);
    try {
      return await attempt();
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return attempt();
      throw error;
    }
  },
  async checkpoint(
    id: string,
    messages: ChatCompletionMessageParam[],
    executionToken?: string,
    activities?: AgentActivity[],
    skillsRead?: SkillReadMetadata[],
    reply?: StoredReply | null,
    replyEmissions?: Record<string, string>,
    developerSkillsUsed?: DeveloperSkillUse[],
    suggestedReplies?: SuggestedReplies | null,
  ) {
    const result = await ChatTurn.updateOne(
      {
        _id: id,
        status: "processing",
        expiresAt: { $gt: new Date() },
        ...(executionToken === undefined ? {} : { executionToken }),
      },
      {
        $set: {
          messages: messages.map((m) =>
            m.role === "assistant" && m.tool_calls
              ? {
                  ...m,
                  tool_calls: m.tool_calls.map((call) =>
                    call.type === "function" &&
                    call.function.name === "propose_skill"
                      ? {
                          ...call,
                          function: { ...call.function, arguments: "{}" },
                        }
                      : call,
                  ),
                }
              : m,
          ),
          ...(activities !== undefined
            ? { activities: deduplicateActivities(activities) }
            : {}),
          ...(skillsRead !== undefined ? { skillsRead } : {}),
          ...(reply !== undefined ? { reply } : {}),
          ...(replyEmissions !== undefined ? { replyEmissions } : {}),
          ...(developerSkillsUsed !== undefined ? { developerSkillsUsed } : {}),
          ...(suggestedReplies !== undefined ? { suggestedReplies } : {}),
        },
      },
    );
    if (!result.matchedCount) throw new AppError(AI_ERROR.PROVIDER_TIMEOUT);
  },
  // Called inside the business-write transaction. Writing the conversation fences
  // competing claims as well as transaction retries that outlive this worker.
  async guardExecution(id: string, executionToken: string) {
    const turn = await ChatTurn.findOne({
      _id: id,
      status: "processing",
      executionToken,
      expiresAt: { $gt: new Date() },
    });
    if (!turn) throw new AppError(AI_ERROR.PROVIDER_TIMEOUT);
    const result = await Conversation.updateOne(
      {
        _id: turn.conversationId,
        userId: turn.userId,
        activeTurn: id,
        busyUntil: { $gt: new Date() },
      },
      { $inc: { executionRevision: 1 } },
    );
    if (!result.matchedCount) throw new AppError(AI_ERROR.PROVIDER_TIMEOUT);
  },
  async finish(
    id: string,
    response: string,
    status: "completed" | "failed",
    executionToken?: string,
    interaction?: AgentInteraction,
    skillsRead?: SkillReadMetadata[],
    uiSurface?: StoredUiSurface | null,
    reply?: StoredReply | null,
    replyEmissions?: Record<string, string>,
    suggestedReplies?: SuggestedReplies | null,
  ) {
    // Commit final response and release the conversation together.
    const publication = await mongoose.connection.transaction(
      async (session) => {
        const existing = await ChatTurn.findOne({
          _id: id,
          status: "processing",
          expiresAt: { $gt: new Date() },
          ...(executionToken === undefined ? {} : { executionToken }),
        }).session(session);
        if (!existing) return;

        const decision = suggestedReplyPublication({
          status,
          response,
          replyPolicy: existing.replyPolicy,
          intent: existing.intent,
          proposalId: existing.proposalId,
          proposalResolution: existing.proposalResolution,
          interactions: interaction
            ? [...(existing.interactions ?? []), interaction]
            : existing.interactions,
          uiSurface: uiSurface !== undefined ? uiSurface : existing.uiSurface,
          reply: reply !== undefined ? reply : existing.reply,
          suggestedReplies:
            status !== "completed"
              ? (suggestedReplies ?? existing.suggestedReplies)
              : suggestedReplies !== undefined
                ? suggestedReplies
                : existing.suggestedReplies,
        });

        const result = await ChatTurn.updateOne(
          {
            _id: id,
            status: "processing",
            expiresAt: { $gt: new Date() },
            ...(executionToken === undefined ? {} : { executionToken }),
          },
          {
            $set: {
              response,
              status,
              suggestedReplies: decision.suggestedReplies ?? null,
              ...(skillsRead !== undefined ? { skillsRead } : {}),
              ...(uiSurface !== undefined ? { uiSurface } : {}),
              ...(reply !== undefined ? { reply } : {}),
              ...(replyEmissions !== undefined ? { replyEmissions } : {}),
            },
            ...(interaction ? { $push: { interactions: interaction } } : {}),
          },
          { session },
        );
        if (!result.matchedCount) return;
        await ChatRunSlot.deleteOne(
          {
            turnId: id,
            ...(executionToken === undefined ? {} : { executionToken }),
          },
          { session },
        );
        await Conversation.updateOne(
          { activeTurn: id },
          { $set: { activeTurn: null, busyUntil: null } },
          { session },
        );
        return decision;
      },
    );
    if (publication) recordSuggestionPublication(publication);
  },
  async finishWithProposal(
    id: string,
    executionToken: string,
    preparedItems: ProposalItem[],
    response: string,
    skillsRead?: SkillReadMetadata[],
    uiSurface?: StoredUiSurface | null,
    finishStream?: (
      proposal: ITaskProposal,
      session: mongoose.ClientSession,
    ) => Promise<void>,
    replyState?: {
      buildReply: (proposalId: string) => StoredReply;
      replyEmissions: Record<string, string>;
    },
  ): Promise<ITaskProposal | null> {
    await taskProposalStore.initIndexes();
    return mongoose.connection.transaction(async (session) => {
      const turn = await ChatTurn.findOne({
        _id: id,
        status: "processing",
        expiresAt: { $gt: new Date() },
        executionToken,
      }).session(session);
      if (!turn) return null;

      const proposalId = randomUUID();
      const proposalData: Partial<ITaskProposal> = {
        userId: turn.userId,
        conversationId: turn.conversationId,
        turnId: id,
        proposalId,
        revision: 1,
        status: "draft",
        protocolVersion: "v0.9",
        catalogId: "urn:orbit:a2ui:task-proposals:v1",
        items: preparedItems,
        selectedItemIds: preparedItems.map((item) => item.id),
        createdTasks: [],
      };

      const proposal = await taskProposalStore.create(proposalData, session);
      const builtReply = replyState?.buildReply(proposalId);
      if (finishStream) {
        await finishStream(proposal, session);
        return proposal;
      }

      await ChatTurn.updateOne(
        { _id: id, status: "processing", executionToken },
        {
          $set: {
            response,
            status: "completed",
            proposalId,
            suggestedReplies: null,
            ...(skillsRead !== undefined ? { skillsRead } : {}),
            ...(uiSurface !== undefined ? { uiSurface } : {}),
            ...(builtReply !== undefined ? { reply: builtReply } : {}),
            ...(replyState?.replyEmissions !== undefined
              ? { replyEmissions: replyState.replyEmissions }
              : {}),
          },
        },
        { session },
      );

      await ChatRunSlot.deleteOne({ turnId: id, executionToken }, { session });

      await Conversation.updateOne(
        { activeTurn: id },
        { $set: { activeTurn: null, busyUntil: null } },
        { session },
      );

      return proposal;
    });
  },
};

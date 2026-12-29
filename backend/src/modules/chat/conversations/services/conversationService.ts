import {
  claimDraftConversation,
  getSkillRegistry,
  presentDrafts,
} from "../../../skills/index.js";
import type { PageContext } from "../../validations/pageContext.js";
import { TASK_PROPOSAL_ERROR } from "../../../a2ui/index.js";
import { attachmentService } from "../../../attachments/index.js";
import type { McpContext } from "../../../mcp/index.js";
import type { AgentMode } from "../../types/IAgent.js";
import type { InteractionSelection } from "../../types/IChatTurn.js";
import type { ClientSession } from "mongoose";
import type { ProposalIntent, ProposalView } from "../../../a2ui/index.js";
import {
  conversationRepository as repository,
  decodeConversationCursor,
} from "../repositories/conversationRepository.js";
import { chatTurnRepository } from "../../streaming/repositories/chatTurnRepository.js";
import { taskProposalStore } from "../../../a2ui/index.js";
import { toProposalView } from "../../../a2ui/index.js";
import {
  collectContextualLocationsFromTurns,
  replyPresentationService,
} from "../../reply/services/replyPresentationService.js";
import { contextualActionService } from "../../../a2ui/index.js";
import { uiActionService } from "../../../a2ui/index.js";
import { isTaskProposalsEnabled } from "../../../a2ui/index.js";
import { resolveReplyControls } from "../../../../shared/libs/replyControlPort.js";
import {
  UI_SKILL_IDS,
  isBlockMessagesEnabled,
  isProgressiveUiEnabled,
  isSurfaceUpdatesEnabled,
  isUiCompositionEnabled,
  isUiContextualActionsEnabled,
  isUiFormsEnabled,
  isUiInteractiveEnabled,
} from "../../../a2ui/index.js";
import {
  deduplicateActivities,
  projectPersistedProposal,
} from "../../utils/agentActivity.js";
import type { AgentActivity } from "../../types/IAgentActivity.js";
import { projectQueries } from "../../../projects/index.js";
import { AppError } from "../../../../shared/errors/AppError.js";
import { AI_ERROR } from "../../../../shared/errors/definitions/aiErrors.js";
import {
  publicInteraction,
  resultFor,
  turnMessages,
} from "../../utils/conversationView.js";
import { runConversationTurn } from "./conversationTurnService.js";
import { prepareInteractionSelection } from "../../agent/services/interactionAnswerService.js";
import { chatRunService } from "../../streaming/services/chatRunService.js";
import { chatStreamRepository } from "../../streaming/repositories/chatStreamRepository.js";
import type { TurnSnapshot } from "../../types/IChatStream.js";
import type { ChatTurn } from "../../types/IChatTurn.js";
import { requireOwnedProject } from "./conversationContextService.js";
import { findProposalToolCall } from "../../utils/agentMessages.js";

import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import Conversation from "../models/conversation.model.js";

import { taskService } from "../../../tasks/index.js";

async function claimOpening(
  session: ClientSession,
  userId: string,
  conversationId: string,
  locale: "vi" | "en",
  page: Extract<PageContext, { kind: "task" | "skill" }>,
  sessionVersion = 0,
) {
  const task = page.kind === "task";
  const title = task
    ? locale === "vi"
      ? "Hỏi về công việc"
      : "Ask about a task"
    : locale === "vi"
      ? "Soạn kỹ năng với AI"
      : "Draft a skill with AI";
  await Conversation.create(
    [
      {
        _id: conversationId,
        userId,
        ...(task ? { topicTaskId: page.id } : {}),
      },
    ],
    { session },
  );
  const { turn } = await chatTurnRepository.claim(
    userId,
    conversationId,
    randomUUID(),
    title,
    "auto",
    undefined,
    undefined,
    undefined,
    [],
    undefined,
    undefined,
    undefined,
    page,
    { session, locale },
    sessionVersion,
  );
  return { conversationId, turn: turn.toObject() };
}

async function uiCompositionSkillAvailable(): Promise<boolean> {
  if (process.env.SYSTEM_SKILLS_CATALOG_ENABLED !== "true") return true;
  try {
    const registry = await getSkillRegistry();
    return UI_SKILL_IDS.every((skillId) => {
      try {
        registry.read(skillId);
        return true;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

export const conversationService = {
  async openTask(taskId: string, locale: "vi" | "en", context: McpContext) {
    const task = await taskService.getById(taskId, context.user);
    const userId = String(context.user._id);
    const filter = { userId, topicTaskId: task._id };
    await Conversation.init();
    const existing = await Conversation.findOne(filter).select("_id").lean();
    if (existing) return { conversationId: existing._id };
    try {
      const result = await mongoose.connection.transaction((session) =>
        claimOpening(
          session,
          userId,
          randomUUID(),
          locale,
          {
            kind: "task",
            id: String(task._id),
            revision: randomUUID(),
          },
          context.user.sessionVersion ?? 0,
        ),
      );
      chatRunService.start(result.turn, context);
      return { conversationId: result.conversationId };
    } catch (error) {
      // Concurrent requests race on the unique owner/task index. Only the winner starts the run.
      if ((error as { code?: number }).code === 11000) {
        const winner = await Conversation.findOne(filter).select("_id").lean();
        if (winner) return { conversationId: winner._id };
      }
      throw error;
    }
  },
  async openSkillDraft(
    draftId: string,
    expectedHeadRevision: number,
    locale: "vi" | "en",
    context: McpContext,
  ) {
    const userId = String(context.user._id);
    const result = await mongoose.connection.transaction(async (session) => {
      const conversationId = randomUUID();
      const claimed = await claimDraftConversation(
        userId,
        draftId,
        expectedHeadRevision,
        conversationId,
        async (id, s) =>
          Boolean(await Conversation.exists({ _id: id, userId }).session(s)),
        session,
      );
      if (!claimed.isNew)
        return { conversationId: claimed.conversationId, turn: undefined };
      return claimOpening(
        session,
        userId,
        claimed.conversationId,
        locale,
        {
          kind: "skill",
          draftId,
          draftRevision: expectedHeadRevision,
          revision: randomUUID(),
        },
        context.user.sessionVersion ?? 0,
      );
    });
    if (result.turn) chatRunService.start(result.turn, context);
    return { conversationId: result.conversationId };
  },
  list: (
    userId: string,
    options?: { cursor?: string; limit?: number; search?: string },
  ) =>
    repository.list(userId, {
      limit: options?.limit,
      search: options?.search,
      cursor: options?.cursor
        ? decodeConversationCursor(options.cursor)
        : undefined,
    }),
  async create(userId: string, id: string, projectId?: string) {
    if (projectId) await requireOwnedProject(userId, projectId);
    return repository.create(userId, id, projectId);
  },
  async get(userId: string, id?: string, before?: number) {
    const conversation = id
      ? await repository.get(userId, id)
      : await repository.latest(userId);
    if (!conversation) return null;
    const rows = await chatTurnRepository.turns(
      userId,
      conversation._id,
      before,
      51,
    );
    const hasMore = rows.length > 50;
    const visible = rows.slice(0, 50).reverse();
    await presentDrafts(
      userId,
      visible.map((t) => t.finalResult),
    );
    const turnIds = visible.map((t) => t._id);
    const contextualLocations = collectContextualLocationsFromTurns(visible);
    const [proposals, uiActionOutcomes, contextualResolutions] =
      await Promise.all([
        taskProposalStore.findByTurnIds(userId, turnIds),
        uiActionService.recentOutcomes(userId, conversation._id),
        contextualLocations.length > 0
          ? contextualActionService.resolutions(userId, contextualLocations)
          : Promise.resolve(new Map()),
      ]);
    const proposalsByTurn = new Map(proposals.map((p) => [p.turnId, p]));
    const proposalsById = new Map(
      proposals.map((p) => [p.proposalId, toProposalView(p)]),
    );
    const activeTurn = await chatTurnRepository.active(
      userId,
      conversation._id,
      conversation.activeTurn,
    );
    const menuTurn = await chatTurnRepository.pendingMenu(
      userId,
      conversation._id,
    );
    const interaction = menuTurn?.interactions.find(
      (i) => i.status === "pending",
    );
    let contextResult: { projectId: string | null; available: boolean } = {
      projectId: null,
      available: true,
    };
    if (conversation.contextProjectId) {
      const project = await projectQueries.findOwnedById(
        conversation.contextProjectId,
        userId,
      );
      if (project) {
        contextResult = {
          projectId: String(project._id),
          available: true,
        };
      } else {
        contextResult = {
          projectId: null,
          available: false,
        };
      }
    }
    let activeRun: TurnSnapshot | null = null;
    if (
      activeTurn &&
      (activeTurn.status === "processing" || activeTurn.status === "stopping")
    ) {
      try {
        activeRun = await chatStreamRepository.getSnapshot(
          userId,
          conversation._id,
          activeTurn._id,
        );
      } catch {
        activeRun = null;
      }
    }

    const skillAvailable = await uiCompositionSkillAvailable();
    const interactiveUi =
      isUiCompositionEnabled(skillAvailable) &&
      isUiInteractiveEnabled(skillAvailable);
    const uiForms = interactiveUi && isUiFormsEnabled(skillAvailable);
    const contextualActions =
      uiForms && isUiContextualActionsEnabled(skillAvailable);
    const replyControls = await resolveReplyControls(userId);
    return {
      capabilities: {
        taskProposals: isTaskProposalsEnabled(),
        interactiveUi,
        uiForms,
        contextualActions,
        blockMessages: isBlockMessagesEnabled(skillAvailable),
        progressiveUi: isProgressiveUiEnabled(skillAvailable),
        surfaceUpdates: isSurfaceUpdatesEnabled(skillAvailable),
        suggestedReplies: replyControls.enabled,
        suggestedRepliesMaxCount: replyControls.maxCount,
        uiActions: [
          ...(interactiveUi ? ["task.complete"] : []),
          ...(uiForms ? ["task.update", "tasks.preview"] : []),
          ...(contextualActions
            ? [
                "task.create",
                "task.delete",
                "project.create",
                "project.update",
                "project.delete",
                "category.create",
                "category.update",
                "category.delete",
              ]
            : []),
        ],
      },
      conversationId: conversation._id,
      title: conversation.title,
      mode: conversation.mode ?? "auto",
      context: contextResult,
      activeRun,
      activities: deduplicateActivities(
        visible.flatMap((turn) => [
          ...((turn.activities as AgentActivity[]) ?? []),
          ...(proposalsByTurn.has(turn._id)
            ? projectPersistedProposal(proposalsByTurn.get(turn._id)!)
            : []),
        ]),
      ),
      uiActionOutcomes,
      ...(interaction ? { interaction: publicInteraction(interaction) } : {}),
      before: hasMore ? visible[0].sequence : null,
      messages: visible.flatMap((turn) => {
        const proposal = proposalsByTurn.get(turn._id);
        const envelope =
          proposal || turn.uiSurface || turn.reply != null
            ? replyPresentationService.forTurn(
                turn,
                proposalsById,
                contextualResolutions,
              )
            : undefined;
        const turnOutcomes = uiActionOutcomes.filter(
          (o) => o.turnId === turn._id,
        );
        return turnMessages(
          turn,
          envelope || turnOutcomes.length > 0
            ? {
                ...(envelope
                  ? {
                      reply: envelope.reply,
                      surface: envelope.surface,
                      actionBindings: envelope.actionBindings,
                      proposal: envelope.proposal,
                      a2ui: envelope.a2ui,
                      text: envelope.text,
                      companionText: envelope.companionText,
                    }
                  : {}),
                ...(turnOutcomes.length > 0
                  ? { uiActionOutcomes: turnOutcomes }
                  : {}),
              }
            : undefined,
        );
      }),
      pending:
        activeTurn?.status === "processing" &&
        !activeTurn.taskOpening &&
        !activeTurn.skillOpening &&
        !activeTurn.proposalResolution &&
        activeTurn.expiresAt.getTime() > Date.now()
          ? [
              {
                ...(activeTurn.pageContext &&
                "draftId" in activeTurn.pageContext
                  ? { pageContext: activeTurn.pageContext }
                  : {}),
                requestId: activeTurn.requestId,
                userInput: activeTurn.userInput,
                mode: activeTurn.mode ?? "auto",
                intent:
                  activeTurn.requestIntent === undefined
                    ? activeTurn.intent
                    : (activeTurn.requestIntent ?? undefined),
                attachmentIds: (activeTurn.attachments ?? []).map(
                  (file) => file.id,
                ),
                ...(activeTurn.selection
                  ? { selection: activeTurn.selection }
                  : {}),
              },
            ]
          : [],
    };
  },
  async claimTurn(
    input: {
      conversationId: string;
      requestId: string;
      userInput: string;
      pageContext?: PageContext;
      mode?: AgentMode;
      intent?: ProposalIntent;
      selection?: InteractionSelection;
      attachmentIds?: string[];
      timeZone?: string;
    },
    context: McpContext,
  ) {
    if (input.intent === "task_proposal" && !isTaskProposalsEnabled())
      throw new AppError(TASK_PROPOSAL_ERROR.DISABLED);
    const userId = String(context.user._id);
    return chatTurnRepository.claim(
      userId,
      input.conversationId,
      input.requestId,
      input.userInput,
      input.mode ?? "auto",
      input.intent,
      input.selection,
      (pending) =>
        prepareInteractionSelection(
          pending,
          input.selection,
          input.requestId,
          input.mode ?? "auto",
        ),
      input.attachmentIds ?? [],
      (session) =>
        attachmentService.bind(
          userId,
          input.conversationId,
          input.attachmentIds ?? [],
          session,
        ),
      input.timeZone,
      undefined,
      input.pageContext,
      undefined,
      context.user.sessionVersion ?? 0,
    );
  },

  async claimProposalContinuation(
    userId: string,
    view: ProposalView,
    actionRequestId: string,
    session: ClientSession,
    pinnedVersion = 0,
  ) {
    if (view.status === "draft") return;
    const source = await chatTurnRepository.active(
      userId,
      view.conversationId,
      view.turnId,
    );
    const toolCallId = source && findProposalToolCall(source.messages);
    if (!source || !toolCallId) return;
    const { turn, claimed } = await chatTurnRepository.claim(
      userId,
      view.conversationId,
      `proposal:${actionRequestId}`,
      source.userInput,
      source.mode,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      source.timeContext?.timeZone,
      {
        session,
        resolution: {
          proposalId: view.id,
          sourceTurnId: view.turnId,
          toolCallId,
          status: view.status,
          createdTasks: view.createdTasks,
        },
      },
      undefined,
      undefined,
      pinnedVersion,
    );
    return { turn: turn.toObject(), claimed };
  },

  async startStreamTurn(
    input: {
      conversationId: string;
      requestId: string;
      userInput: string;
      pageContext?: PageContext;
      mode?: AgentMode;
      intent?: ProposalIntent;
      selection?: InteractionSelection;
      attachmentIds?: string[];
      timeZone?: string;
    },
    context: McpContext,
  ): Promise<{ snapshot: TurnSnapshot; isNew: boolean }> {
    const { turn, claimed, selectedInteraction } = await this.claimTurn(
      input,
      context,
    );
    const turnObject =
      turn && typeof turn === "object" && "toObject" in turn
        ? (turn as { toObject(): ChatTurn }).toObject()
        : (turn as ChatTurn);
    if (claimed) {
      chatRunService.start(
        turnObject,
        context,
        input.selection ? selectedInteraction : undefined,
      );
      const snapshot = await chatStreamRepository.getSnapshot(
        String(context.user._id),
        input.conversationId,
        turnObject._id,
      );
      return { snapshot, isNew: true };
    }
    const snapshot = await chatStreamRepository.getSnapshot(
      String(context.user._id),
      input.conversationId,
      turnObject._id,
    );
    return { snapshot, isNew: false };
  },

  async retryStreamTurn(
    input: {
      conversationId: string;
      turnId: string;
      requestId: string;
      timeZone?: string;
    },
    context: McpContext,
  ): Promise<{ snapshot: TurnSnapshot; isNew: boolean }> {
    const userId = String(context.user._id);
    const { turn, claimed } = await chatTurnRepository.claimRetry(
      userId,
      input.conversationId,
      input.turnId,
      input.requestId,
      input.timeZone,
      context.user.sessionVersion ?? 0,
    );
    const turnObject =
      turn && typeof turn === "object" && "toObject" in turn
        ? (turn as { toObject(): ChatTurn }).toObject()
        : (turn as ChatTurn);
    if (claimed) {
      chatRunService.start(turnObject, context);
    }
    const snapshot = await chatStreamRepository.getSnapshot(
      userId,
      input.conversationId,
      turnObject._id,
    );
    return { snapshot, isNew: claimed };
  },

  async editStreamTurn(
    input: {
      conversationId: string;
      turnId: string;
      requestId: string;
      userInput: string;
      mode?: AgentMode;
      timeZone?: string;
    },
    context: McpContext,
  ): Promise<{ snapshot: TurnSnapshot; isNew: boolean }> {
    const userId = String(context.user._id);
    const { turn, claimed } = await chatTurnRepository.claimEdit(
      userId,
      input.conversationId,
      input.turnId,
      {
        requestId: input.requestId,
        userInput: input.userInput,
        mode: input.mode,
        timeZone: input.timeZone,
        sessionVersion: context.user.sessionVersion ?? 0,
      },
    );
    const turnObject =
      turn && typeof turn === "object" && "toObject" in turn
        ? (turn as { toObject(): ChatTurn }).toObject()
        : (turn as ChatTurn);
    if (claimed) {
      chatRunService.start(turnObject, context);
    }
    const snapshot = await chatStreamRepository.getSnapshot(
      userId,
      input.conversationId,
      turnObject._id,
    );
    return { snapshot, isNew: claimed };
  },

  async send(
    input: {
      conversationId: string;
      requestId: string;
      userInput: string;
      mode?: AgentMode;
      intent?: ProposalIntent;
      selection?: InteractionSelection;
      attachmentIds?: string[];
      timeZone?: string;
    },
    context: McpContext,
  ) {
    const userId = String(context.user._id);
    const { turn, claimed, selectedInteraction } = await this.claimTurn(
      input,
      context,
    );
    if (!claimed) {
      if (turn.status === "processing" && turn.expiresAt.getTime() > Date.now())
        throw new AppError(AI_ERROR.CONVERSATION_BUSY);
      const proposal = await taskProposalStore.findByTurn(userId, turn._id);
      const turnObject = turn.toObject();
      const proposalsById = new Map(
        proposal ? [[proposal.proposalId, toProposalView(proposal)]] : [],
      );
      const contextualLocations = collectContextualLocationsFromTurns([
        turnObject,
      ]);
      const contextualResolutions =
        contextualLocations.length > 0
          ? await contextualActionService.resolutions(
              userId,
              contextualLocations,
            )
          : new Map();
      const envelope =
        proposal || turnObject.uiSurface || turnObject.reply != null
          ? replyPresentationService.forTurn(
              turnObject,
              proposalsById,
              contextualResolutions,
            )
          : undefined;
      return resultFor(
        {
          ...turnObject,
          activities: deduplicateActivities([
            ...((turn.activities as AgentActivity[]) ?? []),
            ...(proposal ? projectPersistedProposal(proposal) : []),
          ]),
        },
        envelope
          ? {
              reply: envelope.reply,
              surface: envelope.surface,
              actionBindings: envelope.actionBindings,
              proposal: envelope.proposal,
              a2ui: envelope.a2ui,
              text: envelope.text,
              companionText: envelope.companionText,
            }
          : undefined,
      );
    }
    return runConversationTurn(
      turn.toObject(),
      context,
      input.selection ? selectedInteraction : undefined,
    );
  },
};

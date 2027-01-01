import { taskService } from "../../../tasks/index.js";
import { resolveContext, type SkillDraft } from "../../../skills/index.js";
import { pageContextOf } from "../../validations/pageContext.js";
import {
  attachmentQueries,
  attachmentVisionService,
  documentUnit,
  type AttachmentView,
} from "../../../attachments/index.js";
import { createAgentTimeContext } from "../../utils/agentTimeContext.js";
import { createAgentBudget } from "../../utils/agentBudget.js";
import type { McpContext } from "../../../mcp/index.js";
import type { ChatTurn, SkillReadMetadata } from "../../types/IChatTurn.js";
import type { SuggestedReplies } from "../../types/ISuggestedReplies.js";
import type { AgentInteraction } from "../../types/IAgent.js";
import type { ProposalItem } from "../../../a2ui/index.js";
import type { AgentActivity } from "../../types/IAgentActivity.js";
import { agentService } from "../../agent/services/agentService.js";
import { chatTurnRepository as repository } from "../../streaming/repositories/chatTurnRepository.js";
import type { ConversationContextSummary } from "../models/conversation.model.js";
import { interruptedReply } from "../../utils/interruptedReply.js";
import { AppError } from "../../../../shared/errors/AppError.js";
import { assertCurrentSession } from "../../../users/index.js";
import { AI_ERROR } from "../../../../shared/errors/definitions/aiErrors.js";
import { AI_QUOTA_ERROR } from "../../../../shared/errors/definitions/quotaErrors.js";
import { TASK_PROPOSAL_ERROR } from "../../../a2ui/index.js";
import {
  prepareContextTurn,
  resolveProposalTool,
} from "../../utils/agentMessages.js";
import { resultFor } from "../../utils/conversationView.js";
import {
  taskProposalGenerationService,
  toProposalView,
} from "../../../a2ui/index.js";
import { uiPresentationService } from "../../../a2ui/index.js";
import { uiActionService } from "../../../a2ui/index.js";
import { createReplyBuilder } from "../../reply/services/replyBuilder.js";
import {
  replyPresentationService,
  type ReplyTurnPresentation,
} from "../../reply/services/replyPresentationService.js";
import { UI_COMPOSITION_CATALOG_ID } from "../../../a2ui/index.js";
import { UI_INTERACTIVE_V3_CATALOG_ID } from "../../../a2ui/index.js";
import { UI_INTERACTIVE_V2_CATALOG_ID } from "../../../a2ui/index.js";
import type { StoredReply } from "../../types/IReplyBlock.js";
import { randomUUID } from "node:crypto";
import { projectPersistedProposal } from "../../utils/agentActivity.js";
import { taskProposalStore } from "../../../a2ui/index.js";
import {
  chatStreamRepository,
  toSnapshot,
} from "../../streaming/repositories/chatStreamRepository.js";
import type { TurnOutcome, TurnSnapshot } from "../../types/IChatStream.js";
import { publicInteraction } from "../../utils/conversationView.js";
import { projectQueries } from "../../../projects/index.js";
import type { TurnExecution } from "../../streaming/services/chatRunService.js";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";

const HISTORY_PAGE_SIZE = 200;
const MAX_EARLIER_DOCUMENTS = 8;

type StoredHistoryTurn = {
  _id: string;
  sequence: number;
  status?: ChatTurn["status"];
  response?: string;
  userInput?: string;
  messages: ChatCompletionMessageParam[];
  attachments?: ChatTurn["attachments"];
};

export async function runConversationTurn(
  turn: ChatTurn,
  context: McpContext,
  selectedInteraction?: AgentInteraction,
  execution?: TurnExecution,
) {
  const totalBudgetMs = execution
    ? Math.max(0, execution.deadlineAt.getTime() - Date.now())
    : 50_000;
  const budget = createAgentBudget(() => performance.now(), totalBudgetMs);
  let skillDraft: SkillDraft | undefined;
  let latestMessages = turn.messages;
  let latestActivities: AgentActivity[] = turn.activities ?? [];
  let latestSkillsRead: SkillReadMetadata[] = turn.skillsRead ?? [];
  let latestReply: StoredReply | null | undefined = turn.reply;
  let latestReplyEmissions: Record<string, string> | undefined =
    turn.replyEmissions;
  let latestSuggestedReplies: SuggestedReplies | null | undefined =
    turn.suggestedReplies;
  const verifySession = async (): Promise<void> => {
    if (typeof turn.sessionVersion === "number") {
      await assertCurrentSession(String(context.user._id), turn.sessionVersion);
    }
  };
  const finish = async (...args: Parameters<typeof repository.finish>) => {
    await verifySession();
    if (!execution) return repository.finish(...args);
    execution.signal.throwIfAborted();
    await execution.writer?.flush();
    const [
      ,
      response,
      status,
      ,
      interaction,
      skillsRead,
      uiSurface,
      replyArg,
      replyEmissionsArg,
      suggestedRepliesArg,
    ] = args;
    const effectiveReply = replyArg !== undefined ? replyArg : latestReply;
    const effectiveEmissions =
      replyEmissionsArg !== undefined
        ? replyEmissionsArg
        : latestReplyEmissions;
    const effectiveSuggestedReplies =
      status !== "completed"
        ? null
        : suggestedRepliesArg !== undefined
          ? suggestedRepliesArg
          : latestSuggestedReplies;
    const stored = {
      ...turn,
      response,
      uiSurface: uiSurface ?? turn.uiSurface,
      reply: effectiveReply,
    };
    const envelope =
      effectiveReply != null
        ? replyPresentationService.forTurn(stored, new Map(), new Map())
        : uiPresentationService.forTurn(stored, undefined, new Map());
    const outcome: TurnOutcome = {
      status,
      result: {
        turnId: turn._id,
        conversationId: turn.conversationId,
        status,
        response: interaction
          ? response
          : uiSurface || effectiveReply != null
            ? envelope.text
            : undefined,
        ...(interaction ? { interaction: publicInteraction(interaction) } : {}),
        ...(envelope.surface ? { surface: envelope.surface } : {}),
        ...(envelope.actionBindings
          ? { actionBindings: envelope.actionBindings }
          : {}),
        ...(envelope.companionText
          ? { companionText: envelope.companionText }
          : {}),
        activities: latestActivities,
        skillsRead,
        ...(status === "completed" && !interaction && skillDraft
          ? { skillDraft }
          : {}),
      },
      interaction,
      uiSurface,
      ...(effectiveReply !== undefined ? { reply: effectiveReply } : {}),
      ...(effectiveEmissions !== undefined
        ? { replyEmissions: effectiveEmissions }
        : {}),
      ...(effectiveSuggestedReplies !== undefined
        ? { suggestedReplies: effectiveSuggestedReplies }
        : {}),
    };
    // Text rounds are accumulated durably; a non-text result has its own canonical text.
    if (!interaction && !uiSurface && effectiveReply == null) {
      const snapshot = await chatStreamRepository.getSnapshot(
        String(context.user._id),
        turn.conversationId,
        turn._id,
      );
      outcome.result.response = snapshot.partialResponse || response;
    }
    await chatStreamRepository.finish(turn._id, turn.executionToken, outcome);
  };
  try {
    execution?.signal.throwIfAborted();
    await verifySession();
    if (selectedInteraction?.status === "cancelled") {
      latestSuggestedReplies = null;
      const response = "";
      await finish(
        turn._id,
        response,
        "completed",
        turn.executionToken,
        undefined,
        latestSkillsRead,
        undefined,
        undefined,
        undefined,
        null,
      );
      return resultFor({
        ...turn,
        activities: latestActivities,
        status: "completed",
        response,
        skillsRead: latestSkillsRead,
        suggestedReplies: null,
      });
    }
    const userId = String(context.user._id);
    const turnSequence = turn.sequence ?? 1;
    const resolution = turn.proposalResolution;
    const hasPriorHistory = turnSequence > 1;
    let contextSummary: ConversationContextSummary | null = null;
    if (hasPriorHistory) {
      contextSummary = await repository.readContextSummary(
        userId,
        turn.conversationId,
      );
      if (contextSummary && contextSummary.upToSequence >= turnSequence) {
        const cleared = await repository.clearStaleContextSummary(
          userId,
          turn.conversationId,
          turn._id,
          turn.executionToken,
          contextSummary.upToSequence,
        );
        if (!cleared) throw new AppError(AI_ERROR.PROVIDER_TIMEOUT);
        contextSummary = null;
      }
    }
    const historyCursor = contextSummary?.upToSequence ?? 0;
    const hasImageAttachment = (files?: ChatTurn["attachments"]) =>
      (files ?? []).some((file) => file.mimeType.startsWith("image/"));
    let firstPage: StoredHistoryTurn[] = [];
    let firstPageFailed = false;
    if (hasPriorHistory) {
      try {
        firstPage = await repository.historyPage(
          userId,
          turn.conversationId,
          historyCursor,
          turnSequence,
        );
      } catch {
        firstPageFailed = true;
      }
    }
    let source: StoredHistoryTurn | undefined;
    if (resolution) {
      source =
        firstPage.find((entry) => entry._id === resolution.sourceTurnId) ??
        ((await repository.active(
          userId,
          turn.conversationId,
          resolution.sourceTurnId,
        )) as StoredHistoryTurn | null) ??
        undefined;
    }
    const sourceTurn =
      source && resolution
        ? prepareContextTurn(
            {
              ...source,
              messages: resolveProposalTool(source.messages, resolution),
            },
            true,
          )
        : undefined;
    const firstPageLoaded = firstPage.length;
    const loadedAttachments: AttachmentView[] = [];
    let loadedHasImage = false;
    for (let index = firstPage.length - 1; index >= 0; index -= 1) {
      const entry = firstPage[index];
      if (!entry) continue;
      if (hasImageAttachment(entry.attachments)) loadedHasImage = true;
      if (entry.attachments) loadedAttachments.push(...entry.attachments);
    }
    const history = (async function* (initialPage: StoredHistoryTurn[]) {
      let sourceDelivered = false;
      const emitSource = function* () {
        if (sourceTurn && !sourceDelivered) {
          sourceDelivered = true;
          yield sourceTurn;
        }
      };
      if (!firstPageFailed) {
        let page = initialPage;
        let loaded = initialPage.length;
        let lastSequence = historyCursor;
        for (;;) {
          for (const entry of page) {
            if (source && entry._id === source._id) {
              yield* emitSource();
              lastSequence = Math.max(lastSequence, entry.sequence);
              continue;
            }
            if (
              sourceTurn &&
              !sourceDelivered &&
              sourceTurn.sequence <= entry.sequence
            ) {
              yield* emitSource();
            }
            yield prepareContextTurn(entry, false);
            lastSequence = Math.max(lastSequence, entry.sequence);
          }
          if (loaded < HISTORY_PAGE_SIZE) break;
          try {
            const nextPage = await repository.historyPage(
              userId,
              turn.conversationId,
              lastSequence,
              turnSequence,
            );
            loaded = nextPage.length;
            if (nextPage.length === 0) break;
            const lastNext = nextPage[nextPage.length - 1]?.sequence ?? 0;
            if (lastNext <= lastSequence) break;
            page = nextPage;
          } catch {
            break;
          }
        }
      }
      yield* emitSource();
    })(firstPage);
    firstPage = [];
    let projectContext: { id: string; name: string } | null = null;
    if (turn.contextProjectId) {
      const project = await projectQueries.findOwnedById(
        turn.contextProjectId,
        context.user._id,
      );
      if (project) {
        projectContext = {
          id: String(project._id),
          name: project.name,
        };
      }
    }
    const attachments = turn.attachments ?? [];
    const currentIds = new Set(attachments.map((file) => file.id));
    const currentDocumentIds = Array.from(
      new Set(
        attachments
          .filter((file) => documentUnit(file.mimeType))
          .map((file) => file.id),
      ),
    );
    const earlierDocuments: AttachmentView[] = [];
    const seenEarlierIds = new Set<string>();
    const includeEarlierDocument = (file: AttachmentView) => {
      if (earlierDocuments.length >= MAX_EARLIER_DOCUMENTS) return;
      if (currentIds.has(file.id) || seenEarlierIds.has(file.id)) return;
      if (!documentUnit(file.mimeType)) return;
      seenEarlierIds.add(file.id);
      earlierDocuments.push(file);
    };
    const mayHaveOlderAttachments =
      Boolean(contextSummary) ||
      firstPageLoaded >= HISTORY_PAGE_SIZE ||
      firstPageFailed;
    if (mayHaveOlderAttachments) {
      const recentDocuments = await attachmentQueries.recentDocuments(
        userId,
        turn.conversationId,
        Array.from(currentIds),
        MAX_EARLIER_DOCUMENTS,
      );
      for (const file of recentDocuments) includeEarlierDocument(file);
    }
    for (const file of loadedAttachments) includeEarlierDocument(file);
    const metadataPrevious = earlierDocuments.map((file) => ({
      attachments: [file],
    }));
    const attachmentContext = attachmentVisionService.formatAttachmentMetadata(
      attachments,
      metadataPrevious,
    );
    const documentAttachmentIds = Array.from(
      new Set([
        ...currentDocumentIds,
        ...earlierDocuments.map((file) => file.id),
      ]),
    );
    const currentOrLoadedImages =
      hasImageAttachment(attachments) || loadedHasImage;
    const hasConversationImages =
      currentOrLoadedImages ||
      (mayHaveOlderAttachments &&
        (await attachmentQueries.hasAttachedImage(
          userId,
          turn.conversationId,
        )));
    const [confirmedProposals, cancelledProposals, uiActionOutcomes] =
      await Promise.all([
        taskProposalStore.findRecentConfirmed(userId, turn.conversationId),
        taskProposalStore.findRecentCancelled(userId, turn.conversationId),
        uiActionService.recentOutcomes(userId, turn.conversationId),
      ]);
    execution?.signal.throwIfAborted();
    const pageContext = await resolveContext(userId, pageContextOf(turn));
    const task =
      turn.taskOpening && pageContext?.kind === "task"
        ? await taskService.getById(pageContext.id, context.user)
        : undefined;
    const response = await agentService.chatWithMcp(
      turn.userInput,
      {
        ...context,
        replyPolicy: turn.replyPolicy,
        skillGeneration: turn.skillGeneration,
        beforeWrite: async () => {
          if (execution?.signal.aborted) {
            throw new AppError(AI_ERROR.PROVIDER_TIMEOUT);
          }
          await verifySession();
          await context.beforeWrite?.();
          if (turn.intent === "task_proposal") {
            throw new AppError(TASK_PROPOSAL_ERROR.WRITE_FORBIDDEN);
          }
          await repository.guardExecution(turn._id, turn.executionToken);
        },
      },
      {
        budget,
        conversationId: turn.conversationId,
        hasConversationImages,
        attachmentContext,
        documentAttachmentIds,
        turnId: turn._id,
        stream: execution
          ? {
              signal: execution.signal,
              emit: execution.emit,
              writer: execution.writer,
            }
          : undefined,
        replyRevision: turn.replyRevision ?? 0,
        replyUpdateReceipts: turn.replyUpdateReceipts ?? {},
        mode: turn.mode ?? "auto",
        intent: turn.intent,
        skillOpening: turn.skillOpening,
        pageContext,
        taskOpening:
          task && turn.taskOpening
            ? {
                locale: turn.taskOpening,
                title: task.title,
                status: task.status,
                priority: task.priority,
                dueDate: task.dueDate,
              }
            : undefined,
        onSkillDraft: execution
          ? (draft) => {
              skillDraft = draft;
            }
          : undefined,
        projectContext,
        timeContext:
          turn.timeContext ??
          createAgentTimeContext(
            turn.createdAt ? new Date(turn.createdAt) : new Date(),
          ),
        confirmedProposals,
        cancelledProposals,
        uiActionOutcomes,
        contextHistory: {
          summary: contextSummary,
          turns: history,
          save: (expectedCursor, next) =>
            repository.saveContextSummary(
              userId,
              turn.conversationId,
              turn._id,
              turn.executionToken,
              expectedCursor,
              next,
            ),
        },
        proposalResolution: resolution,
        documentProposalGuard:
          source?.messages.some(
            (message) =>
              message.role === "assistant" &&
              message.tool_calls?.some(
                (call) =>
                  call.type === "function" &&
                  (call.function.name === "read_attachment" ||
                    call.function.name === "search_attachment"),
              ),
          ) ?? false,
        answeredClarification:
          selectedInteraction?.kind === "clarification" &&
          selectedInteraction.status === "answered"
            ? selectedInteraction
            : undefined,
        approvedInteraction:
          selectedInteraction?.kind === "confirmation"
            ? selectedInteraction
            : undefined,
        checkpoint: async (
          messages,
          activities,
          skillsRead,
          reply,
          replyEmissions,
          developerSkillsUsed,
          suggestedReplies,
        ) => {
          latestMessages = [...messages];
          if (activities) {
            latestActivities = [...activities];
          }
          if (skillsRead) {
            latestSkillsRead = [...skillsRead];
          }
          if (reply !== undefined) {
            latestReply = reply;
          }
          if (replyEmissions !== undefined) {
            latestReplyEmissions = replyEmissions;
          }
          if (suggestedReplies !== undefined) {
            latestSuggestedReplies = suggestedReplies;
          }
          await verifySession();
          await repository.checkpoint(
            turn._id,
            messages,
            turn.executionToken,
            activities,
            skillsRead,
            reply,
            replyEmissions,
            developerSkillsUsed,
            suggestedReplies,
          );
        },
        onSkillsRead: (skillsRead) => {
          latestSkillsRead = [...skillsRead];
        },
      },
    );
    if (typeof response !== "string") {
      if ("interaction" in response) {
        latestSuggestedReplies = null;
        if (response.reply !== undefined) latestReply = response.reply;
        if (response.replyEmissions !== undefined) {
          latestReplyEmissions = response.replyEmissions;
        }
        await finish(
          turn._id,
          response.interaction.question,
          "completed",
          turn.executionToken,
          response.interaction,
          latestSkillsRead,
          undefined,
          response.reply,
          response.replyEmissions,
          null,
        );
        const completedTurn: ChatTurn = {
          ...turn,
          activities: latestActivities,
          status: "completed",
          response: response.interaction.question,
          interactions: [...(turn.interactions ?? []), response.interaction],
          skillsRead: latestSkillsRead,
          suggestedReplies: null,
          ...(response.reply ? { reply: response.reply } : {}),
        };
        const presented = response.reply
          ? replyPresentationService.forTurn(completedTurn, new Map())
          : undefined;
        return resultFor(
          completedTurn,
          presented
            ? { reply: presented.reply, text: presented.text }
            : undefined,
        );
      }
      if ("reply" in response) {
        latestReply = response.reply;
        latestReplyEmissions = response.replyEmissions;
        await finish(
          turn._id,
          response.response,
          "completed",
          turn.executionToken,
          undefined,
          latestSkillsRead,
          null,
          response.reply,
          response.replyEmissions,
          latestSuggestedReplies,
        );
        const completedTurn: ChatTurn = {
          ...turn,
          activities: latestActivities,
          status: "completed",
          response: response.response,
          skillsRead: latestSkillsRead,
          reply: response.reply,
          suggestedReplies: latestSuggestedReplies ?? null,
        };
        const presented = replyPresentationService.forTurn(
          completedTurn,
          new Map(),
          new Map(),
        );
        return resultFor(completedTurn, {
          reply: presented.reply,
          text: presented.text,
        });
      }
      if ("surfaceSpec" in response) {
        const storedSurface = uiPresentationService.toStoredUiSurface(
          response.surfaceSpec,
          "readonly",
        );
        const storedResponse =
          response.companionText || response.surfaceSpec.fallbackText;
        await finish(
          turn._id,
          storedResponse,
          "completed",
          turn.executionToken,
          undefined,
          latestSkillsRead,
          storedSurface,
          undefined,
          undefined,
          latestSuggestedReplies,
        );
        const completedTurn: ChatTurn = {
          ...turn,
          activities: latestActivities,
          status: "completed",
          response: storedResponse,
          skillsRead: latestSkillsRead,
          uiSurface: storedSurface,
          suggestedReplies: latestSuggestedReplies ?? null,
        };
        const envelope = uiPresentationService.forTurn(completedTurn);
        return resultFor(completedTurn, {
          surface: envelope.surface,
          text: envelope.text,
          companionText: envelope.companionText,
        });
      }
      if ("interactiveSurface" in response) {
        const storedSurface = response.interactiveSurface;
        if (
          storedSurface.catalogId === UI_INTERACTIVE_V2_CATALOG_ID ||
          (storedSurface.catalogId === UI_INTERACTIVE_V3_CATALOG_ID &&
            Object.keys(storedSurface.spec.forms).length > 0)
        ) {
          latestSuggestedReplies = null;
        }
        const storedResponse =
          response.companionText || storedSurface.spec.fallbackText;
        await finish(
          turn._id,
          storedResponse,
          "completed",
          turn.executionToken,
          undefined,
          latestSkillsRead,
          storedSurface,
          undefined,
          undefined,
          latestSuggestedReplies,
        );
        const completedTurn: ChatTurn = {
          ...turn,
          activities: latestActivities,
          status: "completed",
          response: storedResponse,
          skillsRead: latestSkillsRead,
          uiSurface: storedSurface,
          suggestedReplies: latestSuggestedReplies ?? null,
        };
        const envelope = uiPresentationService.forTurn(
          completedTurn,
          undefined,
          new Map(),
        );
        return resultFor(completedTurn, {
          surface: envelope.surface,
          actionBindings: envelope.actionBindings,
          text: envelope.text,
          companionText: envelope.companionText,
        });
      }
      if ("proposalItems" in response) {
        latestSuggestedReplies = null;
        await verifySession();
        let preparedItems: ProposalItem[];
        try {
          preparedItems = await taskProposalGenerationService.prepare(
            response.proposalItems,
            context,
          );
        } catch {
          const guidance =
            "Đề xuất công việc không hợp lệ. Vui lòng thử lại với các thông tin rõ ràng hơn.";
          await finish(
            turn._id,
            guidance,
            "completed",
            turn.executionToken,
            undefined,
            latestSkillsRead,
            undefined,
            undefined,
            undefined,
            null,
          );
          return resultFor({
            ...turn,
            activities: latestActivities,
            status: "completed",
            response: guidance,
            skillsRead: latestSkillsRead,
            suggestedReplies: null,
          });
        }
        const storedSurface = response.presentation
          ? uiPresentationService.toStoredUiSurface(
              response.presentation,
              "proposal",
            )
          : undefined;
        const finalResponse =
          response.companionText ||
          response.text ||
          "Tôi đã tạo đề xuất các công việc cho bạn. Vui lòng xem lại và xác nhận.";
        const replyState = response.partialReply
          ? {
              buildReply: (proposalId: string): StoredReply => {
                const builder = createReplyBuilder(
                  response.partialReply,
                  response.replyEmissions ?? {},
                );
                const proposalSurface = storedSurface ?? {
                  catalogId: UI_COMPOSITION_CATALOG_ID,
                  surfaceId: randomUUID(),
                  spec: {
                    fallbackText: finalResponse,
                    components: [{ id: "root", component: "TaskProposalForm" }],
                    displayData: {},
                  },
                };
                return builder.appendSurface(
                  proposalSurface,
                  response.proposalToolCallId ?? `proposal:${proposalId}`,
                  proposalId,
                );
              },
              replyEmissions: response.replyEmissions ?? {},
            }
          : undefined;
        if (execution) {
          execution.signal.throwIfAborted();
          await execution.writer?.flush();
        }
        await verifySession();
        let finalizedSnapshot: TurnSnapshot | undefined;
        const proposal = await repository.finishWithProposal(
          turn._id,
          turn.executionToken,
          preparedItems,
          finalResponse,
          latestSkillsRead,
          storedSurface,
          execution
            ? async (created, session) => {
                execution.signal.throwIfAborted();
                const activities = [
                  ...latestActivities,
                  ...projectPersistedProposal(created),
                ];
                const builtReply = replyState?.buildReply(created.proposalId);
                const view = toProposalView(created);
                const envelope = builtReply
                  ? replyPresentationService.forTurn(
                      {
                        ...turn,
                        response: finalResponse,
                        reply: builtReply,
                        proposalId: created.proposalId,
                      },
                      new Map([[created.proposalId, view]]),
                    )
                  : uiPresentationService.forTurn(
                      {
                        ...turn,
                        response: finalResponse,
                        uiSurface: storedSurface,
                      },
                      view,
                    );
                const finalized = await chatStreamRepository.finishInSession(
                  turn._id,
                  turn.executionToken,
                  {
                    status: "completed",
                    proposalId: created.proposalId,
                    uiSurface: storedSurface,
                    suggestedReplies: null,
                    ...(builtReply ? { reply: builtReply } : {}),
                    ...(replyState?.replyEmissions
                      ? { replyEmissions: replyState.replyEmissions }
                      : {}),
                    result: {
                      ...resultFor(
                        {
                          ...turn,
                          status: "completed",
                          response: finalResponse,
                          activities,
                          skillsRead: latestSkillsRead,
                        },
                        envelope,
                      ),
                      response: envelope.text,
                      status: "completed",
                    },
                  },
                  session,
                );
                if (finalized.status !== "completed") {
                  // Roll back the draft as well as terminalization; the runner will
                  // persist the stopped outcome outside this transaction.
                  throw new Error(
                    finalized.status === "timed_out"
                      ? "deadline_exceeded"
                      : "user_cancelled",
                  );
                }
                finalizedSnapshot = finalized;
              }
            : undefined,
          replyState,
        );
        if (execution && !proposal)
          throw new AppError(AI_ERROR.PROVIDER_TIMEOUT);
        if (proposal)
          latestActivities = [
            ...latestActivities,
            ...projectPersistedProposal(proposal),
          ];
        const builtFinalReply =
          proposal && replyState
            ? replyState.buildReply(proposal.proposalId)
            : undefined;
        const completedTurn: ChatTurn = {
          ...turn,
          activities: latestActivities,
          status: "completed",
          response: finalResponse,
          skillsRead: latestSkillsRead,
          suggestedReplies: null,
          ...(storedSurface ? { uiSurface: storedSurface } : {}),
          ...(builtFinalReply ? { reply: builtFinalReply } : {}),
        };
        const envelope = proposal
          ? builtFinalReply
            ? replyPresentationService.forTurn(
                completedTurn,
                new Map([[proposal.proposalId, toProposalView(proposal)]]),
              )
            : uiPresentationService.forTurn(
                completedTurn,
                toProposalView(proposal),
              )
          : undefined;
        const finalResult = resultFor(
          completedTurn,
          envelope
            ? {
                reply:
                  "reply" in envelope
                    ? (envelope as ReplyTurnPresentation).reply
                    : undefined,
                surface: envelope.surface,
                proposal: envelope.proposal,
                a2ui: envelope.a2ui,
                text: envelope.text,
              }
            : undefined,
        );
        if (execution && proposal) {
          const snapshot = finalizedSnapshot ?? toSnapshot(completedTurn);
          await chatStreamRepository.postFinishNotification(
            turn._id,
            {
              status: "completed",
              result: snapshot.result ?? {
                ...finalResult,
                status: "completed",
              },
            },
            snapshot,
          );
        }
        return finalResult;
      }
    }
    await finish(
      turn._id,
      response,
      "completed",
      turn.executionToken,
      undefined,
      latestSkillsRead,
      undefined,
      undefined,
      undefined,
      latestSuggestedReplies,
    );
    return resultFor({
      ...turn,
      activities: latestActivities,
      status: "completed",
      response,
      skillsRead: latestSkillsRead,
      suggestedReplies: latestSuggestedReplies ?? null,
    });
  } catch (error) {
    if (execution) throw error;
    if (
      error instanceof AppError &&
      (error.code === AI_QUOTA_ERROR.EXCEEDED.code ||
        error.code === AI_QUOTA_ERROR.UNAVAILABLE.code)
    ) {
      throw error;
    }
    latestSuggestedReplies = null;
    const response = interruptedReply(latestMessages);
    await finish(
      turn._id,
      response,
      "failed",
      turn.executionToken,
      undefined,
      latestSkillsRead,
      undefined,
      undefined,
      undefined,
      null,
    );
    console.warn({
      event: "chat_turn_failed",
      requestId: context.requestId,
      code: error instanceof AppError ? error.code : "INTERNAL_ERROR",
    });
    return resultFor({
      ...turn,
      activities: latestActivities,
      status: "failed",
      response,
      skillsRead: latestSkillsRead,
      suggestedReplies: null,
    });
  }
}

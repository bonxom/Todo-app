import type { InteractionSelection } from "../types/IChatTurn.js";
import type { ProposalIntent } from "../../a2ui/index.js";
import type { Request, Response } from "express";
import { createMcpContext } from "../../mcp/index.js";
import { conversationService } from "../conversations/services/conversationService.js";
import { conversationContextService } from "../conversations/services/conversationContextService.js";
import { aiService } from "../agent/services/aiService.js";
import { isTaskProposalsEnabled } from "../../a2ui/index.js";
import { resolveReplyControls } from "../../../shared/libs/replyControlPort.js";
import {
  UI_SKILL_IDS,
  isBlockMessagesEnabled,
  isProgressiveUiEnabled,
  isSurfaceUpdatesEnabled,
  isUiCompositionEnabled,
  isUiContextualActionsEnabled,
  isUiFormsEnabled,
  isUiInteractiveEnabled,
} from "../../a2ui/index.js";
import { getSkillRegistry } from "../../skills/index.js";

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

export const openTaskConversation = async (req: Request, res: Response) => {
  const locale = req.validatedBody!.locale as "vi" | "en";
  res.json({
    data: await conversationService.openTask(
      String(req.params.id),
      locale,
      createMcpContext(req),
    ),
  });
};
export const generateTasksWithRequirement = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const body = req.validatedBody as Record<string, unknown>;
  const tasks = await aiService.generateTasks(
    body.userRequirement as string,
    req.user!._id,
  );
  res.status(201).json({
    success: true,
    message: "3 tasks generated successfully",
    data: tasks,
  });
};

export const responseToUser = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const body = req.validatedBody as Record<string, unknown>;
  const content = await aiService.chatResponse(
    body.userInput as string,
    String(req.user!._id),
  );
  res.status(200).json({
    success: true,
    message: "Response generated successfully",
    data: content,
  });
};

export const chatWithMcp = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const body = req.validatedBody as Record<string, unknown>;
  const result = await conversationService.send(
    {
      userInput: body.userInput as string,
      conversationId: body.conversationId as string,
      requestId: body.requestId as string,
      mode: body.mode as "auto" | "ask",
      intent: body.intent as ProposalIntent | undefined,
      selection: body.selection as InteractionSelection | undefined,
      attachmentIds: body.attachmentIds as string[] | undefined,
      timeZone: body.timeZone as string | undefined,
    },
    createMcpContext(req, ["tasks:write"]),
  );
  res.status(200).json({
    success: result.status !== "failed",
    message: "Chat response",
    ...result,
  });
};

export const createConversation = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { conversationId, projectId } = req.validatedBody as {
    conversationId: string;
    projectId?: string;
  };
  const conversation = await conversationService.create(
    String(req.user!._id),
    conversationId,
    projectId,
  );
  res.status(201).json({ conversationId: conversation._id });
};

export const getConversation = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const conversation = await conversationService.get(
    String(req.user!._id),
    req.validatedParams?.conversationId,
    req.validatedQuery?.before as number | undefined,
  );
  res.json({ data: conversation });
};

export const listConversations = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = (req.validatedQuery ?? {}) as {
    cursor?: string;
    limit?: number;
    search?: string;
  };
  const { items, nextCursor, hasMore } = await conversationService.list(
    String(req.user!._id),
    query,
  );
  res.json({
    data: items.map(({ _id, title, updatedAt, contextProjectId }) => ({
      id: _id,
      title,
      updatedAt,
      projectId: contextProjectId ? String(contextProjectId) : null,
    })),
    pageInfo: {
      nextCursor,
      hasMore,
    },
  });
};

export const getConversationCapabilities = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const skillAvailable = await uiCompositionSkillAvailable();
  const interactiveUi =
    isUiCompositionEnabled(skillAvailable) &&
    isUiInteractiveEnabled(skillAvailable);
  const uiForms = interactiveUi && isUiFormsEnabled(skillAvailable);
  const contextualActions =
    uiForms && isUiContextualActionsEnabled(skillAvailable);
  const replyControls = await resolveReplyControls(String(req.user!._id));
  res.json({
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
  });
};

export const updateConversationContext = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const conversationId = req.validatedParams!.conversationId as string;
  const { projectId } = req.validatedBody as { projectId: string | null };
  const data = await conversationContextService.update(
    String(req.user!._id),
    conversationId,
    projectId,
  );
  res.json({ data });
};

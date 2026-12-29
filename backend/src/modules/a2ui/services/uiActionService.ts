import {
  isUiCompositionEnabled,
  isUiContextualActionsEnabled,
  isUiFormsEnabled,
  isUiInteractiveEnabled,
} from "../config/composition.js";
import { AppError } from "../../../shared/errors/AppError.js";
import { COMMON_ERROR } from "../../../shared/errors/commonErrors.js";
import { UI_ACTION_ERROR } from "../../../shared/errors/definitions/A2UI/uiActionErrors.js";
import { taskCommandRepository } from "../../tasks/index.js";
import {
  UI_INTERACTIVE_CATALOG_ID,
  type UiActionBinding,
  type UiActionInput,
  type UiActionLocation,
  type UiActionName,
  type UiActionOutcome,
  type UiActionResult,
} from "../types/IUiAction.js";
import {
  UI_INTERACTIVE_V2_CATALOG_ID,
  type UiFormResult,
} from "../types/IUiForm.js";
import {
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualActionResult,
  type ContextualSubmitInput,
} from "../types/IContextualUi.js";
import type { IUserDocument } from "../../users/index.js";
import { storedContextualSurfaceSchema } from "../validations/contextualUiValidation.js";
import { storedFormSurfaceSchema } from "../validations/formUiValidation.js";
import { storedInteractiveSurfaceSchema } from "../validations/interactiveUiValidation.js";
import {
  type UiActionBody,
  v1UiActionBodySchema,
} from "../validations/uiActionValidation.js";
import { getA2uiChatPort } from "../a2ui.ports.js";
import {
  taskDtoSchema,
  TaskCommandError,
  taskCommandService,
  type TaskCommandOutput,
} from "../../tasks/index.js";
import { contextualActionService } from "./contextualActionService.js";
import { formActionService } from "./formActionService.js";
import {
  assertPersonalUiAccount,
  personalUiBeforeWrite,
} from "../personalAccess.js";

type ActionHandler = (
  binding: UiActionBinding,
  location: UiActionLocation,
  input: UiActionInput,
  user: IUserDocument,
) => Promise<TaskCommandOutput>;

const ACTION_HANDLERS: Record<UiActionName, ActionHandler> = {
  "task.complete": (binding, location, input, user) =>
    taskCommandService.update(
      {
        taskId: binding.taskId,
        changes: { status: "completed" },
        idempotencyKey: `ui_${input.requestId}`,
      },
      {
        user,
        requestId: input.requestId,
        beforeWrite: personalUiBeforeWrite(user),
        origin: {
          channel: "a2ui",
          conversationId: location.conversationId,
          turnId: location.turnId,
          surfaceId: location.surfaceId,
          actionId: binding.id,
        },
      },
    ),
};

const isTransactionUnavailable = (error: unknown): boolean =>
  error instanceof Error &&
  (error.message.includes(
    "Transaction numbers are only allowed on a replica set",
  ) ||
    error.message.includes("transactions are not supported"));

async function executeUiAction(
  location: UiActionLocation,
  rawInput: UiActionInput,
  user: IUserDocument,
): Promise<UiActionResult>;
async function executeUiAction(
  location: UiActionLocation,
  rawInput: UiActionBody | Record<string, unknown>,
  user: IUserDocument,
): Promise<UiActionResult | UiFormResult | ContextualActionResult>;
async function executeUiAction(
  location: UiActionLocation,
  rawInput: UiActionBody | UiActionInput | Record<string, unknown>,
  user: IUserDocument,
): Promise<UiActionResult | UiFormResult | ContextualActionResult> {
  assertPersonalUiAccount(user);

  if (!isUiCompositionEnabled() || !isUiInteractiveEnabled()) {
    throw new AppError(UI_ACTION_ERROR.DISABLED);
  }

  const rawActionId =
    rawInput !== null &&
    typeof rawInput === "object" &&
    typeof (rawInput as { actionId?: unknown }).actionId === "string"
      ? (rawInput as { actionId: string }).actionId
      : undefined;
  if (!rawActionId) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
  }

  const userId = String(user._id);
  const port = getA2uiChatPort();
  const [conversation, turn] = await Promise.all([
    port.getConversation(userId, location.conversationId),
    port.findActiveTurn(userId, location.conversationId, location.turnId),
  ]);

  if (!conversation || !turn) {
    throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
  }

  if (turn.status !== "completed") {
    throw new AppError(UI_ACTION_ERROR.TURN_NOT_COMPLETED);
  }

  const targetSurface = port.findReplySurface(turn, location.surfaceId);
  if (!targetSurface) {
    throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
  }

  if (
    (targetSurface as { catalogId?: string }).catalogId ===
    UI_INTERACTIVE_V3_CATALOG_ID
  ) {
    if (!isUiContextualActionsEnabled()) {
      throw new AppError(UI_ACTION_ERROR.DISABLED);
    }

    const parsedContextual =
      storedContextualSurfaceSchema.safeParse(targetSurface);
    if (!parsedContextual.success) {
      throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
    }

    const binding = parsedContextual.data.actionBindings.find(
      (item) => item.id === rawActionId,
    );
    if (!binding) {
      throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
    }

    return contextualActionService.execute(
      parsedContextual.data,
      binding,
      rawInput as ContextualSubmitInput,
      location,
      user,
    );
  }

  if (targetSurface.catalogId === UI_INTERACTIVE_V2_CATALOG_ID) {
    if (!isUiFormsEnabled()) {
      throw new AppError(UI_ACTION_ERROR.DISABLED);
    }

    const parsedFormSurface = storedFormSurfaceSchema.safeParse(targetSurface);
    if (!parsedFormSurface.success) {
      throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
    }

    const binding = parsedFormSurface.data.actionBindings.find(
      (item) => item.id === rawActionId,
    );
    if (!binding) {
      throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
    }

    const formDef = parsedFormSurface.data.spec.forms[binding.formKey];
    if (!formDef) {
      throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
    }

    return formActionService.execute(
      binding,
      formDef,
      rawInput,
      location,
      user,
    );
  }

  if (targetSurface.catalogId !== UI_INTERACTIVE_CATALOG_ID) {
    throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
  }

  const parsedSurface = storedInteractiveSurfaceSchema.safeParse(targetSurface);
  if (!parsedSurface.success) {
    throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
  }

  const binding = parsedSurface.data.actionBindings.find(
    (item) => item.id === rawActionId,
  );
  if (!binding) {
    throw new AppError(UI_ACTION_ERROR.NOT_FOUND);
  }

  const parsedV1Input = v1UiActionBodySchema.safeParse(rawInput);
  if (!parsedV1Input.success) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
      details: parsedV1Input.error.issues.map((issue) => ({
        fieldName: issue.path.join(".") || "body",
        message: issue.message,
      })),
    });
  }
  const input: UiActionInput = parsedV1Input.data;

  const handler = Object.prototype.hasOwnProperty.call(
    ACTION_HANDLERS,
    binding.name,
  )
    ? ACTION_HANDLERS[binding.name]
    : undefined;
  if (!handler) {
    throw new AppError(UI_ACTION_ERROR.UNSUPPORTED_ACTION);
  }

  try {
    const output = await handler(binding, location, input, user);
    return {
      requestId: input.requestId,
      actionId: binding.id,
      outcome: "succeeded",
      task: output.task,
    };
  } catch (error) {
    if (error instanceof TaskCommandError) {
      if (error.code === "IDEMPOTENCY_CONFLICT") {
        throw new AppError(UI_ACTION_ERROR.REQUEST_CONFLICT, {
          cause: error,
        });
      }
      if (error.code === "FORBIDDEN") {
        throw new AppError(UI_ACTION_ERROR.USER_ACCOUNT_ONLY, {
          cause: error,
        });
      }
    }
    if (isTransactionUnavailable(error)) {
      throw new AppError(UI_ACTION_ERROR.TRANSACTION_UNAVAILABLE, {
        cause: error,
      });
    }
    throw error;
  }
}

export const uiActionService = {
  execute: executeUiAction,

  async recentOutcomes(
    userId: string,
    conversationId: string,
  ): Promise<UiActionOutcome[]> {
    const receipts = await taskCommandRepository.findRecentByUiOrigin(
      userId,
      conversationId,
      3,
    );

    const outcomes: UiActionOutcome[] = [];
    for (const receipt of receipts) {
      if (
        receipt.origin?.channel !== "a2ui" ||
        receipt.origin.conversationId !== conversationId
      ) {
        continue;
      }
      const parsedTask = taskDtoSchema.safeParse(receipt.output?.task);
      if (!parsedTask.success) continue;

      const committedAt =
        receipt.createdAt instanceof Date
          ? receipt.createdAt.toISOString()
          : new Date(receipt.createdAt).toISOString();

      outcomes.push({
        requestId: receipt.requestId,
        actionId: receipt.origin.actionId,
        outcome: "succeeded",
        task: parsedTask.data,
        turnId: receipt.origin.turnId,
        surfaceId: receipt.origin.surfaceId,
        committedAt,
      });
    }
    return outcomes;
  },
};

import { createHash } from "node:crypto";
import { isUiContextualActionsEnabled } from "../../config/A2UI/composition.js";
import { AppError } from "../../src/shared/errors/AppError.js";
import { COMMON_ERROR } from "../../src/shared/errors/commonErrors.js";
import { TASK_ERROR } from "../../error/definitions/taskErrors.js";
import { UI_ACTION_ERROR } from "../../error/definitions/A2UI/uiActionErrors.js";
import {
  contextualActionRepository,
  buildContextualAttemptId,
  buildContextualClaimId,
  type ContextualAdmittedAttempt,
  type ContextualAttemptRejection,
  type ContextualActionScope,
} from "../../repositories/A2UI/contextualActionRepository.js";
import { taskCommandRepository } from "../../repositories/taskCommandRepository.js";
import type { IUserDocument } from "../../src/modules/users/index.js";
import type { UiCommandOrigin } from "../../types/ITaskCommand.js";
import type {
  ContextualActionBinding,
  ContextualActionLocation,
  ContextualActionResolution,
  ContextualActionResult,
  ContextualFrozenSubmission,
  ContextualSubmitInput,
  StoredContextualSurface,
} from "../../types/A2UI/IContextualUi.js";
import { contextualActionResultSchema } from "../../validations/A2UI/contextualUiValidation.js";
import { categoryService } from "../../src/modules/categories/index.js";
import { projectService } from "../../src/modules/projects/index.js";
import { TaskCommandError } from "../taskCommandService.js";
import { taskService } from "../taskService.js";
import {
  canonicalWorkspaceValue,
  computeWorkspaceEntityStepFingerprint,
  computeWorkspaceTaskStepFingerprint,
  deriveWorkspaceEntityReceiptId,
  deriveWorkspaceStepIdempotencyKey,
  deriveWorkspaceTaskReceiptId,
  workspaceCommandService,
  type WorkspaceStepFailureEvidence,
} from "../workspaceCommandService.js";
import { mapContextualSubmission } from "./contextualUiService.js";

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

const isTransactionUnavailable = (error: unknown): boolean =>
  error instanceof Error &&
  (error.message.includes(
    "Transaction numbers are only allowed on a replica set",
  ) ||
    error.message.includes("transactions are not supported"));

const isOneShotBinding = (binding: ContextualActionBinding): boolean =>
  binding.mode === "fixed" || binding.name.endsWith(".create");

const buildOrigin = (
  scope: Pick<
    ContextualActionScope,
    "conversationId" | "turnId" | "surfaceId" | "actionId"
  >,
): UiCommandOrigin => ({
  channel: "a2ui",
  conversationId: scope.conversationId,
  turnId: scope.turnId,
  surfaceId: scope.surfaceId,
  actionId: scope.actionId,
});

const reconstructRejectionError = (
  rejection: ContextualAttemptRejection,
): AppError => {
  const details = rejection.fieldErrors
    ? Object.entries(rejection.fieldErrors).map(([fieldKey, message]) => ({
        fieldName: `values.${fieldKey}`,
        message,
      }))
    : undefined;
  return new AppError(
    {
      code: rejection.code,
      message: rejection.message,
      statusCode: rejection.statusCode,
    },
    details && details.length > 0 ? { details } : undefined,
  );
};

const toSafeRejection = (
  requestId: string,
  error: unknown,
): { rejection: ContextualAttemptRejection; clientError: AppError } => {
  if (error instanceof AppError) {
    const fieldErrors: Record<string, string> = {};
    if (Array.isArray(error.details)) {
      for (const detail of error.details) {
        if (
          typeof detail?.fieldName === "string" &&
          detail.fieldName.startsWith("values.") &&
          typeof detail.message === "string"
        ) {
          fieldErrors[detail.fieldName.slice("values.".length)] =
            detail.message;
        }
      }
    }
    const requiresBaselineRecovery =
      error.code === TASK_ERROR.VERSION_CONFLICT.code;
    return {
      rejection: {
        requestId,
        code: error.code,
        statusCode: error.statusCode,
        message: error.message.slice(0, 300),
        ...(Object.keys(fieldErrors).length > 0 ? { fieldErrors } : {}),
        ...(requiresBaselineRecovery ? { requiresBaselineRecovery: true } : {}),
      },
      clientError: error,
    };
  }

  if (error instanceof TaskCommandError) {
    const statusCode =
      error.code === "FORBIDDEN" ? 403 : error.code === "NOT_FOUND" ? 404 : 400;
    const clientError = new AppError({
      code: error.code,
      message: error.message,
      statusCode,
    });
    return {
      rejection: {
        requestId,
        code: error.code,
        statusCode,
        message: error.message.slice(0, 300),
      },
      clientError,
    };
  }

  const clientError = new AppError(COMMON_ERROR.INVALID_PAYLOAD);
  return {
    rejection: {
      requestId,
      code: clientError.code,
      statusCode: clientError.statusCode,
      message: clientError.message,
    },
    clientError,
  };
};

async function reconcileCommittedReceipt(
  attempt: ContextualAdmittedAttempt,
  user?: IUserDocument,
): Promise<{ result: ContextualActionResult; committedAt: string } | null> {
  const batchKey = `ui_ctx_${attempt.requestId}`;
  const origin = buildOrigin(attempt.scope);
  const expectedOriginCanonical = canonicalWorkspaceValue(origin);

  if (
    attempt.command.action === "task.create" ||
    attempt.command.action === "task.update" ||
    attempt.command.action === "task.delete"
  ) {
    const stepIdempotencyKey = deriveWorkspaceStepIdempotencyKey(
      batchKey,
      "action",
    );
    const receiptId = deriveWorkspaceTaskReceiptId(
      attempt.scope.userId,
      batchKey,
      "action",
    );
    const receipt = await taskCommandRepository.findReceipt(receiptId);
    if (!receipt) return null;

    const expectedOp = attempt.command.action.slice(5);
    const expectedFingerprint = computeWorkspaceTaskStepFingerprint(
      attempt.command,
      stepIdempotencyKey,
    );

    if (
      receipt.userId !== attempt.scope.userId ||
      receipt.operation !== expectedOp ||
      receipt.fingerprint !== expectedFingerprint ||
      canonicalWorkspaceValue(receipt.origin ?? null) !==
        expectedOriginCanonical
    ) {
      return null;
    }

    if (attempt.command.action !== "task.delete" && user) {
      await taskService.getById(receipt.taskId, user);
    }

    const result = contextualActionResultSchema.parse({
      requestId: attempt.requestId,
      actionId: attempt.scope.actionId,
      kind: attempt.command.action,
      result: {
        outcome: "succeeded",
        results: [
          {
            key: "action",
            action: attempt.command.action,
            resource: receipt.output.task,
            ...(attempt.command.action === "task.delete"
              ? { deleted: true }
              : {}),
          },
        ],
      },
    });
    const committedAt =
      receipt.createdAt instanceof Date
        ? receipt.createdAt.toISOString()
        : new Date(receipt.createdAt).toISOString();
    return { result, committedAt };
  }

  // Project or Category command receipt
  const kind = attempt.command.action.startsWith("project.")
    ? "project"
    : "category";
  const receiptId = deriveWorkspaceEntityReceiptId(
    attempt.scope.userId,
    batchKey,
    "action",
  );
  const receipt = await taskCommandRepository.findResourceReceipt(receiptId);
  if (!receipt) return null;

  const expectedFingerprint = computeWorkspaceEntityStepFingerprint(
    attempt.command,
  );
  if (
    receipt.userId !== attempt.scope.userId ||
    receipt.resourceKind !== kind ||
    receipt.operation !== attempt.command.action ||
    receipt.fingerprint !== expectedFingerprint ||
    canonicalWorkspaceValue(receipt.origin ?? null) !== expectedOriginCanonical
  ) {
    return null;
  }

  if (!attempt.command.action.endsWith(".delete") && user) {
    const deletedLater = await taskCommandRepository.findResourceDeletion(
      kind,
      receipt.resourceId,
      attempt.scope.userId,
    );
    if (!deletedLater) {
      if (kind === "project") {
        await projectService.getById(receipt.resourceId, user);
      } else {
        await categoryService.getById(receipt.resourceId, user);
      }
    }
  }

  const result = contextualActionResultSchema.parse({
    requestId: attempt.requestId,
    actionId: attempt.scope.actionId,
    kind: attempt.command.action,
    result: {
      outcome: "succeeded",
      results: [receipt.resourceOutput],
    },
  });
  const committedAt =
    receipt.createdAt instanceof Date
      ? receipt.createdAt.toISOString()
      : new Date(receipt.createdAt).toISOString();
  return { result, committedAt };
}

export const contextualActionService = {
  async execute(
    stored: StoredContextualSurface,
    binding: ContextualActionBinding,
    rawInput: ContextualSubmitInput,
    location: ContextualActionLocation,
    user: IUserDocument,
  ): Promise<ContextualActionResult> {
    if (user.role !== "USER") {
      throw new AppError(UI_ACTION_ERROR.USER_ACCOUNT_ONLY);
    }
    if (!isUiContextualActionsEnabled()) {
      throw new AppError(UI_ACTION_ERROR.DISABLED);
    }

    const command = mapContextualSubmission(stored, binding, rawInput);
    const oneShot = isOneShotBinding(binding);
    const frozen: ContextualFrozenSubmission = {
      requestId: rawInput.requestId,
      ...(rawInput.values !== undefined ? { values: rawInput.values } : {}),
      ...(rawInput.baseUpdatedAt !== undefined
        ? { baseUpdatedAt: rawInput.baseUpdatedAt }
        : {}),
    };

    const scope: ContextualActionScope = {
      userId: String(user._id),
      conversationId: location.conversationId,
      turnId: location.turnId,
      surfaceId: location.surfaceId,
      actionId: binding.id,
    };

    const fingerprint = sha256(
      canonicalWorkspaceValue({
        bindingId: binding.id,
        action: binding.name,
        command,
        values: frozen.values ?? null,
        baseUpdatedAt: frozen.baseUpdatedAt ?? null,
      }),
    );

    const admitOnce = () =>
      contextualActionRepository.admit({
        scope,
        actionName: binding.name,
        oneShot,
        requestId: rawInput.requestId,
        fingerprint,
        command,
        frozen,
      });

    let admission;
    try {
      admission = await admitOnce();
    } catch (error) {
      if (isTransactionUnavailable(error)) {
        throw new AppError(UI_ACTION_ERROR.TRANSACTION_UNAVAILABLE, {
          cause: error,
        });
      }
      throw error;
    }

    if (admission.decision === "in-progress") {
      // Reconcile if the active attempt actually committed in the business receipt store
      try {
        const reconciled = await reconcileCommittedReceipt(
          admission.activeAttempt,
          user,
        );
        if (reconciled) {
          await contextualActionRepository.finishCommitted(
            admission.activeAttempt,
            reconciled.result,
            reconciled.committedAt,
          );
          if (oneShot) {
            throw new AppError(UI_ACTION_ERROR.REQUEST_CONFLICT, {
              message: "This action has already been completed.",
            });
          }
          // Repeatable edit form can now admit the new explicit request
          admission = await admitOnce();
        } else {
          throw new AppError(UI_ACTION_ERROR.REQUEST_CONFLICT, {
            message: "This action already has an unresolved submission.",
          });
        }
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(UI_ACTION_ERROR.REQUEST_CONFLICT, {
          message: "This action already has an unresolved submission.",
          cause: error,
        });
      }
    }

    if (admission.decision === "conflict") {
      throw new AppError(UI_ACTION_ERROR.REQUEST_CONFLICT);
    }
    if (admission.decision === "already-committed") {
      throw new AppError(UI_ACTION_ERROR.REQUEST_CONFLICT, {
        message: "This action has already been completed.",
      });
    }
    if (admission.decision === "committed") {
      return admission.result;
    }
    if (admission.decision === "rejected") {
      throw reconstructRejectionError(admission.rejection);
    }
    if (admission.decision === "in-progress") {
      throw new AppError(UI_ACTION_ERROR.REQUEST_CONFLICT, {
        message: "This action already has an unresolved submission.",
      });
    }

    const attempt = admission.attempt;

    // On exact resume, check authoritative business receipt before executing again
    if (admission.decision === "resume") {
      try {
        const reconciled = await reconcileCommittedReceipt(attempt, user);
        if (reconciled) {
          await contextualActionRepository
            .finishCommitted(attempt, reconciled.result, reconciled.committedAt)
            .catch(() => {});
          return reconciled.result;
        }
      } catch (error) {
        if (error instanceof AppError) throw error;
        await contextualActionRepository
          .markUncertain(
            attempt,
            "Unable to reconcile prior action status. Retry the same request.",
          )
          .catch(() => {});
        throw new AppError(UI_ACTION_ERROR.EXECUTION_UNCERTAIN, {
          cause: error,
        });
      }
    }

    // Phase 2: Execute frozen command via existing workspaceCommandService
    const origin = buildOrigin(scope);
    let stepFailure: WorkspaceStepFailureEvidence | undefined;
    let batchResult;
    try {
      batchResult = await workspaceCommandService.execute(
        {
          idempotencyKey: `ui_ctx_${attempt.requestId}`,
          commands: [attempt.command],
        },
        {
          user,
          requestId: attempt.requestId,
          origin,
          beforeWrite: () =>
            contextualActionRepository.assertCurrentAttempt(attempt),
        },
        {
          onStepFailure: (evidence) => {
            stepFailure = evidence;
          },
        },
      );
    } catch (error) {
      if (isTransactionUnavailable(error)) {
        throw new AppError(UI_ACTION_ERROR.TRANSACTION_UNAVAILABLE, {
          cause: error,
        });
      }
      // Check whether the business receipt committed despite the outer exception
      try {
        const reconciled = await reconcileCommittedReceipt(attempt, user);
        if (reconciled) {
          await contextualActionRepository
            .finishCommitted(attempt, reconciled.result, reconciled.committedAt)
            .catch(() => {});
          return reconciled.result;
        }
      } catch {
        // Keep uncertain conservatively
      }
      await contextualActionRepository
        .markUncertain(
          attempt,
          "Unable to confirm whether this action completed.",
        )
        .catch(() => {});
      throw new AppError(UI_ACTION_ERROR.EXECUTION_UNCERTAIN, { cause: error });
    }

    if (
      batchResult.outcome === "succeeded" &&
      batchResult.results.length === 1
    ) {
      const parsedResult = contextualActionResultSchema.safeParse({
        requestId: attempt.requestId,
        actionId: binding.id,
        kind: binding.name,
        result: {
          outcome: "succeeded",
          results: [batchResult.results[0]],
        },
      });
      if (!parsedResult.success) {
        await contextualActionRepository
          .markUncertain(attempt, "Action returned an unexpected result shape.")
          .catch(() => {});
        throw new AppError(UI_ACTION_ERROR.EXECUTION_UNCERTAIN);
      }
      const committedAt = new Date().toISOString();
      await contextualActionRepository
        .finishCommitted(attempt, parsedResult.data, committedAt)
        .catch(() => {});
      return parsedResult.data;
    }

    // Outcome was partial or empty: never infer zero effects without definitive provenance.
    // First check authoritative business receipt in case commit succeeded before failure.
    try {
      const reconciled = await reconcileCommittedReceipt(attempt, user);
      if (reconciled) {
        await contextualActionRepository
          .finishCommitted(attempt, reconciled.result, reconciled.committedAt)
          .catch(() => {});
        return reconciled.result;
      }
    } catch {
      // Receipt store unavailable -> stay uncertain
      await contextualActionRepository
        .markUncertain(
          attempt,
          "Unable to confirm whether this action completed.",
        )
        .catch(() => {});
      throw new AppError(UI_ACTION_ERROR.EXECUTION_UNCERTAIN);
    }

    // If a stale worker was fenced by assertCurrentAttempt, do not touch the active claim
    if (
      stepFailure?.error instanceof AppError &&
      stepFailure.error.code === UI_ACTION_ERROR.REQUEST_CONFLICT.code
    ) {
      throw stepFailure.error;
    }

    if (stepFailure?.commitDisposition === "definitive-zero-effect") {
      const { rejection, clientError } = toSafeRejection(
        attempt.requestId,
        stepFailure.error,
      );
      await contextualActionRepository.finishRejected(attempt, rejection);
      throw clientError;
    }

    await contextualActionRepository
      .markUncertain(
        attempt,
        "Unable to confirm whether this action completed.",
      )
      .catch(() => {});
    throw new AppError(UI_ACTION_ERROR.EXECUTION_UNCERTAIN);
  },

  async resolutions(
    userId: string,
    locations: readonly ContextualActionLocation[],
  ): Promise<ReadonlyMap<string, ContextualActionResolution>> {
    const out = new Map<string, ContextualActionResolution>();
    if (locations.length === 0) return out;

    const locationKeys = new Set(
      locations.map((l) => `${l.conversationId}:${l.turnId}:${l.surfaceId}`),
    );
    const surfaceIds = locations.map((l) => l.surfaceId);

    const claims = await contextualActionRepository.findClaimsBySurfaceIds(
      userId,
      surfaceIds,
    );

    for (const claim of claims) {
      const ctx = claim.contextual;
      const locKey = `${ctx.conversationId}:${ctx.turnId}:${claim.surfaceId}`;
      if (!locationKeys.has(locKey)) continue;

      if (claim.state === "applied" && ctx.lastCommitted) {
        out.set(ctx.actionId, {
          status: "committed",
          result: ctx.lastCommitted.result,
          committedAt: ctx.lastCommitted.committedAt,
        });
        continue;
      }

      if (claim.state === "rejected" && ctx.lastRejected) {
        out.set(ctx.actionId, {
          status: "rejected",
          requestId: ctx.lastRejected.requestId,
          code: ctx.lastRejected.code,
          message: ctx.lastRejected.message,
          ...(ctx.lastRejected.fieldErrors
            ? { fieldErrors: ctx.lastRejected.fieldErrors }
            : {}),
          ...(ctx.lastRejected.requiresBaselineRecovery
            ? { requiresBaselineRecovery: true }
            : {}),
        });
        continue;
      }

      if (
        (claim.state === "applying" || claim.state === "uncertain") &&
        ctx.activeRequestId &&
        ctx.activeCommand &&
        ctx.activeFrozen &&
        ctx.activeFingerprint
      ) {
        const scope: ContextualActionScope = {
          userId,
          conversationId: ctx.conversationId,
          turnId: ctx.turnId,
          surfaceId: claim.surfaceId,
          actionId: ctx.actionId,
        };
        const activeAttempt: ContextualAdmittedAttempt = {
          claimId: buildContextualClaimId(scope),
          attemptId: buildContextualAttemptId(userId, ctx.activeRequestId),
          scope,
          actionName: ctx.actionName,
          oneShot: ctx.oneShot,
          generation: ctx.generation,
          requestId: ctx.activeRequestId,
          fingerprint: ctx.activeFingerprint,
          command: ctx.activeCommand,
          frozen: ctx.activeFrozen,
          reason: ctx.activeReason,
        };

        // Read-only business-receipt reconciliation (works even when execution flag is off)
        try {
          const reconciled = await reconcileCommittedReceipt(activeAttempt);
          if (reconciled) {
            await contextualActionRepository
              .finishCommitted(
                activeAttempt,
                reconciled.result,
                reconciled.committedAt,
              )
              .catch(() => {});
            out.set(ctx.actionId, {
              status: "committed",
              result: reconciled.result,
              committedAt: reconciled.committedAt,
            });
            continue;
          }
        } catch {
          out.set(ctx.actionId, {
            status: "uncertain",
            frozen: ctx.activeFrozen,
            reason: "Unable to verify action status right now.",
          });
          continue;
        }

        if (claim.state === "applying") {
          out.set(ctx.actionId, {
            status: "applying",
            frozen: ctx.activeFrozen,
          });
        } else {
          out.set(ctx.actionId, {
            status: "uncertain",
            frozen: ctx.activeFrozen,
            ...(ctx.activeReason ? { reason: ctx.activeReason } : {}),
          });
        }
      }
    }

    return out;
  },
};

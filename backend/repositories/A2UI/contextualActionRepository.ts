import { createHash } from "node:crypto";
import { AppError } from "../../src/shared/errors/AppError.js";
import { UI_ACTION_ERROR } from "../../error/definitions/A2UI/uiActionErrors.js";
import WorkspaceAction from "../../models/A2UI/WorkspaceAction.js";
import { taskCommandRepository } from "../../src/modules/tasks/taskCommand.repository.js";
import type {
  ContextualActionName,
  ContextualActionResult,
  ContextualFrozenSubmission,
} from "../../types/A2UI/IContextualUi.js";
import type { WorkspaceCommand } from "../../src/modules/tasks/index.js";

export type ContextualActionScope = {
  userId: string;
  conversationId: string;
  turnId: string;
  surfaceId: string;
  actionId: string;
};

export type ContextualAttemptRejection = {
  requestId: string;
  code: string;
  statusCode: number;
  message: string;
  fieldErrors?: Record<string, string>;
  requiresBaselineRecovery?: boolean;
};

export type ContextualAdmittedAttempt = {
  claimId: string;
  attemptId: string;
  scope: ContextualActionScope;
  actionName: ContextualActionName;
  oneShot: boolean;
  generation: number;
  requestId: string;
  fingerprint: string;
  command: WorkspaceCommand;
  frozen: ContextualFrozenSubmission;
  reason?: string;
};

export type ContextualClaimContextual = {
  conversationId: string;
  turnId: string;
  actionId: string;
  actionName: ContextualActionName;
  oneShot: boolean;
  generation: number;
  activeRequestId?: string;
  activeFingerprint?: string;
  activeCommand?: WorkspaceCommand;
  activeFrozen?: ContextualFrozenSubmission;
  activeReason?: string;
  lastCommitted?: {
    requestId: string;
    result: ContextualActionResult;
    committedAt: string;
  };
  lastRejected?: ContextualAttemptRejection;
};

export type ContextualAttemptContextual = {
  conversationId: string;
  turnId: string;
  actionId: string;
  actionName: ContextualActionName;
  oneShot: boolean;
  generation: number;
  requestId: string;
  command: WorkspaceCommand;
  frozen: ContextualFrozenSubmission;
  reason?: string;
  committed?: {
    result: ContextualActionResult;
    committedAt: string;
  };
  rejection?: ContextualAttemptRejection;
};

export type ContextualAdmissionOutcome =
  | { decision: "admitted"; attempt: ContextualAdmittedAttempt }
  | { decision: "resume"; attempt: ContextualAdmittedAttempt }
  | {
      decision: "committed";
      result: ContextualActionResult;
      committedAt: string;
    }
  | { decision: "rejected"; rejection: ContextualAttemptRejection }
  | {
      decision: "already-committed";
      result: ContextualActionResult;
      committedAt: string;
    }
  | {
      decision: "in-progress";
      activeAttempt: ContextualAdmittedAttempt;
    }
  | { decision: "conflict" };

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

export const buildContextualClaimId = (scope: ContextualActionScope): string =>
  `ctx-claim:${sha256(
    `${scope.userId}:${scope.conversationId}:${scope.turnId}:${scope.surfaceId}:${scope.actionId}`,
  )}`;

export const buildContextualAttemptId = (
  userId: string,
  requestId: string,
): string => `ctx-attempt:${sha256(`${userId}:${requestId}`)}`;

const sameScope = (
  ctx: Pick<
    ContextualAttemptContextual,
    "conversationId" | "turnId" | "actionId"
  >,
  surfaceId: string,
  scope: ContextualActionScope,
): boolean =>
  ctx.conversationId === scope.conversationId &&
  ctx.turnId === scope.turnId &&
  surfaceId === scope.surfaceId &&
  ctx.actionId === scope.actionId;

export const contextualActionRepository = {
  async admit(params: {
    scope: ContextualActionScope;
    actionName: ContextualActionName;
    oneShot: boolean;
    requestId: string;
    fingerprint: string;
    command: WorkspaceCommand;
    frozen: ContextualFrozenSubmission;
  }): Promise<ContextualAdmissionOutcome> {
    const {
      scope,
      actionName,
      oneShot,
      requestId,
      fingerprint,
      command,
      frozen,
    } = params;
    const claimId = buildContextualClaimId(scope);
    const attemptId = buildContextualAttemptId(scope.userId, requestId);

    return taskCommandRepository.transaction(scope.userId, async () => {
      const [existingAttempt, existingClaim] = await Promise.all([
        WorkspaceAction.findById(attemptId).lean(),
        WorkspaceAction.findById(claimId).lean(),
      ]);

      const claimCtx = existingClaim?.contextual as
        ContextualClaimContextual | undefined;

      if (existingAttempt) {
        if (existingAttempt.contextualKind !== "attempt") {
          return { decision: "conflict" };
        }
        const attCtx = existingAttempt.contextual as
          ContextualAttemptContextual | undefined;
        if (
          !attCtx ||
          existingAttempt.userId !== scope.userId ||
          existingAttempt.fingerprint !== fingerprint ||
          !sameScope(attCtx, existingAttempt.surfaceId, scope)
        ) {
          return { decision: "conflict" };
        }

        if (existingAttempt.state === "applied" && attCtx.committed) {
          return {
            decision: "committed",
            result: attCtx.committed.result,
            committedAt: attCtx.committed.committedAt,
          };
        }

        if (existingAttempt.state === "rejected" && attCtx.rejection) {
          return {
            decision: "rejected",
            rejection: attCtx.rejection,
          };
        }

        if (
          (existingAttempt.state === "applying" ||
            existingAttempt.state === "uncertain") &&
          existingClaim &&
          claimCtx &&
          (existingClaim.state === "applying" ||
            existingClaim.state === "uncertain") &&
          claimCtx.activeRequestId === requestId &&
          claimCtx.generation === attCtx.generation
        ) {
          return {
            decision: "resume",
            attempt: {
              claimId,
              attemptId,
              scope,
              actionName: attCtx.actionName,
              oneShot: attCtx.oneShot,
              generation: attCtx.generation,
              requestId: attCtx.requestId,
              fingerprint: existingAttempt.fingerprint,
              command: attCtx.command,
              frozen: attCtx.frozen,
              reason: attCtx.reason,
            },
          };
        }

        // If the claim already recorded this exact request as committed, return it
        if (
          claimCtx?.lastCommitted &&
          claimCtx.lastCommitted.requestId === requestId
        ) {
          return {
            decision: "committed",
            result: claimCtx.lastCommitted.result,
            committedAt: claimCtx.lastCommitted.committedAt,
          };
        }

        return { decision: "conflict" };
      }

      // New requestId: inspect existing claim state
      if (existingClaim && claimCtx) {
        if (
          existingClaim.state === "applying" ||
          existingClaim.state === "uncertain"
        ) {
          if (
            claimCtx.activeRequestId &&
            claimCtx.activeCommand &&
            claimCtx.activeFrozen &&
            claimCtx.activeFingerprint
          ) {
            return {
              decision: "in-progress",
              activeAttempt: {
                claimId,
                attemptId: buildContextualAttemptId(
                  scope.userId,
                  claimCtx.activeRequestId,
                ),
                scope,
                actionName: claimCtx.actionName,
                oneShot: claimCtx.oneShot,
                generation: claimCtx.generation,
                requestId: claimCtx.activeRequestId,
                fingerprint: claimCtx.activeFingerprint,
                command: claimCtx.activeCommand,
                frozen: claimCtx.activeFrozen,
                reason: claimCtx.activeReason,
              },
            };
          }
          return { decision: "conflict" };
        }

        if (
          existingClaim.state === "applied" &&
          oneShot &&
          claimCtx.lastCommitted
        ) {
          return {
            decision: "already-committed",
            result: claimCtx.lastCommitted.result,
            committedAt: claimCtx.lastCommitted.committedAt,
          };
        }

        const nextGeneration = claimCtx.generation + 1;
        const nextClaimCtx: ContextualClaimContextual = {
          conversationId: scope.conversationId,
          turnId: scope.turnId,
          actionId: scope.actionId,
          actionName,
          oneShot,
          generation: nextGeneration,
          activeRequestId: requestId,
          activeFingerprint: fingerprint,
          activeCommand: command,
          activeFrozen: frozen,
          ...(claimCtx.lastCommitted
            ? { lastCommitted: claimCtx.lastCommitted }
            : {}),
        };

        const updateRes = await WorkspaceAction.updateOne(
          {
            _id: claimId,
            userId: scope.userId,
            contextualKind: "claim",
            "contextual.generation": claimCtx.generation,
            state: existingClaim.state,
          },
          {
            $set: {
              fingerprint,
              commands: [command],
              state: "applying",
              contextual: nextClaimCtx,
            },
          },
        );
        if (updateRes.modifiedCount !== 1) {
          return { decision: "conflict" };
        }

        const attemptCtx: ContextualAttemptContextual = {
          conversationId: scope.conversationId,
          turnId: scope.turnId,
          actionId: scope.actionId,
          actionName,
          oneShot,
          generation: nextGeneration,
          requestId,
          command,
          frozen,
        };
        await WorkspaceAction.create({
          _id: attemptId,
          userId: scope.userId,
          surfaceId: scope.surfaceId,
          fingerprint,
          commands: [command],
          state: "applying",
          contextualKind: "attempt",
          contextual: attemptCtx,
        });

        return {
          decision: "admitted",
          attempt: {
            claimId,
            attemptId,
            scope,
            actionName,
            oneShot,
            generation: nextGeneration,
            requestId,
            fingerprint,
            command,
            frozen,
          },
        };
      }

      // First admission for this action scope
      const generation = 1;
      const newClaimCtx: ContextualClaimContextual = {
        conversationId: scope.conversationId,
        turnId: scope.turnId,
        actionId: scope.actionId,
        actionName,
        oneShot,
        generation,
        activeRequestId: requestId,
        activeFingerprint: fingerprint,
        activeCommand: command,
        activeFrozen: frozen,
      };
      const attemptCtx: ContextualAttemptContextual = {
        conversationId: scope.conversationId,
        turnId: scope.turnId,
        actionId: scope.actionId,
        actionName,
        oneShot,
        generation,
        requestId,
        command,
        frozen,
      };

      await WorkspaceAction.create({
        _id: claimId,
        userId: scope.userId,
        surfaceId: scope.surfaceId,
        fingerprint,
        commands: [command],
        state: "applying",
        contextualKind: "claim",
        contextual: newClaimCtx,
      });

      await WorkspaceAction.create({
        _id: attemptId,
        userId: scope.userId,
        surfaceId: scope.surfaceId,
        fingerprint,
        commands: [command],
        state: "applying",
        contextualKind: "attempt",
        contextual: attemptCtx,
      });

      return {
        decision: "admitted",
        attempt: {
          claimId,
          attemptId,
          scope,
          actionName,
          oneShot,
          generation,
          requestId,
          fingerprint,
          command,
          frozen,
        },
      };
    });
  },

  async assertCurrentAttempt(
    attempt: ContextualAdmittedAttempt,
  ): Promise<void> {
    const active = await WorkspaceAction.findOne({
      _id: attempt.claimId,
      userId: attempt.scope.userId,
      contextualKind: "claim",
      state: { $in: ["applying", "uncertain"] },
      "contextual.generation": attempt.generation,
      "contextual.activeRequestId": attempt.requestId,
    }).lean();

    if (!active) {
      throw new AppError(UI_ACTION_ERROR.REQUEST_CONFLICT, {
        message: "Stale action attempt is no longer authorized to execute.",
      });
    }
  },

  async finishCommitted(
    attempt: ContextualAdmittedAttempt,
    result: ContextualActionResult,
    committedAt: string,
  ): Promise<void> {
    await taskCommandRepository.transaction(attempt.scope.userId, async () => {
      const existingAttempt = await WorkspaceAction.findById(
        attempt.attemptId,
      ).lean();
      if (existingAttempt && existingAttempt.state !== "applied") {
        const attCtx = (existingAttempt.contextual ??
          {}) as ContextualAttemptContextual;
        await WorkspaceAction.updateOne(
          {
            _id: attempt.attemptId,
            userId: attempt.scope.userId,
            contextualKind: "attempt",
            state: { $ne: "applied" },
          },
          {
            $set: {
              state: "applied",
              contextual: {
                ...attCtx,
                committed: { result, committedAt },
              },
            },
          },
        );
      }

      const existingClaim = await WorkspaceAction.findById(
        attempt.claimId,
      ).lean();
      if (!existingClaim) return;
      const claimCtx = existingClaim.contextual as ContextualClaimContextual;
      if (
        claimCtx.generation === attempt.generation &&
        (claimCtx.activeRequestId === attempt.requestId ||
          existingClaim.state !== "applied")
      ) {
        const nextClaimCtx: ContextualClaimContextual = {
          conversationId: claimCtx.conversationId,
          turnId: claimCtx.turnId,
          actionId: claimCtx.actionId,
          actionName: claimCtx.actionName,
          oneShot: claimCtx.oneShot,
          generation: claimCtx.generation,
          lastCommitted: {
            requestId: attempt.requestId,
            result,
            committedAt,
          },
        };
        await WorkspaceAction.updateOne(
          {
            _id: attempt.claimId,
            userId: attempt.scope.userId,
            contextualKind: "claim",
            "contextual.generation": attempt.generation,
          },
          {
            $set: {
              state: "applied",
              contextual: nextClaimCtx,
            },
          },
        );
      }
    });
  },

  async finishRejected(
    attempt: ContextualAdmittedAttempt,
    rejection: ContextualAttemptRejection,
  ): Promise<boolean> {
    return taskCommandRepository.transaction(attempt.scope.userId, async () => {
      const existingAttempt = await WorkspaceAction.findById(
        attempt.attemptId,
      ).lean();
      if (
        existingAttempt &&
        (existingAttempt.state === "applying" ||
          existingAttempt.state === "uncertain")
      ) {
        const attCtx =
          existingAttempt.contextual as ContextualAttemptContextual;
        await WorkspaceAction.updateOne(
          {
            _id: attempt.attemptId,
            userId: attempt.scope.userId,
            contextualKind: "attempt",
            state: { $in: ["applying", "uncertain"] },
          },
          {
            $set: {
              state: "rejected",
              contextual: {
                ...attCtx,
                rejection,
              },
            },
          },
        );
      }

      const existingClaim = await WorkspaceAction.findById(
        attempt.claimId,
      ).lean();
      if (!existingClaim) return false;
      const claimCtx = existingClaim.contextual as ContextualClaimContextual;
      if (
        (existingClaim.state !== "applying" &&
          existingClaim.state !== "uncertain") ||
        claimCtx.generation !== attempt.generation ||
        claimCtx.activeRequestId !== attempt.requestId
      ) {
        return false;
      }

      const nextClaimCtx: ContextualClaimContextual = {
        conversationId: claimCtx.conversationId,
        turnId: claimCtx.turnId,
        actionId: claimCtx.actionId,
        actionName: claimCtx.actionName,
        oneShot: claimCtx.oneShot,
        generation: claimCtx.generation,
        ...(claimCtx.lastCommitted
          ? { lastCommitted: claimCtx.lastCommitted }
          : {}),
        lastRejected: rejection,
      };

      const res = await WorkspaceAction.updateOne(
        {
          _id: attempt.claimId,
          userId: attempt.scope.userId,
          contextualKind: "claim",
          state: { $in: ["applying", "uncertain"] },
          "contextual.generation": attempt.generation,
          "contextual.activeRequestId": attempt.requestId,
        },
        {
          $set: {
            state: "rejected",
            contextual: nextClaimCtx,
          },
        },
      );
      return res.modifiedCount === 1;
    });
  },

  async markUncertain(
    attempt: ContextualAdmittedAttempt,
    reason: string,
  ): Promise<void> {
    await taskCommandRepository.transaction(attempt.scope.userId, async () => {
      const existingAttempt = await WorkspaceAction.findById(
        attempt.attemptId,
      ).lean();
      if (existingAttempt && existingAttempt.state === "applying") {
        const attCtx =
          existingAttempt.contextual as ContextualAttemptContextual;
        await WorkspaceAction.updateOne(
          {
            _id: attempt.attemptId,
            userId: attempt.scope.userId,
            contextualKind: "attempt",
            state: "applying",
          },
          {
            $set: {
              state: "uncertain",
              contextual: { ...attCtx, reason },
            },
          },
        );
      }

      const existingClaim = await WorkspaceAction.findById(
        attempt.claimId,
      ).lean();
      if (!existingClaim || existingClaim.state !== "applying") return;
      const claimCtx = existingClaim.contextual as ContextualClaimContextual;
      if (
        claimCtx.generation !== attempt.generation ||
        claimCtx.activeRequestId !== attempt.requestId
      ) {
        return;
      }
      await WorkspaceAction.updateOne(
        {
          _id: attempt.claimId,
          userId: attempt.scope.userId,
          contextualKind: "claim",
          state: "applying",
          "contextual.generation": attempt.generation,
          "contextual.activeRequestId": attempt.requestId,
        },
        {
          $set: {
            state: "uncertain",
            contextual: { ...claimCtx, activeReason: reason },
          },
        },
      );
    });
  },

  async findClaimsBySurfaceIds(
    userId: string,
    surfaceIds: readonly string[],
  ): Promise<
    Array<{
      _id: string;
      surfaceId: string;
      state: string;
      fingerprint: string;
      contextual: ContextualClaimContextual;
    }>
  > {
    if (surfaceIds.length === 0) return [];
    const docs = await WorkspaceAction.find({
      userId,
      contextualKind: "claim",
      surfaceId: { $in: [...new Set(surfaceIds)] },
    }).lean();
    return docs.filter(
      (doc): doc is typeof doc & { contextual: ContextualClaimContextual } =>
        Boolean(doc.contextual && typeof doc.contextual === "object"),
    );
  },
};

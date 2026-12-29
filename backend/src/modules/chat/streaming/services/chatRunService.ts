import { chatStreamRepository } from "../repositories/chatStreamRepository.js";
import { chatStreamBus } from "./chatStreamBus.js";
import { runConversationTurn } from "../../conversations/services/conversationTurnService.js";
import {
  createDurableChatEventWriter,
  type DurableChatEventWriter,
} from "./durableChatEventWriter.js";
import type { ChatTurn } from "../../types/IChatTurn.js";
import type { McpContext } from "../../../mcp/index.js";
import type { AgentInteraction } from "../../types/IAgent.js";
import type { ChatEventInput, TurnSnapshot } from "../../types/IChatStream.js";
import { AppError } from "../../../../shared/errors/AppError.js";
import { AI_ERROR } from "../../../../shared/errors/definitions/aiErrors.js";
import { AI_QUOTA_ERROR } from "../../../../shared/errors/definitions/quotaErrors.js";
import { terminalReasonFromError } from "../../utils/conversationView.js";
import { assertCurrentSession } from "../../../users/index.js";
import { AUTH_ERROR } from "../../../../shared/errors/definitions/authErrors.js";

export type TurnExecution = {
  signal: AbortSignal;
  deadlineAt: Date;
  emit(event: ChatEventInput): Promise<void>;
  writer?: DurableChatEventWriter;
};

interface ActiveRun {
  turnId: string;
  executionToken: string;
  abortController: AbortController;
  timer: NodeJS.Timeout;
  promise: Promise<void>;
}

const activeRuns = new Map<string, ActiveRun>();
let isShuttingDown = false;

export const chatRunService = {
  getActiveRunCount(): number {
    return activeRuns.size;
  },

  hasActiveRun(turnId: string): boolean {
    return activeRuns.has(turnId);
  },

  start(
    turn: ChatTurn,
    context: McpContext,
    selected?: AgentInteraction,
  ): void {
    if (isShuttingDown) {
      throw new AppError(AI_ERROR.CONVERSATION_BUSY);
    }

    if (activeRuns.has(turn._id)) {
      return;
    }

    chatStreamBus.initLiveTurn(turn);

    const abortController = new AbortController();
    const pinnedVersion = turn.sessionVersion ?? context.user.sessionVersion;
    const actorId = String(context.user._id);
    const assertSession = async (): Promise<void> => {
      if (typeof pinnedVersion !== "number") return;
      await assertCurrentSession(actorId, pinnedVersion);
    };
    const baseBeforeWrite = context.beforeWrite;
    const verifiedContext: McpContext = {
      ...context,
      beforeWrite: async () => {
        try {
          await assertSession();
          await baseBeforeWrite?.();
        } catch (error) {
          abortController.abort(
            error instanceof Error ? error : new Error("session_revoked"),
          );
          throw error;
        }
      },
    };
    const deadlineAt = turn.deadlineAt
      ? new Date(turn.deadlineAt)
      : new Date(Date.now() + 300_000);
    const timeoutMs = Math.max(0, deadlineAt.getTime() - Date.now());

    const timer = setTimeout(() => {
      abortController.abort(new Error("deadline_exceeded"));
    }, timeoutMs);

    const writer = createDurableChatEventWriter(turn._id, turn.executionToken, {
      coalesceMs: 15,
    });

    const emit = async (event: ChatEventInput): Promise<void> => {
      if (
        event.type === "assistant.delta" ||
        event.type === "reasoning.delta"
      ) {
        await writer.enqueueDelta(event);
      } else {
        await writer.enqueue(event);
      }
    };

    const runPromise = (async () => {
      try {
        await runConversationTurn(turn, verifiedContext, selected, {
          signal: abortController.signal,
          deadlineAt,
          emit,
          writer,
        });
      } catch (err: unknown) {
        await writer.flush().catch(() => {});
        const isAbort =
          abortController.signal.aborted ||
          (err instanceof Error && err.name === "AbortError");
        const abortReason =
          abortController.signal.reason instanceof Error
            ? abortController.signal.reason.message
            : typeof abortController.signal.reason === "string"
              ? abortController.signal.reason
              : err instanceof Error
                ? err.message
                : "";

        let sessionRevoked =
          err instanceof AppError &&
          err.code === AUTH_ERROR.SESSION_REVOKED.code;
        if (!sessionRevoked) {
          try {
            await assertSession();
          } catch {
            sessionRevoked = true;
          }
        }
        if (sessionRevoked) {
          await chatStreamRepository
            .interruptRevokedRun(turn._id, turn.executionToken)
            .catch(() => {});
          return;
        }

        const quotaReason =
          err instanceof AppError &&
          (err.code === AI_QUOTA_ERROR.EXCEEDED.code ||
            err.code === AI_QUOTA_ERROR.UNAVAILABLE.code)
            ? err.code
            : undefined;
        const isDeadline =
          !quotaReason &&
          (abortReason.includes("deadline") ||
            Date.now() >= deadlineAt.getTime());
        const isShutdown =
          !quotaReason && abortReason.includes("process_shutdown");

        const terminalStatus = quotaReason
          ? "failed"
          : isDeadline
            ? "timed_out"
            : isShutdown
              ? "interrupted"
              : isAbort
                ? "cancelled"
                : "failed";

        const terminalReason = quotaReason
          ? quotaReason
          : isDeadline
            ? "deadline_exceeded"
            : isShutdown
              ? "process_shutdown"
              : isAbort
                ? "user_cancelled"
                : terminalReasonFromError(err);

        const live = chatStreamBus.getLiveSnapshot(turn._id);
        const finalResponse =
          live?.partialResponse || turn.partialResponse || "";

        await chatStreamRepository.finish(turn._id, turn.executionToken, {
          status: terminalStatus,
          terminalReason,
          result: {
            turnId: turn._id,
            conversationId: turn.conversationId,
            status: terminalStatus,
            mode: turn.mode ?? "auto",
            response: finalResponse,
            terminalReason,
          },
        });
      } finally {
        clearTimeout(timer);
        activeRuns.delete(turn._id);
        if (chatStreamBus.hasLiveTurn(turn._id)) {
          chatStreamBus.scheduleCleanup(turn._id, 60_000);
        }
      }
    })();

    // Ensure background rejection does not leak
    runPromise.catch(() => {});

    activeRuns.set(turn._id, {
      turnId: turn._id,
      executionToken: turn.executionToken,
      abortController,
      timer,
      promise: runPromise,
    });
  },

  async cancel(
    userId: string,
    conversationId: string,
    turnId: string,
  ): Promise<TurnSnapshot> {
    const snapshot = await chatStreamRepository.requestStop(
      userId,
      conversationId,
      turnId,
      "user",
    );
    const active = activeRuns.get(turnId);
    if (active) {
      active.abortController.abort(new Error("user_cancelled"));
    }
    return snapshot;
  },

  async shutdown(timeoutMs = 10_000): Promise<void> {
    isShuttingDown = true;
    const promises: Promise<void>[] = [];
    for (const active of activeRuns.values()) {
      clearTimeout(active.timer);
      active.abortController.abort(new Error("process_shutdown"));
      promises.push(active.promise);
    }
    activeRuns.clear();

    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    });

    const allSettledPromise = Promise.allSettled(promises).then(() => {});

    await Promise.race([allSettledPromise, timeoutPromise]);
    if (timer) {
      clearTimeout(timer);
    }
  },

  _resetForTest(): void {
    isShuttingDown = false;
    activeRuns.clear();
  },
};

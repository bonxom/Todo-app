import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Square,
  Loader2,
  CheckCircle2,
  XCircle,
  HelpCircle,
  WifiOff,
  AlertTriangle,
  RotateCcw,
} from "lucide-react";
import type { ToolProgress, TurnSnapshot } from "@/shared/types/chatStream";
import type { AgentActivity, ConversationMessage } from "@/shared/types/domain";
import type { ConnectionState } from "@/features/tasks/hooks/chatStreamReducer";
import {
  formatToolProcessStep,
  isIncompleteTurnStatus,
  resolveTerminalReasonText,
} from "./toolProcessText";

export interface ChatRunStatusProps {
  run: TurnSnapshot | null;
  connection?: ConnectionState;
  status?: TurnSnapshot["status"] | ConversationMessage["turnStatus"];
  terminalReason?: string;
  hasRetainedContent?: boolean;
  hasRetainedUiLock?: boolean;
  activities?: AgentActivity[];
  toolProgress?: ToolProgress[];
  replyLoadFailed?: boolean;
  canRetryTurn?: boolean;
  hideToolProgress?: boolean;
  onStop?: () => Promise<TurnSnapshot | null | void>;
  onReconnect?: () => Promise<void>;
  onRetryReply?: () => Promise<void>;
  onRetryTurn?: () => Promise<unknown> | void;
  onReload?: () => void;
}

export const ChatRunStatus: React.FC<ChatRunStatusProps> = ({
  run,
  status,
  terminalReason,
  hasRetainedContent = false,
  hasRetainedUiLock = false,
  activities,
  toolProgress,
  replyLoadFailed = false,
  canRetryTurn = false,
  connection = "idle",
  hideToolProgress = false,
  onStop,
  onReconnect,
  onRetryReply,
  onRetryTurn,
  onReload,
}) => {
  const { t } = useTranslation("agent");
  const [isStopping, setIsStopping] = useState(false);
  const [isRetryingTurn, setIsRetryingTurn] = useState(false);

  const runStatus = run?.status ?? status;
  const effectiveReason = run?.terminalReason ?? terminalReason;
  const effectiveToolProgress = run?.toolProgress ?? toolProgress ?? [];
  const committedEffects = (activities ?? []).filter(
    (act) => act.status === "succeeded",
  );
  const unknownEffects = (activities ?? []).filter(
    (act) => act.status === "unknown",
  );
  const hasUnknownToolStep =
    unknownEffects.length === 0 &&
    effectiveToolProgress.some((step) => step.status === "unknown");
  const showRetryTurn = Boolean(
    canRetryTurn &&
    onRetryTurn &&
    !hasRetainedContent &&
    !hasRetainedUiLock &&
    !replyLoadFailed &&
    committedEffects.length === 0 &&
    unknownEffects.length === 0 &&
    !hasUnknownToolStep &&
    effectiveToolProgress.length === 0 &&
    (runStatus === "failed" ||
      runStatus === "timed_out" ||
      runStatus === "interrupted"),
  );
  const isProcessing = runStatus === "processing";
  const isStoppingState = isStopping || runStatus === "stopping";
  const hasBanner =
    connection === "offline" ||
    connection === "reconnecting" ||
    connection === "error";
  const hasToolProgress = Boolean(
    !hideToolProgress && run && run.toolProgress && run.toolProgress.length > 0,
  );
  const hasTerminalBadge = isIncompleteTurnStatus(runStatus);
  const hasStopControl = Boolean(
    (isStoppingState && onStop) ||
    isStopping ||
    (runStatus === "stopping" && onStop) ||
    (isProcessing && onStop),
  );

  if (!hasBanner && !hasToolProgress && !hasTerminalBadge && !hasStopControl) {
    return null;
  }

  const handleStop = async () => {
    if (!onStop || isStopping) return;
    setIsStopping(true);
    try {
      await onStop();
    } catch {
      // If stop request fails, do not falsely claim stopped
    } finally {
      setIsStopping(false);
    }
  };

  const handleRetryTurn = async () => {
    if (!onRetryTurn || isRetryingTurn) return;
    setIsRetryingTurn(true);
    try {
      await onRetryTurn();
    } finally {
      setIsRetryingTurn(false);
    }
  };

  return (
    <div className="chat-run-status my-2 flex flex-col gap-2 text-xs">
      {/* Offline banner */}
      {connection === "offline" && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg bg-[var(--color-surface-warning,#fffbeb)] p-2.5 text-[var(--color-text-warning,#b45309)] border border-[var(--color-line-warning,#fef3c7)]"
        >
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>{t("offlineMessage")}</span>
        </div>
      )}

      {/* Reconnecting banner */}
      {connection === "reconnecting" && (
        <div className="flex items-center gap-2 text-[var(--color-text-muted)] p-1">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>{t("reconnecting")}</span>
        </div>
      )}

      {/* Stream connection error with Reconnect button */}
      {connection === "error" && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-lg bg-[var(--color-surface-danger,#fef2f2)] p-2.5 text-[var(--color-text-danger,#b91c1c)] border border-[var(--color-line-danger,#fee2e2)]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{t("connectionError")}</span>
          </div>
          {onReconnect && (
            <button
              type="button"
              onClick={onReconnect}
              data-testid="reconnect-button"
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-surface)] px-2.5 py-1 text-xs font-medium text-[var(--color-text)] shadow-xs hover:bg-[var(--color-surface-hover,#f3f4f6)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{t("reconnect")}</span>
            </button>
          )}
        </div>
      )}

      {/* Tool progress live region */}
      {hasToolProgress && run && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-1.5 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-muted)] p-2.5"
        >
          {run.toolProgress.map((tool) => {
            const formatted = formatToolProcessStep(tool, t);
            return (
              <div
                key={tool.toolCallId}
                data-testid={`tool-progress-${tool.toolCallId}`}
                className="flex items-start justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  {tool.status === "succeeded" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--color-success,#16a34a)]" />
                  ) : tool.status === "failed" ? (
                    <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--color-danger,#dc2626)]" />
                  ) : tool.status === "unknown" ? (
                    <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" />
                  ) : (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--color-accent,#2563eb)]" />
                  )}
                  <span className="font-medium text-[var(--color-text)] truncate">
                    {formatted.primary}
                  </span>
                </div>
                {formatted.detail && (
                  <span className="text-[var(--color-text-muted)] text-[11px] truncate max-w-[200px]">
                    {formatted.detail}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Terminal run status outcome explanation */}
      {isIncompleteTurnStatus(runStatus) && (
        <div
          data-testid={`run-status-${runStatus}`}
          role="status"
          className={`flex flex-col gap-1.5 rounded-lg border p-2.5 text-xs ${
            runStatus === "failed"
              ? "border-[var(--color-line-danger,#fee2e2)] bg-[var(--color-surface-danger,#fef2f2)] text-[var(--color-text-danger,#b91c1c)]"
              : runStatus === "timed_out"
                ? "border-[var(--color-line-warning,#fef3c7)] bg-[var(--color-surface-warning,#fffbeb)] text-[var(--color-text-warning,#b45309)]"
                : "border-[var(--color-line)] bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]"
          }`}
        >
          <div className="flex items-center gap-1.5 font-medium">
            {runStatus === "failed" ? (
              <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : runStatus === "cancelled" ? (
              <Square className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle
                className="h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
            )}
            <span>
              {runStatus === "cancelled"
                ? t("stopped")
                : runStatus === "failed"
                  ? t("failedStatus")
                  : runStatus === "timed_out"
                    ? t("timedOut")
                    : t("interrupted")}
            </span>
          </div>
          <p className="m-0 break-words leading-snug text-[var(--color-text)]">
            {resolveTerminalReasonText(runStatus, effectiveReason, t)}
          </p>
          {hasRetainedContent && (
            <p className="m-0 break-words leading-snug text-[var(--color-text-muted)]">
              {hasRetainedUiLock
                ? t("turnRetainedUiLocked")
                : t("turnRetainedContent")}
            </p>
          )}
          {committedEffects.length > 0 && (
            <p className="m-0 break-words leading-snug text-[var(--color-text)]">
              <span className="font-medium">{t("turnCommittedEffects")}</span>{" "}
              {committedEffects.map((act) => act.title).join(", ")}
            </p>
          )}
          {unknownEffects.length > 0 && (
            <p className="m-0 break-words leading-snug text-[var(--color-text-warning,#b45309)]">
              <span className="font-medium">{t("turnUnknownEffects")}</span>{" "}
              {unknownEffects.map((act) => act.title).join(", ")}
            </p>
          )}
          {hasUnknownToolStep && (
            <p className="m-0 break-words leading-snug text-[var(--color-text-warning,#b45309)]">
              {t("turnUnknownToolFallback")}
            </p>
          )}
          {(replyLoadFailed && onRetryReply) ||
          showRetryTurn ||
          (!showRetryTurn && onReload) ? (
            <div className="mt-1 flex flex-wrap gap-2">
              {showRetryTurn && (
                <button
                  type="button"
                  disabled={isRetryingTurn}
                  onClick={() => void handleRetryTurn()}
                  className="ui-focus-ring inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] px-3.5 py-1.5 text-xs font-semibold !text-[var(--v2-ink,var(--color-text,#1f2328))] shadow-xs transition-colors hover:bg-[var(--v2-surface-subtle,var(--color-surface-hover,#f3f4f6))] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isRetryingTurn ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {isRetryingTurn ? t("retryingTurn") : t("retryTurn")}
                  </span>
                </button>
              )}
              {replyLoadFailed && onRetryReply && (
                <button
                  type="button"
                  onClick={() => void onRetryReply()}
                  className="ui-focus-ring inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] px-3.5 py-1.5 text-xs font-medium !text-[var(--v2-ink,var(--color-text,#1f2328))] hover:bg-[var(--v2-surface-subtle,var(--color-surface-hover,#f3f4f6))]"
                >
                  {t("replyLoadRetry")}
                </button>
              )}
              {!showRetryTurn && onReload && (
                <button
                  type="button"
                  onClick={onReload}
                  className="ui-focus-ring inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] px-3.5 py-1.5 text-xs font-medium !text-[var(--v2-ink,var(--color-text,#1f2328))] hover:bg-[var(--v2-surface-subtle,var(--color-surface-hover,#f3f4f6))]"
                >
                  {t("reloadConversation")}
                </button>
              )}
            </div>
          ) : null}
        </div>
      )}

      {/* Stop button while active or stopping banner */}
      {hasStopControl && isStoppingState ? (
        <div className="inline-flex items-center gap-1.5 self-start rounded-md bg-[var(--color-surface-muted)] px-2.5 py-1 text-xs text-[var(--color-text-muted)]">
          <Loader2 className="h-3 w-3 animate-spin" />
          <span>{t("stopping")}</span>
        </div>
      ) : isProcessing && onStop ? (
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleStop}
            aria-label={t("stop")}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2.5 py-1 text-xs font-medium text-[var(--color-text)] shadow-xs hover:bg-[var(--color-surface-hover,#f3f4f6)] cursor-pointer"
          >
            <Square className="h-3 w-3 fill-current" />
            <span>{t("stop")}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
};
export default ChatRunStatus;

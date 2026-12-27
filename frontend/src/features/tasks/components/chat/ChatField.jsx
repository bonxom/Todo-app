import SkillDraftCard from "@/features/agent/skills/SkillDraftCard";
import { getLocale } from "@/shared/i18n";
import { useTranslation } from "react-i18next";
import ChatAvatar from "./ChatAvatar";
import { useAuthStore } from "@/stores/useAuthStore";
import AttachmentComposer from "./AttachmentComposer";
import { FILE_ACCEPT, checkFiles } from "./attachmentFiles";
import AttachmentList from "./AttachmentList";
import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useContext,
  useCallback,
  useId,
  memo,
} from "react";
import {
  Send,
  ArrowRight,
  Sparkles,
  Square,
  Loader2,
  Pencil,
  Copy,
  Check,
  AlertTriangle,
} from "lucide-react";
import { AgentSessionContext } from "@/features/agent/agentSessionContext";
import ChatToolbar from "./ChatToolbar";
import InteractionCard from "./InteractionCard";
import RecentConversations from "./RecentConversations";
import MarkdownText from "./MarkdownText";
import ToolBadge from "./ToolBadge";
import SlashCommandMenu from "./SlashCommandMenu";
import { filterTools } from "./toolCatalog";
import { formatDateTime } from "@/shared/utils/dateTime";
import { TaskProposalMessage } from "./A2UI/TaskProposalMessage";
import { UiSurfaceMessage } from "./A2UI/UiSurfaceMessage";
import { ReplyBlocks } from "./ReplyBlocks";
import SuggestedReplies from "./SuggestedReplies";
import { SkillReadBadge } from "@/features/agent/skills/SkillReadBadge";
import { ChatRunStatus } from "./ChatRunStatus";
import AgentProcessPanel from "./AgentProcessPanel";
import { isIncompleteTurnStatus } from "./toolProcessText";
import {
  hasEditableOrProposalUi,
  parseSuggestedReplies,
} from "@/shared/services/suggestedReplyValidation";

const USER_MESSAGE_STYLE = {
  color: "var(--chat-user-text, #fff)",
  borderColor: "var(--color-accent)",
  background: "var(--color-accent)",
  boxShadow: "var(--shadow-xs)",
};

const BOT_MESSAGE_STYLE = {
  borderColor: "var(--color-line)",
  background: "var(--color-surface)",
  color: "var(--color-text)",
  boxShadow: "var(--shadow-xs)",
};

function UserMessageActions({ text, canEdit, onEdit }) {
  const { t } = useTranslation("agent");
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard?.writeText?.(text);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      /* Clipboard unavailable */
    }
  };

  return (
    <div
      className="chat-user-actions mt-1 flex items-center justify-end gap-0.5 opacity-100 transition-opacity duration-150 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
      data-testid="user-message-actions"
    >
      {text ? (
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? t("messageCopied") : t("copyMessage")}
          title={copied ? t("messageCopied") : t("copyMessage")}
          className="ui-focus-ring inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-transparent text-[var(--v2-muted,var(--color-text-muted))]! transition-colors hover:border-[var(--v2-line,var(--color-line))] hover:bg-[var(--v2-surface,var(--color-surface))] hover:text-[var(--v2-ink,var(--color-text))]!"
        >
          {copied ? (
            <Check size={13} aria-hidden="true" />
          ) : (
            <Copy size={13} aria-hidden="true" />
          )}
        </button>
      ) : null}
      {canEdit ? (
        <button
          type="button"
          onClick={onEdit}
          aria-label={t("editMessage")}
          title={t("editMessage")}
          className="ui-focus-ring inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-transparent text-[var(--v2-muted,var(--color-text-muted))]! transition-colors hover:border-[var(--v2-line,var(--color-line))] hover:bg-[var(--v2-surface,var(--color-surface))] hover:text-[var(--v2-ink,var(--color-text))]!"
        >
          <Pencil size={13} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

function UserMessageEditor({
  initialText,
  subsequentTurnCount,
  submitting,
  error,
  onCancel,
  onSubmit,
}) {
  const { t } = useTranslation("agent");
  const [draft, setDraft] = useState(initialText);
  const textareaRef = useRef(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 76), 260)}px`;
  }, [draft]);

  const trimmed = draft.trim();
  const isUnchanged = trimmed === initialText.trim();
  const canSubmit = Boolean(trimmed) && !isUnchanged && !submitting;

  const handleKeyDown = (event) => {
    if (event.nativeEvent?.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (!submitting) onCancel();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      if (canSubmit) void onSubmit(trimmed);
    }
  };

  return (
    <div
      className="chat-edit-card w-full min-w-0 overflow-hidden rounded-[16px] border border-[var(--v2-accent,var(--color-accent))]/65 bg-[var(--v2-surface,var(--color-surface))] shadow-[0_8px_28px_rgba(0,0,0,0.06),0_0_0_3px_color-mix(in_srgb,var(--v2-accent,var(--color-accent))_12%,transparent)] backdrop-blur-md transition-shadow focus-within:border-[var(--v2-accent,var(--color-accent))] focus-within:shadow-[0_10px_30px_rgba(0,0,0,0.08),0_0_0_3px_color-mix(in_srgb,var(--v2-accent,var(--color-accent))_18%,transparent)]"
      data-testid="user-message-editor"
    >
      <textarea
        ref={textareaRef}
        aria-label={t("editMessageLabel")}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={submitting}
        rows={3}
        maxLength={2000}
        className="block min-h-[76px] max-h-[260px] w-full resize-none border-0 bg-transparent px-3.5 pt-3 pb-2 text-[14.5px] leading-relaxed text-[var(--v2-ink,var(--color-text))]! outline-none! shadow-none! focus:outline-none! focus-visible:outline-none! focus-visible:shadow-none! placeholder:text-[var(--v2-muted,var(--color-text-muted))]"
      />
      {error ? (
        <p
          role="alert"
          className="mx-3.5 mb-2 rounded-lg border border-[var(--color-danger)]/25 bg-[var(--color-danger-soft)] px-2.5 py-1.5 text-xs text-[var(--color-danger)]"
        >
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 border-t border-[var(--v2-line,var(--color-line))] bg-[var(--v2-surface-2,var(--color-surface-subtle))]/50 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          {subsequentTurnCount > 0 ? (
            <p className="m-0 flex items-start gap-1.5 text-xs font-medium leading-snug text-[var(--color-warning)]">
              <AlertTriangle
                size={14}
                aria-hidden="true"
                className="mt-0.5 shrink-0"
              />
              <span>
                {t("editTruncateNotice", { count: subsequentTurnCount })}
              </span>
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="ui-focus-ring inline-flex min-h-[32px] cursor-pointer items-center justify-center rounded-full border border-[var(--v2-line,var(--color-line))] bg-transparent px-3.5 py-1 text-xs font-medium text-[var(--v2-ink,var(--color-text))]! transition-colors hover:bg-[var(--v2-surface-2,var(--color-surface-subtle))] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("cancelEdit")}
          </button>
          <button
            type="button"
            onClick={() => canSubmit && void onSubmit(trimmed)}
            disabled={!canSubmit}
            className="ui-focus-ring inline-flex min-h-[32px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-transparent bg-[var(--v2-accent,var(--color-accent))] px-4 py-1 text-xs font-semibold text-[var(--v2-accent-ink,#ffffff)]! shadow-xs transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 size={13} className="animate-spin" aria-hidden="true" />
            ) : null}
            <span>{submitting ? t("sending") : t("saveAndResend")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

const ChatMessageItem = memo(function ChatMessageItem({
  message,
  userAvatar,
  avatarAppearance,
  conversationId,
  setProposalDirty,
  onRetryReply,
  onRetryTurn,
  onReload,
  disabled,
  wideTranscript,
  isStreamingMessage = false,
  isLatestMessage = false,
  suggestedReplies = undefined,
  suggestedRepliesDisabled = false,
  suggestedRepliesDisabledReason = undefined,
  onSelectSuggestedReply = undefined,
  canEdit = false,
  isEditing = false,
  isDimmed = false,
  subsequentTurnCount = 0,
  editSubmitting = false,
  editError = null,
  onStartEdit = undefined,
  onCancelEdit = undefined,
  onSubmitEdit = undefined,
}) {
  const { t } = useTranslation("agent");
  const isUser = message.sender === "user";
  const openReply = wideTranscript && !isUser;
  const hasCanonicalReply = Boolean(message.reply?.blocks?.length);
  const hasA2ui =
    !hasCanonicalReply && Boolean(message.surface || message.proposal);
  const companionText =
    isUser || hasCanonicalReply
      ? undefined
      : message.companionText?.trim() ||
        (hasA2ui
          ? t(message.proposal ? "proposalIntro" : "surfaceIntro")
          : undefined);
  const hasVisibleBody = Boolean(
    hasCanonicalReply ||
    message.replyLoadFailed ||
    message.surface ||
    message.proposal ||
    message.interaction ||
    companionText ||
    message.text?.trim(),
  );
  const replyRetryBanner = message.replyLoadFailed ? (
    <div className="flex flex-col gap-2">
      <p className="m-0 text-xs text-[var(--color-text-muted)]">
        {t("replyLoadFailed")}
      </p>
      {onRetryReply && (
        <div>
          <button
            type="button"
            onClick={() => void onRetryReply()}
            className="ui-focus-ring inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-[var(--color-line)] bg-[var(--color-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]"
          >
            {t("replyLoadRetry")}
          </button>
        </div>
      )}
    </div>
  ) : null;
  const processPanel = !isUser && (
    <AgentProcessPanel
      toolProgress={message.toolProgress}
      reasoningBlocks={message.reasoningBlocks}
      isLive={isStreamingMessage}
      hasResponseText={Boolean(message.text?.trim() || companionText)}
      compact={!wideTranscript}
      turnStatus={message.turnStatus}
    />
  );
  const skillsRead = !isUser && message.skillsRead?.length > 0 && (
    <div className="mt-2 mb-1 flex flex-wrap gap-1.5">
      {message.skillsRead.map((skill) => (
        <SkillReadBadge key={skill.id + ":" + skill.version} skill={skill} />
      ))}
    </div>
  );
  const hasAttachments = Boolean(conversationId && message.attachments?.length);
  const timestamp = (!isStreamingMessage ||
    hasVisibleBody ||
    hasAttachments) && (
    <time
      className={`chat-message-time block opacity-[0.8] ${isUser ? "text-right" : ""}`}
      dateTime={message.timestamp}
      title={formatDateTime(message.timestamp)}
    >
      {new Date(message.timestamp).toLocaleTimeString(getLocale(), {
        hour: "2-digit",
        minute: "2-digit",
      })}
    </time>
  );

  if (
    message.interaction?.kind === "clarification" &&
    message.interaction.status !== "pending"
  ) {
    return (
      <div
        data-edit-dimmed={isDimmed ? "true" : undefined}
        className={`chat-message-row chat-message-row--agent min-w-0 pl-0 sm:pl-9 ${
          isDimmed
            ? "pointer-events-none opacity-45 transition-opacity duration-200"
            : ""
        }`}
      >
        <InteractionCard interaction={message.interaction}>
          {processPanel}
          {skillsRead}
          {timestamp}
        </InteractionCard>
      </div>
    );
  }

  return (
    <div
      data-edit-dimmed={isDimmed ? "true" : undefined}
      className={`chat-message-row ${
        isDimmed
          ? "pointer-events-none opacity-45 transition-opacity duration-200"
          : ""
      } ${
        openReply
          ? "chat-message-row--agent chat-message-row--open grid grid-cols-[24px_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5 sm:grid-cols-[28px_minmax(0,1fr)] sm:items-start sm:gap-y-0"
          : `flex flex-wrap items-start gap-[8px] ${isUser ? "group chat-message-row--user flex-row-reverse" : "chat-message-row--agent"}`
      }`}
    >
      <ChatAvatar
        key={isUser ? userAvatar || "default" : "agent"}
        appearance={avatarAppearance}
        isUser={isUser}
        src={isUser ? userAvatar : undefined}
      />
      {openReply && (
        <p className="col-start-2 row-start-1 m-0 text-sm font-semibold text-[var(--color-text)] sm:mb-2 sm:pt-0.5">
          {t("orbitAgent")}
        </p>
      )}
      {isUser && isEditing ? (
        <div className="chat-user-stack flex min-w-0 flex-1 flex-col items-end gap-1.5">
          {hasAttachments ? (
            <AttachmentList
              conversationId={conversationId}
              files={message.attachments}
              align="end"
            />
          ) : null}
          <UserMessageEditor
            key={message.id}
            initialText={message.text ?? ""}
            subsequentTurnCount={subsequentTurnCount}
            submitting={editSubmitting}
            error={editError}
            onCancel={onCancelEdit}
            onSubmit={onSubmitEdit}
          />
        </div>
      ) : isUser ? (
        <div className="chat-user-stack flex min-w-0 max-w-[calc(100%_-_36px)] flex-col items-end gap-1.5">
          {hasAttachments ? (
            <AttachmentList
              conversationId={conversationId}
              files={message.attachments}
              align="end"
            />
          ) : null}
          {hasVisibleBody ? (
            <div
              className="chat-message chat-message--user min-w-0 w-fit max-w-full rounded-2xl rounded-br-sm border px-4 py-3"
              style={USER_MESSAGE_STYLE}
            >
              <div
                className={`whitespace-pre-wrap ${
                  wideTranscript
                    ? "wrap-anywhere text-[15px] leading-normal"
                    : "text-sm break-words"
                }`}
              >
                {(() => {
                  const match = message.text?.match(
                    /^\[(?:Skill|Tool):\s*([a-zA-Z0-9_-]+)\]\s*([\s\S]*)$/,
                  );
                  if (match) {
                    return (
                      <>
                        <div className="mb-1.5">
                          <ToolBadge
                            tool={match[1]}
                            size="sm"
                            className="bg-white/20 border-white/40 text-inherit"
                          />
                        </div>
                        <MarkdownText text={match[2]} />
                      </>
                    );
                  }
                  return <MarkdownText text={message.text} />;
                })()}
              </div>
              {timestamp}
            </div>
          ) : (
            <div className="text-[var(--v2-muted,var(--color-text-muted))]">
              {timestamp}
            </div>
          )}
          <UserMessageActions
            text={message.text}
            canEdit={canEdit}
            onEdit={() => onStartEdit?.(message)}
          />
        </div>
      ) : (
        <div
          className={`chat-message min-w-0 ${
            openReply
              ? "chat-message--bot col-span-2 row-start-2 w-full max-w-full! text-base sm:col-span-1 sm:col-start-2 sm:max-w-[min(100%,88ch)]!"
              : isUser
                ? "chat-message--user rounded-2xl rounded-br-sm border px-4 py-3"
                : "chat-message--bot w-fit rounded-2xl rounded-bl-sm border px-4 py-3"
          }`}
          style={
            isUser
              ? USER_MESSAGE_STYLE
              : openReply
                ? undefined
                : BOT_MESSAGE_STYLE
          }
        >
          {processPanel}
          {hasVisibleBody && (
            <div
              className={`whitespace-pre-wrap ${
                openReply
                  ? "wrap-anywhere text-[15px] leading-relaxed [&>h1]:text-[19px] [&>h2]:text-[17px] [&>:is(h3,h4,ol,ul)]:[font-size:inherit] [&>:is(ol,ul)]:[line-height:inherit]"
                  : wideTranscript
                    ? "wrap-anywhere text-[15px] leading-normal"
                    : "text-sm break-words"
              }`}
            >
              {hasA2ui && companionText && (
                <div className="mb-3">
                  <MarkdownText text={companionText} />
                </div>
              )}
              {hasCanonicalReply ? (
                <>
                  <ReplyBlocks
                    reply={message.reply}
                    turnId={message.turnId}
                    conversationId={conversationId}
                    disabled={Boolean(
                      disabled ||
                      isIncompleteTurnStatus(message.turnStatus) ||
                      isStreamingMessage,
                    )}
                    onDirtyChange={setProposalDirty}
                    uiActionOutcomes={message.uiActionOutcomes}
                    isHistorical={Boolean(message.isHistorical)}
                  />
                  {isStreamingMessage && message.text?.trim() && (
                    <div className="mt-3">
                      <MarkdownText text={message.text} />
                    </div>
                  )}
                  {replyRetryBanner && (
                    <div className="mt-3">{replyRetryBanner}</div>
                  )}
                </>
              ) : message.replyLoadFailed ? (
                <div className="flex flex-col gap-2">
                  {message.text && <MarkdownText text={message.text} />}
                  {replyRetryBanner}
                </div>
              ) : message.surface ? (
                <UiSurfaceMessage
                  key={`${conversationId}:${message.proposal?.id ?? message.surface.a2ui?.surfaceId ?? message.id}`}
                  surface={message.surface}
                  conversationId={conversationId}
                  turnId={message.turnId}
                  actionBindings={message.actionBindings}
                  uiActionOutcomes={message.uiActionOutcomes}
                  proposalEnvelope={
                    message.proposal
                      ? {
                          proposal: message.proposal,
                          text: message.text,
                          a2ui: message.a2ui,
                          surface: message.surface,
                        }
                      : undefined
                  }
                  onDirtyChange={setProposalDirty}
                  isHistorical={Boolean(message.isHistorical)}
                  disabled={Boolean(
                    disabled || isIncompleteTurnStatus(message.turnStatus),
                  )}
                />
              ) : message.proposal ? (
                <TaskProposalMessage
                  key={`${conversationId}:${message.proposal.id}`}
                  envelope={{
                    proposal: message.proposal,
                    text: message.text,
                    a2ui: message.a2ui,
                  }}
                  onDirtyChange={setProposalDirty}
                  disabled={disabled}
                />
              ) : message.interaction ? (
                <InteractionCard
                  interaction={message.interaction}
                  disabled
                  embedded
                />
              ) : (
                <>
                  {(() => {
                    const match = message.text?.match(
                      /^\[(?:Skill|Tool):\s*([a-zA-Z0-9_-]+)\]\s*([\s\S]*)$/,
                    );
                    if (match) {
                      return (
                        <>
                          <div className="mb-1.5">
                            <ToolBadge
                              tool={match[1]}
                              size="sm"
                              className={
                                isUser
                                  ? "bg-white/20 border-white/40 text-inherit"
                                  : ""
                              }
                            />
                          </div>
                          <MarkdownText text={match[2]} />
                        </>
                      );
                    }
                    return <MarkdownText text={message.text} />;
                  })()}
                </>
              )}
            </div>
          )}
          {!isUser && (message.skillDraft || message.skillDraftRef) && (
            <SkillDraftCard
              reference={message.skillDraftRef}
              draft={message.skillDraft}
            />
          )}
          {skillsRead}
          {isIncompleteTurnStatus(message.turnStatus) && (
            <ChatRunStatus
              run={null}
              status={message.turnStatus}
              terminalReason={message.terminalReason}
              hasRetainedContent={Boolean(hasVisibleBody)}
              hasRetainedUiLock={Boolean(
                hasA2ui ||
                message.reply?.blocks?.some((block) => block.kind === "ui"),
              )}
              activities={message.activities}
              toolProgress={message.toolProgress}
              replyLoadFailed={message.replyLoadFailed}
              canRetryTurn={Boolean(
                isLatestMessage &&
                !isUser &&
                !disabled &&
                !isStreamingMessage &&
                Boolean(message.turnId) &&
                Boolean(onRetryTurn),
              )}
              onRetryReply={onRetryReply}
              onRetryTurn={
                message.turnId && onRetryTurn
                  ? () => onRetryTurn(message.turnId)
                  : undefined
              }
              onReload={onReload}
            />
          )}
          {!isUser && (
            <AttachmentList
              conversationId={conversationId}
              files={message.attachments}
              align="start"
            />
          )}
          {timestamp}
        </div>
      )}
      {suggestedReplies?.replies?.length ? (
        <div
          className={
            openReply
              ? "col-span-2 row-start-3 min-w-0 sm:col-span-1 sm:col-start-2 sm:max-w-[min(100%,88ch)]"
              : "basis-full min-w-0 pl-9"
          }
        >
          <SuggestedReplies
            replies={suggestedReplies.replies}
            disabled={suggestedRepliesDisabled}
            disabledReason={suggestedRepliesDisabledReason}
            onSelect={onSelectSuggestedReply}
          />
        </div>
      ) : null}
    </div>
  );
});

const ChatField = ({
  messages,
  onSendMessage,
  isTyping = false,
  disabled = false,
  chat,
  avatarAppearance = "default",
  showWelcome = true,
  workspaceComposer = false,
  startHeading = /** @type {string | undefined} */ (undefined),
  starters = /** @type {import("react").ReactNode} */ (undefined),
}) => {
  const { t } = useTranslation("agent");
  const wideTranscript = workspaceComposer && !startHeading;

  const userAvatar = useAuthStore((state) => state.user?.avatarUrl);
  const agentSession = useContext(AgentSessionContext);
  const [localFiles, setLocalFiles] = useState([]);
  const [localInputValue, setLocalInputValue] = useState("");

  const files = agentSession ? agentSession.draft.files : localFiles;
  const setFiles = useCallback(
    (action) => {
      if (agentSession) {
        agentSession.setDraft((prev) => ({
          ...prev,
          files: typeof action === "function" ? action(prev.files) : action,
        }));
      } else {
        setLocalFiles(action);
      }
    },
    [agentSession],
  );

  const inputValue = agentSession ? agentSession.draft.text : localInputValue;
  const setInputValue = useCallback(
    (action) => {
      if (agentSession) {
        agentSession.setDraft((prev) => ({
          ...prev,
          text: typeof action === "function" ? action(prev.text) : action,
        }));
      } else {
        setLocalInputValue(action);
      }
    },
    [agentSession],
  );

  const [fileError, setFileError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [sendingSuggestion, setSendingSuggestion] = useState(false);
  const [stoppingTurn, setStoppingTurn] = useState(null);
  const [stopErrorTurn, setStopErrorTurn] = useState(null);
  const [localQuestionChanged, setLocalQuestionChanged] = useState(false);
  const [editState, setEditState] = useState(
    /** @type {{ conversationId: string | undefined; messageId: string; turnId: string; error: string | null; submitting: boolean } | null} */ (
      null
    ),
  );
  const activeEditState =
    editState && editState.conversationId === chat?.conversationId
      ? editState
      : null;
  const composerModeId = useId();
  const fileInputRef = useRef(null);
  const imageInputRef = useRef(null);
  const previousConversation = useRef(chat?.conversationId);
  useEffect(() => {
    if (
      previousConversation.current &&
      previousConversation.current !== chat?.conversationId
    ) {
      if (!agentSession) {
        setFiles([]);
        setInputValue("");
      }
      setFileError(null);
      setSelectedTool(null);
      setIsSlashMenuOpen(false);
    }
    if (previousConversation.current !== chat?.conversationId) {
      setLocalQuestionChanged(false);
    }
    previousConversation.current = chat?.conversationId;
  }, [chat?.conversationId, agentSession, setFiles, setInputValue]);
  const chooseFiles = (event) => {
    const next = [...files, ...Array.from(event.target.files || [])];
    event.target.value = "";
    const error = checkFiles(next);
    setFileError(error);
    if (!error) setFiles(next);
  };

  const handlePaste = (event) => {
    const clipboardData = event.clipboardData;
    if (!clipboardData) return;

    let pastedFiles = [];
    if (clipboardData.files && clipboardData.files.length > 0) {
      pastedFiles = Array.from(clipboardData.files).filter(
        (file) => file.type && file.type.startsWith("image/"),
      );
    } else if (clipboardData.items && clipboardData.items.length > 0) {
      const items = Array.from(clipboardData.items);
      const imageItems = items.filter(
        (item) => item.type && item.type.startsWith("image/"),
      );
      pastedFiles = imageItems
        .map((item) =>
          typeof item.getAsFile === "function" ? item.getAsFile() : null,
        )
        .filter(Boolean);
    }

    if (pastedFiles.length > 0) {
      event.preventDefault();
      const next = [...files, ...pastedFiles];
      const error = checkFiles(next);
      setFileError(error);
      if (!error) setFiles(next);
    }
  };
  const [selectedTool, setSelectedTool] = useState(null);
  const [slashQuery, setSlashQuery] = useState("");
  const [isSlashMenuOpen, setIsSlashMenuOpen] = useState(false);
  const [selectedToolIndex, setSelectedToolIndex] = useState(0);
  const [messageInteractionId, setMessageInteractionId] = useState(null);
  const pendingInteraction =
    chat?.interaction?.status === "pending" ? chat.interaction : null;
  const interactionId = pendingInteraction?.id;
  const showChatInput =
    Boolean(interactionId) && messageInteractionId === interactionId;
  const waitingForAnswer = Boolean(interactionId && !showChatInput);
  const activeReplyQuestion =
    chat?.replyToInteractionId &&
    pendingInteraction?.kind === "clarification" &&
    chat.replyToInteractionId === pendingInteraction.id &&
    pendingInteraction.allowCustomAnswer
      ? pendingInteraction
      : null;
  const isReplyMode = Boolean(
    activeReplyQuestion || chat?.replyToInteractionId,
  );
  const hasModeStatus = Boolean(
    isReplyMode || pendingInteraction || showChatInput,
  );
  const showQuestionChangedNotice = Boolean(
    chat?.questionChanged || localQuestionChanged,
  );
  const interactionBusy = Boolean(
    chat?.loading ||
    chat?.sending ||
    chat?.pending ||
    chat?.error ||
    chat?.isStreaming,
  );
  const run = chat?.runStream?.snapshot ?? chat?.activeRun;
  const activeRun =
    run?.status === "processing" || run?.status === "stopping" ? run : null;
  const showStop = Boolean(activeRun && chat?.stop);
  const stopping =
    showStop &&
    (activeRun.status === "stopping" || stoppingTurn === activeRun.turnId);
  const actionLabel = t(
    showStop ? (stopping ? "stopping" : "stop") : "sendMessage",
  );

  const stopResponse = async () => {
    if (!showStop || stopping) return;
    const turnId = activeRun.turnId;
    setStoppingTurn(turnId);
    setStopErrorTurn(null);
    try {
      await chat.stop();
    } catch {
      setStopErrorTurn(turnId);
    } finally {
      setStoppingTurn((current) => (current === turnId ? null : current));
    }
  };
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const interactionFocusRef = useRef(null);
  const interactionContainerRef = useRef(null);

  useLayoutEffect(() => {
    const target = interactionFocusRef.current;
    interactionFocusRef.current = null;
    if (target === "message" && showChatInput) {
      textareaRef.current?.focus();
    }
    if (target === "answer" && waitingForAnswer) {
      const card = interactionContainerRef.current?.querySelector("form");
      const answer =
        card?.querySelector("textarea:enabled") ??
        card?.querySelector("input:checked:enabled") ??
        card?.querySelector("input:enabled, button:enabled");
      answer?.focus();
    }
  }, [showChatInput, waitingForAnswer]);

  const handleSwitchToMessage = useCallback(() => {
    interactionFocusRef.current = "message";
    setMessageInteractionId(interactionId ?? null);
  }, [interactionId]);

  const handleBackToQuestion = useCallback(() => {
    interactionFocusRef.current = "answer";
    setMessageInteractionId(null);
  }, []);

  const handleExitReplyMode = useCallback(() => {
    chat?.newMessage?.();
    textareaRef.current?.focus();
  }, [chat]);

  const availableTools = filterTools(slashQuery);

  const scrollContainerRef = useRef(null);
  const isUserScrolledUp = useRef(false);
  const scrollRafId = useRef(null);
  const suggestionLockRef = useRef(false);

  const tailMessage = messages.at(-1);
  const tailEligible = Boolean(
    chat?.capabilities?.suggestedReplies &&
    tailMessage &&
    tailMessage.sender === "bot" &&
    !isIncompleteTurnStatus(tailMessage.turnStatus) &&
    !activeRun &&
    !chat?.isStreaming &&
    !isTyping &&
    !chat?.interaction &&
    !hasEditableOrProposalUi(tailMessage) &&
    !(
      tailMessage.resultRef &&
      !tailMessage.reply &&
      !tailMessage.replyLoadFailed
    ) &&
    (tailMessage.reply?.blocks?.length ||
      tailMessage.replyLoadFailed ||
      (typeof tailMessage.text === "string" &&
        tailMessage.text.trim().length > 0)),
  );
  const validTailSuggestions = tailEligible
    ? parseSuggestedReplies(tailMessage?.suggestedReplies)
    : undefined;
  const eligibleTailId = validTailSuggestions ? tailMessage?.id : null;

  const hasComposerDraft = Boolean(
    inputValue.trim() || files.length > 0 || selectedTool,
  );
  const suggestionsDisabled = Boolean(
    disabled ||
    chat?.loading ||
    chat?.sending ||
    chat?.pending ||
    chat?.locked ||
    submitting ||
    sendingSuggestion ||
    hasComposerDraft,
  );
  const suggestionsDisabledReason = hasComposerDraft
    ? t("suggestedRepliesClearDraftFirst")
    : undefined;

  const latestConversationIdRef = useRef(chat?.conversationId);
  const latestEligibleTailIdRef = useRef(eligibleTailId);
  const latestInteractionRef = useRef(chat?.interaction);
  const latestInputValueRef = useRef(inputValue);
  const optionClickLockRef = useRef(false);
  const staleCustomDraftRef = useRef(
    /** @type {{ conversationId: string | undefined; sessionRevision: number; text: string } | null} */ (
      null
    ),
  );
  useEffect(() => {
    latestConversationIdRef.current = chat?.conversationId;
    latestEligibleTailIdRef.current = eligibleTailId;
    latestInteractionRef.current = chat?.interaction;
    latestInputValueRef.current = inputValue;
  }, [chat?.conversationId, eligibleTailId, chat?.interaction, inputValue]);

  useEffect(() => {
    const saved = staleCustomDraftRef.current;
    if (!chat?.questionChanged || !saved) return;
    staleCustomDraftRef.current = null;
    if (
      saved.conversationId === chat?.conversationId &&
      saved.sessionRevision === useAuthStore.getState().sessionRevision &&
      !latestInputValueRef.current.trim()
    ) {
      setInputValue(saved.text);
    }
  }, [chat?.questionChanged, chat?.conversationId, setInputValue]);

  const handleAnswerInteraction = useCallback(
    async (targetInteractionId, value, cancel = false) => {
      if (
        optionClickLockRef.current ||
        interactionBusy ||
        disabled ||
        submitting ||
        !chat?.answer
      ) {
        return;
      }
      const startSessionRevision = useAuthStore.getState().sessionRevision;
      const startConversationId = latestConversationIdRef.current;
      const customDraft =
        !cancel && typeof value?.customAnswer === "string"
          ? value.customAnswer.trim()
          : "";
      optionClickLockRef.current = true;
      try {
        if (chat?.confirmDiscard) {
          const ok = await chat.confirmDiscard({
            includeComposerDraft: false,
          });
          if (!ok) return;
        }
        if (
          useAuthStore.getState().sessionRevision !== startSessionRevision ||
          latestConversationIdRef.current !== startConversationId
        ) {
          return;
        }
        isUserScrolledUp.current = false;
        if (customDraft) {
          staleCustomDraftRef.current = {
            conversationId: startConversationId,
            sessionRevision: startSessionRevision,
            text: customDraft,
          };
        } else {
          staleCustomDraftRef.current = null;
        }
        const accepted = await chat.answer(value, cancel, targetInteractionId);
        if (accepted !== false) {
          staleCustomDraftRef.current = null;
        }
      } catch (error) {
        setFileError(
          error instanceof Error
            ? error.message
            : t("unableToSendPleaseTryAgain"),
        );
      } finally {
        optionClickLockRef.current = false;
      }
    },
    [interactionBusy, disabled, submitting, chat, t],
  );

  const handleSelectSuggestedReply = useCallback(
    async (text) => {
      if (
        suggestionLockRef.current ||
        suggestionsDisabled ||
        !eligibleTailId ||
        !onSendMessage
      ) {
        return;
      }
      const startSessionRevision = useAuthStore.getState().sessionRevision;
      const startConversationId = latestConversationIdRef.current;
      const startTailId = eligibleTailId;
      suggestionLockRef.current = true;
      setSendingSuggestion(true);
      try {
        if (chat?.confirmDiscard) {
          const ok = await chat.confirmDiscard({
            includeComposerDraft: false,
          });
          if (!ok) return;
        }
        if (
          useAuthStore.getState().sessionRevision !== startSessionRevision ||
          latestConversationIdRef.current !== startConversationId ||
          latestEligibleTailIdRef.current !== startTailId
        ) {
          return;
        }
        isUserScrolledUp.current = false;
        await onSendMessage(text);
      } catch (error) {
        setFileError(
          error instanceof Error
            ? error.message
            : t("unableToSendPleaseTryAgain"),
        );
      } finally {
        suggestionLockRef.current = false;
        setSendingSuggestion(false);
      }
    },
    [suggestionsDisabled, eligibleTailId, onSendMessage, chat, t],
  );

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isUserScrolledUp.current = distanceFromBottom > 100;
  };

  const scrollToBottom = useCallback(() => {
    if (isUserScrolledUp.current) return;
    if (
      messagesEndRef.current?.closest(
        '.ui-assistant-presence[data-open="false"]',
      )
    )
      return;

    if (scrollRafId.current !== null) return;
    scrollRafId.current = requestAnimationFrame(() => {
      scrollRafId.current = null;
      messagesEndRef.current?.scrollIntoView?.({
        behavior: "instant",
        block: "end",
      });
    });
  }, []);

  useEffect(() => {
    if (messages.length || isTyping) scrollToBottom();
  }, [messages, isTyping, scrollToBottom]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    let previousHeight = el.clientHeight;
    const observer = new ResizeObserver(() => {
      const nextHeight = el.clientHeight;
      if (
        nextHeight > 0 &&
        nextHeight < previousHeight &&
        !isUserScrolledUp.current
      ) {
        el.scrollTop = el.scrollHeight;
      }
      previousHeight = nextHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (scrollRafId.current !== null) {
        cancelAnimationFrame(scrollRafId.current);
        scrollRafId.current = null;
      }
    };
  }, []);

  const handleInputChange = (e) => {
    const value = e.target.value;
    setInputValue(value);

    // If no tool selected yet, check for slash trigger
    if (!selectedTool && !disabled) {
      const slashMatch = value.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);
      if (slashMatch) {
        setSlashQuery(slashMatch[1]);
        setIsSlashMenuOpen(true);
        setSelectedToolIndex(0);
        return;
      }
    }
    setIsSlashMenuOpen(false);
  };

  const handleSelectTool = (tool) => {
    setSelectedTool(tool);
    const cleaned = inputValue.replace(/(?:^|\s)\/[a-zA-Z0-9_-]*$/, "").trim();
    setInputValue(cleaned);
    setIsSlashMenuOpen(false);
    textareaRef.current?.focus();
  };

  const handleSubmit = async (e) => {
    e?.preventDefault?.();
    const trimmed = inputValue.trim();
    if (
      (trimmed || selectedTool) &&
      (!files.length || trimmed) &&
      !disabled &&
      !submitting
    ) {
      const startSessionRevision = useAuthStore.getState().sessionRevision;
      const startConversationId = latestConversationIdRef.current;
      const isSameScope = (allowCreatedConversation = false) =>
        useAuthStore.getState().sessionRevision === startSessionRevision &&
        (latestConversationIdRef.current === startConversationId ||
          (allowCreatedConversation &&
            !startConversationId &&
            Boolean(latestConversationIdRef.current)));

      const boundInteractionId = chat?.replyToInteractionId ?? null;
      const isBoundQuestionEligible = (target) =>
        Boolean(
          target &&
          target.id === boundInteractionId &&
          target.status === "pending" &&
          target.kind === "clarification" &&
          target.allowCustomAnswer,
        );

      if (
        boundInteractionId &&
        !isBoundQuestionEligible(latestInteractionRef.current)
      ) {
        chat?.newMessage?.();
        setLocalQuestionChanged(true);
        void chat?.reload?.();
        return;
      }

      const submittedTool = selectedTool;
      const submittedFiles = [...files];
      const fullMessage = submittedTool
        ? `[Skill: ${submittedTool.id}] ${trimmed}`
        : trimmed;
      const selection = boundInteractionId
        ? { interactionId: boundInteractionId, customAnswer: fullMessage }
        : undefined;
      setLocalQuestionChanged(false);

      if (!submittedFiles.length) {
        setInputValue("");
        setSelectedTool(null);
        setIsSlashMenuOpen(false);
        const restoreDraft = () => {
          if (!isSameScope(true)) return;
          setInputValue((current) =>
            current ? `${trimmed}\n\n${current}` : trimmed,
          );
          setSelectedTool((current) => current ?? submittedTool);
        };
        try {
          const accepted = selection
            ? await onSendMessage(fullMessage, selection)
            : await onSendMessage(fullMessage);
          if (accepted === false) restoreDraft();
        } catch (error) {
          restoreDraft();
          if (isSameScope(true)) {
            setFileError(
              error instanceof Error
                ? error.message
                : t("unableToSendPleaseTryAgain"),
            );
          }
        }
        return;
      }
      setSubmitting(true);
      isUserScrolledUp.current = false;
      try {
        const accepted = await onSendMessage(
          fullMessage,
          selection,
          submittedFiles,
        );
        if (accepted !== false && isSameScope(true)) {
          setInputValue("");
          setFiles([]);
          setFileError(null);
          setSelectedTool(null);
          setIsSlashMenuOpen(false);
        }
      } catch (error) {
        if (isSameScope(true)) {
          setFileError(
            error instanceof Error
              ? error.message
              : t("unableToSendPleaseTryAgain"),
          );
        }
      } finally {
        setSubmitting(false);
      }
    }
  };

  const handleKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (isSlashMenuOpen && e.key === "Escape") {
      e.preventDefault();
      setIsSlashMenuOpen(false);
      return;
    }
    if (isSlashMenuOpen && availableTools.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedToolIndex((prev) => (prev + 1) % availableTools.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedToolIndex(
          (prev) => (prev - 1 + availableTools.length) % availableTools.length,
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        handleSelectTool(availableTools[selectedToolIndex]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setIsSlashMenuOpen(false);
        return;
      }
    }

    if (e.key === "Backspace" && selectedTool && inputValue === "") {
      e.preventDefault();
      setSelectedTool(null);
      return;
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const transcriptMessages = messages.filter(
    (message) =>
      !(
        pendingInteraction && message.interaction?.id === pendingInteraction.id
      ),
  );

  const canEditAnyMessage = Boolean(
    chat?.editTurn &&
    !disabled &&
    !chat?.loading &&
    !chat?.sending &&
    !chat?.pending &&
    !chat?.error &&
    !chat?.isStreaming &&
    !activeRun &&
    !submitting,
  );

  const editingIndex = activeEditState
    ? transcriptMessages.findIndex((m) => m.id === activeEditState.messageId)
    : -1;

  const subsequentTurnCount = (() => {
    if (editingIndex === -1 || !activeEditState) return 0;
    const laterTurnKeys = new Set();
    for (let i = editingIndex + 1; i < transcriptMessages.length; i += 1) {
      const m = transcriptMessages[i];
      const key =
        m.turnId ??
        (typeof m.id === "string"
          ? m.id.replace(/:(user|bot)$/, "")
          : String(i));
      if (key !== activeEditState.turnId) {
        laterTurnKeys.add(key);
      }
    }
    return laterTurnKeys.size;
  })();

  const handleStartEdit = useCallback(
    (targetMessage) => {
      if (!canEditAnyMessage) return;
      const targetTurnId =
        targetMessage.turnId ??
        (typeof targetMessage.id === "string" &&
        targetMessage.id.endsWith(":user")
          ? targetMessage.id.slice(0, -5)
          : undefined);
      if (!targetTurnId || targetMessage.replyToInteractionId) return;
      setEditState({
        conversationId: chat?.conversationId,
        messageId: targetMessage.id,
        turnId: targetTurnId,
        error: null,
        submitting: false,
      });
    },
    [canEditAnyMessage, chat?.conversationId],
  );

  const handleCancelEdit = useCallback(() => {
    setEditState(null);
  }, []);

  const handleSubmitEdit = useCallback(
    async (nextText) => {
      if (!activeEditState || !chat?.editTurn || activeEditState.submitting) {
        return;
      }
      const { conversationId: startCid, messageId, turnId } = activeEditState;
      setEditState((current) =>
        current && current.messageId === messageId
          ? { ...current, submitting: true, error: null }
          : current,
      );
      try {
        const result = await chat.editTurn(turnId, nextText);
        if (result?.ok) {
          isUserScrolledUp.current = false;
          setEditState(null);
          return;
        }
        setEditState((current) =>
          current &&
          current.conversationId === startCid &&
          current.messageId === messageId
            ? {
                ...current,
                submitting: false,
                error: result?.error || t("editMessageFailed"),
              }
            : current,
        );
      } catch (err) {
        setEditState((current) =>
          current &&
          current.conversationId === startCid &&
          current.messageId === messageId
            ? {
                ...current,
                submitting: false,
                error:
                  err instanceof Error ? err.message : t("editMessageFailed"),
              }
            : current,
        );
      }
    },
    [activeEditState, chat, t],
  );

  return (
    <div
      className={`flex h-full min-h-0 flex-col ${startHeading ? "overflow-y-auto overscroll-contain" : ""}`}
    >
      {startHeading && (
        <h3 className="mx-auto mt-auto mb-3 w-full max-w-[760px] px-3 pt-2 text-center text-[clamp(1.3rem,5.5vw,1.65rem)] leading-tight font-semibold tracking-tight text-[var(--v2-ink)] md:mb-5 md:px-4 md:pt-6 md:text-[clamp(1.45rem,3.5vw,2.25rem)]">
          {startHeading}
        </h3>
      )}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className={`chat-messages min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin] [scroll-padding-block:16px] [&>_*]:w-full ${
          wideTranscript
            ? "space-y-4 px-0.5 py-2.5 sm:space-y-8 sm:px-1 sm:py-4"
            : "space-y-4 p-4 [&>_*]:max-w-[760px]"
        } ${startHeading ? "hidden" : ""}`}
      >
        {chat?.before && (
          <button
            type="button"
            className="ui-focus-ring text-sm underline"
            disabled={chat.loading}
            onClick={chat.loadEarlier}
          >
            {t("loadEarlierMessages")}
          </button>
        )}
        {transcriptMessages.length === 0 ? (
          !showWelcome ? null : chat && !chat.loading && !chat.interaction ? (
            <div
              className="chat-welcome [&_>_h2]:text-[23px] [&_>_h2]:[line-height:1.3] [&_>_h2]:[font-weight:650]
              [&_>_h2]:[letter-spacing:-0.5px] [&_>_h2]:max-w-[320px] [&_>_p]:text-[14px] [&_>_p]:[line-height:1.65]
              [&_>_p]:text-[var(--color-text-muted)] [&_>_p]:mt-[12px] [&_>_p]:max-w-[340px]"
            >
              <div className="chat-welcome-icon grid place-items-center rounded-[16px] text-[var(--color-accent)] [background:var(--color-accent-soft)]">
                <Sparkles size={24} />
              </div>
              <h2>{t("letSMakeYourDayMoreManageable")}</h2>
              <p>{t("planYourDayReviewYourTasksOrBreakDownAGoal")}</p>
              <div
                className="chat-starters grid gap-[8px] [&_button]:flex [&_button]:items-center [&_button]:justify-between
                [&_button]:gap-[12px] [&_button]:rounded-[12px] [&_button]:p-[13px_14px]
                [&_button]:[background:var(--color-surface)] [&_button]:text-left [&_button]:cursor-pointer"
              >
                {[
                  [t("planMyDay"), "Help me plan my tasks for today."],
                  [t("reviewUpcomingTasks"), "Show me my upcoming tasks."],
                  [
                    t("breakDownAGoal"),
                    "Help me break down a goal into actionable steps.",
                  ],
                ].map(([label, prompt]) => (
                  <button
                    key={label}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setInputValue(prompt);
                      textareaRef.current?.focus();
                    }}
                  >
                    <span>{label}</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                ))}
              </div>
              <RecentConversations
                onOpen={chat.openConversation}
                disabled={chat.locked}
              />
            </div>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-[var(--color-text-muted)]">
              {t("startWithSomethingYouNeedHelpWith")}
            </div>
          )
        ) : (
          transcriptMessages.map((message, index) => {
            const resolvedTurnId =
              message.turnId ??
              (typeof message.id === "string" && message.id.endsWith(":user")
                ? message.id.slice(0, -5)
                : undefined);
            const messageCanEdit = Boolean(
              canEditAnyMessage &&
              message.sender === "user" &&
              resolvedTurnId &&
              !message.replyToInteractionId,
            );
            const isEditingMessage = Boolean(
              activeEditState && activeEditState.messageId === message.id,
            );
            const isDimmedMessage = editingIndex !== -1 && index > editingIndex;

            return (
              <ChatMessageItem
                key={message.id}
                message={message}
                userAvatar={userAvatar}
                avatarAppearance={avatarAppearance}
                conversationId={chat?.conversationId}
                setProposalDirty={chat?.setProposalDirty}
                onRetryReply={chat?.runStream?.retryReplyHydration}
                onRetryTurn={chat?.retryTurn}
                onReload={chat?.reload}
                disabled={Boolean(chat?.loading || chat?.sending)}
                wideTranscript={wideTranscript}
                isStreamingMessage={Boolean(
                  activeRun && message.id === `${activeRun.turnId}:bot`,
                )}
                isLatestMessage={index === transcriptMessages.length - 1}
                suggestedReplies={
                  message.id === eligibleTailId
                    ? validTailSuggestions
                    : undefined
                }
                suggestedRepliesDisabled={suggestionsDisabled}
                suggestedRepliesDisabledReason={suggestionsDisabledReason}
                onSelectSuggestedReply={
                  message.id === eligibleTailId
                    ? handleSelectSuggestedReply
                    : undefined
                }
                canEdit={messageCanEdit}
                isEditing={isEditingMessage}
                isDimmed={isDimmedMessage}
                subsequentTurnCount={isEditingMessage ? subsequentTurnCount : 0}
                editSubmitting={
                  isEditingMessage ? activeEditState.submitting : false
                }
                editError={isEditingMessage ? activeEditState.error : null}
                onStartEdit={handleStartEdit}
                onCancelEdit={handleCancelEdit}
                onSubmitEdit={handleSubmitEdit}
              />
            );
          })
        )}

        {isTyping && !activeRun && !chat?.runStream?.streamingMessage && (
          <div
            className={
              wideTranscript
                ? "chat-message-row chat-message-row--agent chat-message-row--open grid grid-cols-[24px_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5 sm:grid-cols-[28px_minmax(0,1fr)] sm:items-start sm:gap-y-0"
                : "chat-message-row flex items-start gap-[8px] chat-message-row--agent"
            }
          >
            <ChatAvatar appearance={avatarAppearance} />
            {wideTranscript && (
              <p className="col-start-2 row-start-1 m-0 text-sm font-semibold text-[var(--color-text)] sm:mb-2 sm:pt-0.5">
                {t("orbitAgent")}
              </p>
            )}
            <div
              className={
                wideTranscript
                  ? "chat-message chat-message--bot col-span-2 row-start-2 min-w-0 w-full max-w-full! text-base sm:col-span-1 sm:col-start-2 sm:max-w-[min(100%,88ch)]!"
                  : "chat-message chat-message--bot min-w-0 w-fit rounded-2xl rounded-bl-sm border px-4 py-3"
              }
              style={wideTranscript ? undefined : BOT_MESSAGE_STYLE}
            >
              <AgentProcessPanel
                toolProgress={[]}
                isLive
                hasResponseText={false}
                compact={!wideTranscript}
              />
            </div>
          </div>
        )}

        <ChatRunStatus
          run={activeRun}
          connection={chat?.runStream?.connection ?? chat?.connection ?? "idle"}
          hideToolProgress
          onStop={undefined}
          onReconnect={chat?.reconnect}
        />

        <div ref={messagesEndRef} />
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={FILE_ACCEPT}
        aria-label={t("chooseFiles")}
        className="hidden"
        disabled={disabled || submitting}
        onChange={chooseFiles}
      />
      <input
        ref={imageInputRef}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.gif,.webp"
        aria-label={t("chooseImages")}
        className="hidden"
        disabled={disabled || submitting}
        onChange={chooseFiles}
      />

      <div
        className={`chat-composer relative shrink-0 ${workspaceComposer ? "agent-workspace-composer mx-auto w-full" : ""} ${startHeading ? "max-w-[760px]" : ""} [&_>_.chat-error]:shrink-0 [&_>_.chat-error]:mb-[10px] ${waitingForAnswer ? "chat-composer--answer flex flex-col min-h-[0]" : ""}`}
      >
        <AttachmentComposer
          files={files}
          disabled={disabled || submitting}
          embedded={workspaceComposer}
          showHint={!workspaceComposer}
          onRemove={(index) => {
            setFiles((current) => current.filter((_, i) => i !== index));
            setFileError(null);
          }}
        />
        {(fileError || chat?.uploadError) && (
          <p
            role="alert"
            className="px-2 pb-2 text-sm text-[var(--color-danger)]"
          >
            {fileError || chat.uploadError}
          </p>
        )}
        {chat?.uploadProgress && (
          <p
            role="status"
            className="px-2 pb-2 text-xs text-[var(--v2-muted,var(--color-text-muted))]"
          >
            {chat.uploadProgress}
          </p>
        )}
        {selectedTool && (
          <div className="flex shrink-0 items-center px-1.5 pb-2">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-surface-solid,var(--color-surface))] px-2.5 py-1 text-xs shadow-xs animate-in fade-in duration-150">
              <span className="text-[11px] font-medium text-[var(--v2-muted,var(--color-text-muted))] select-none">
                {t("skillsLabel")}
              </span>
              <ToolBadge
                tool={selectedTool}
                size="sm"
                onRemove={() => {
                  setSelectedTool(null);
                  textareaRef.current?.focus();
                }}
              />
            </div>
          </div>
        )}
        {chat?.error && (
          <div
            className="chat-error [border:1px_solid_var(--color-danger)] [background:var(--color-danger-soft)]
            text-[var(--color-text)] p-[12px] [line-height:1.5] [&_[role=alert]]:mb-[4px] [&_[role=alert]]:max-h-[60px]
            [&_[role=alert]]:overflow-y-auto [@media(max-height:550px)]:[&_>_.text-xs]:[display:none]"
          >
            <p role="alert">{chat.error}</p>
            <p className="text-xs">
              {t("yourRequestIsNotCompleteTryAgainOrReloadTheConversation")}
            </p>
            {chat.pending?.selection && (
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                {chat.pending.selection.cancel
                  ? t("cancelledLabel")
                  : `${t(chat.pending.selection.customAnswer ? "yourAnswer" : "youSelected")} ${chat.pending.userInput}`}
              </p>
            )}
            <div className="flex flex-wrap gap-2 mt-2">
              {chat.pending && (
                <button
                  type="button"
                  className="chat-recovery [border:1px_solid_var(--color-line)] p-[7px_10px] rounded-[8px] [background:var(--color-surface)] cursor-pointer ui-focus-ring"
                  aria-label={t("retryMessage")}
                  disabled={chat.loading || chat.sending}
                  onClick={() => chat.send()}
                >
                  {t("retryMessage")}
                </button>
              )}
              <button
                type="button"
                className="chat-recovery [border:1px_solid_var(--color-line)] p-[7px_10px] rounded-[8px] [background:var(--color-surface)] cursor-pointer ui-focus-ring"
                aria-label={t("reloadConversation")}
                disabled={chat.loading || chat.sending}
                onClick={chat.reload}
              >
                {t("reloadConversation")}
              </button>
            </div>
          </div>
        )}
        {chat?.pending && !chat.error && !chat.sending && (
          <div
            className="chat-pending flex flex-wrap items-center gap-[8px] text-[12px] mb-[10px] text-[var(--color-text-muted)]"
            role="status"
          >
            <span>
              {t(
                "yourRequestIsProcessingCheckTheResultBeforeSendingAnotherMessage",
              )}
            </span>
            {chat.pending.selection && (
              <span className="text-[var(--color-text)]">
                {chat.pending.selection.cancel
                  ? t("cancelledLabel")
                  : `${t(chat.pending.selection.customAnswer ? "yourAnswer" : "youSelected")} ${chat.pending.userInput}`}
              </span>
            )}
            <button
              type="button"
              aria-label={t("reloadConversation")}
              className="chat-recovery [border:1px_solid_var(--color-line)] p-[7px_10px] rounded-[8px] [background:var(--color-surface)] cursor-pointer ui-focus-ring"
              disabled={chat.loading}
              onClick={chat.reload}
            >
              {t("checkResult")}
            </button>
          </div>
        )}
        {showQuestionChangedNotice && (
          <div
            role="status"
            aria-live="polite"
            className="mb-2 rounded-xl border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-surface-solid,var(--color-surface))] px-3 py-2 text-xs text-[var(--color-text)]"
          >
            {t("questionChangedKeepDraft")}
          </div>
        )}
        {pendingInteraction && showChatInput && (
          <div className="mb-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <button
                type="button"
                onClick={handleBackToQuestion}
                disabled={chat.sending}
                className="ui-focus-ring min-h-11 rounded-md px-1 font-medium text-[var(--color-accent-strong)] disabled:opacity-60"
              >
                {t("backToQuestion")}
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleAnswerInteraction(
                    pendingInteraction.id,
                    undefined,
                    true,
                  )
                }
                disabled={interactionBusy}
                className="ui-focus-ring min-h-11 rounded-md px-1 font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] disabled:opacity-60"
              >
                {t("skipQuestion")}
              </button>
            </div>
            <span
              id={composerModeId}
              className="text-[11px] text-[var(--color-text-muted)]"
            >
              {t("yourNewMessageWillReplaceThePendingQuestion")}
            </span>
          </div>
        )}
        {pendingInteraction && (
          <div
            ref={interactionContainerRef}
            hidden={showChatInput}
            className={showChatInput ? "hidden" : "contents"}
          >
            <div className="flex flex-wrap gap-2">
              {(
                messages.find(
                  (message) =>
                    message.interaction?.id === pendingInteraction.id,
                )?.skillsRead ?? []
              ).map((skill) => (
                <SkillReadBadge
                  key={`${skill.id}:${skill.version}`}
                  skill={skill}
                />
              ))}
            </div>
            <InteractionCard
              key={pendingInteraction.id}
              interaction={pendingInteraction}
              onAnswer={(value) =>
                void handleAnswerInteraction(pendingInteraction.id, value)
              }
              onCancel={() =>
                void handleAnswerInteraction(
                  pendingInteraction.id,
                  undefined,
                  true,
                )
              }
              disabled={interactionBusy}
              sending={chat.sending}
              docked
              onSwitchToMessage={handleSwitchToMessage}
            />
          </div>
        )}
        {isReplyMode && (
          <div
            aria-live="polite"
            className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-accent)]/40 bg-[var(--color-accent-soft)] px-3 py-1.5 text-xs text-[var(--color-text)]"
          >
            <span
              id={composerModeId}
              className="min-w-0 flex-1 font-medium break-words"
            >
              {activeReplyQuestion
                ? t("replyingToQuestion", {
                    question: activeReplyQuestion.question,
                  })
                : t("yourAnswerLabel")}
            </span>
            <button
              type="button"
              onClick={handleExitReplyMode}
              className="ui-focus-ring inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-surface-solid,var(--color-surface))] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-hover,var(--color-surface-muted))]"
            >
              {t("newMessageMode")}
            </button>
          </div>
        )}
        {showStop && stopErrorTurn === activeRun.turnId && (
          <p
            role="alert"
            className="mb-2 px-2 text-sm text-[var(--color-danger)]"
          >
            {t("stopFailed")}
          </p>
        )}
        <form
          onSubmit={handleSubmit}
          hidden={waitingForAnswer && !showStop}
          className={`chat-input-form mx-auto [&[hidden]]:[display:none] ${wideTranscript ? "w-full" : "max-w-[760px]"} ${workspaceComposer ? "grid grid-cols-[minmax(0,1fr)_auto] items-center px-1" : "flex items-end"}`}
        >
          {(!workspaceComposer || !waitingForAnswer) && (
            <ChatToolbar
              chat={chat}
              workspace={workspaceComposer}
              disabled={disabled || submitting}
              onFiles={() => fileInputRef.current?.click()}
              onImages={() => imageInputRef.current?.click()}
            />
          )}
          <div
            hidden={workspaceComposer && waitingForAnswer}
            className={`relative min-w-0 flex-1 ${workspaceComposer ? "col-span-2 row-start-1" : ""}`}
          >
            {isSlashMenuOpen && (
              <SlashCommandMenu
                query={slashQuery}
                selectedIndex={selectedToolIndex}
                onSelect={handleSelectTool}
                onHoverIndex={setSelectedToolIndex}
              />
            )}
            <textarea
              ref={textareaRef}
              rows={1}
              aria-label={t("message")}
              aria-describedby={hasModeStatus ? composerModeId : undefined}
              disabled={submitting}
              value={inputValue}
              onChange={handleInputChange}
              onPaste={handlePaste}
              onKeyDown={handleKeyDown}
              placeholder={
                isReplyMode
                  ? t("tellTheAssistantWhatWorksForYou")
                  : chat?.interaction
                    ? t("newRequest")
                    : t("messageOrbit")
              }
              className={`chat-input block w-full resize-none [field-sizing:content] [&:placeholder-shown]:whitespace-nowrap
                [&:placeholder-shown]:overflow-hidden [&:placeholder-shown]:text-ellipsis ui-focus-ring ${startHeading ? "agent-start-input" : wideTranscript ? "agent-active-input" : ""}`}
            />
          </div>
          <button
            type={showStop ? "button" : "submit"}
            aria-label={actionLabel}
            title={actionLabel}
            onClick={showStop ? stopResponse : undefined}
            disabled={
              showStop
                ? stopping
                : disabled ||
                  submitting ||
                  (!inputValue.trim() && (files.length > 0 || !selectedTool))
            }
            className={`chat-send grid size-11 shrink-0 cursor-pointer place-items-center border border-transparent bg-[var(--color-accent)] ui-focus-ring disabled:border-[var(--color-line)] ${workspaceComposer ? "col-start-2 self-end rounded-full!" : ""}`}
          >
            {showStop ? (
              stopping ? (
                <Loader2
                  size={18}
                  className="motion-safe:animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Square size={16} className="fill-current" aria-hidden="true" />
              )
            ) : (
              <Send size={18} aria-hidden="true" />
            )}
          </button>
        </form>
      </div>
      {workspaceComposer && files.length > 0 && (
        <p
          className={`mx-auto mt-1.5 w-full px-2 text-xs text-[var(--v2-muted,var(--color-text-muted))] ${startHeading ? "max-w-[760px]" : ""}`}
        >
          {t("attachmentMessageHint")}
        </p>
      )}
      {starters && (
        <div className="v2-agent-starters-wrap mt-3 mb-auto px-0.5 pb-2 md:mt-4 md:pb-8">
          {starters}
        </div>
      )}
    </div>
  );
};

export default memo(ChatField);

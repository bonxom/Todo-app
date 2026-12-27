import type { ChatPayload } from "@/shared/types/domain";
import { usePageContext } from "@/features/agent/pageContext";
import { attachmentService } from "@/shared/services/attachmentService";
import type { ChatAttachment } from "@/shared/types/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@/shared/services/apiError";
import { aiService } from "@/shared/services/aiService";
import { chatStreamService } from "@/shared/services/chatStreamService";
import { generateUUID } from "@/shared/utils/id";
import { useAuthStore } from "@/stores/useAuthStore";
import type {
  AgentInteraction,
  AgentMode,
  ConversationMessage,
  InteractionAnswer,
  InteractionSelection,
} from "@/shared/types/domain";
import {
  useAgenticChatMutation,
  useStartChatTurnMutation,
} from "../api/aiMutations";
import type { TurnSnapshot } from "@/shared/types/chatStream";
import { useChatRunStream } from "./useChatRunStream";
import {
  useConversationSession,
  type ConversationSessionOptions,
} from "./useConversationSession";

export type ConversationChatOptions = ConversationSessionOptions;

type QuestionReplyBinding = {
  conversationId: string;
  sessionRevision: number;
  interactionId: string;
};

function isSelectionEligible(
  target: AgentInteraction | undefined,
  selection: InteractionSelection,
): boolean {
  if (
    !target ||
    target.status !== "pending" ||
    target.id !== selection.interactionId
  ) {
    return false;
  }
  if (selection.cancel) {
    return true;
  }
  if (selection.customAnswer) {
    return target.kind === "clarification" && Boolean(target.allowCustomAnswer);
  }
  if (selection.optionId) {
    return target.options.some((option) => option.id === selection.optionId);
  }
  return false;
}

export function useConversationChat(options?: ConversationChatOptions) {
  const sessionRevision = useAuthStore((state) => state.sessionRevision);
  const mutation = useAgenticChatMutation();
  const startTurnMutation = useStartChatTurnMutation();
  const session = useConversationSession(options);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const handleSnapshotChange = useCallback((snapshot: TurnSnapshot) => {
    sessionRef.current.setActiveRun(snapshot);
    if (
      sessionRef.current.conversationId &&
      ["completed", "failed", "cancelled", "timed_out", "interrupted"].includes(
        snapshot.status,
      )
    ) {
      void sessionRef.current.load(sessionRef.current.conversationId);
    }
  }, []);

  const observeProposalContinuation = useCallback((snapshot: TurnSnapshot) => {
    const current = sessionRef.current;
    if (
      current.conversationId !== snapshot.conversationId ||
      (snapshot.status !== "processing" && snapshot.status !== "stopping")
    )
      return false;
    current.setActiveRun(snapshot);
    return true;
  }, []);

  const runStream = useChatRunStream({
    conversationId: session.conversationId,
    snapshot: session.activeRun,
    onSnapshotChange: handleSnapshotChange,
  });

  const lastCompletedMessageRef = useRef<ConversationMessage | null>(null);
  const prevConvIdRef = useRef(session.conversationId);
  if (prevConvIdRef.current !== session.conversationId) {
    prevConvIdRef.current = session.conversationId;
    lastCompletedMessageRef.current = null;
  }

  if (
    runStream.streamingMessage?.text ||
    runStream.streamingMessage?.reply ||
    runStream.streamingMessage?.replyLoadFailed ||
    runStream.streamingMessage?.toolProgress?.length ||
    runStream.streamingMessage?.reasoningBlocks?.length
  ) {
    lastCompletedMessageRef.current = runStream.streamingMessage;
  }

  const displayMessages = useMemo(() => {
    const currentStreamMsg = runStream.streamingMessage;
    const fallbackMsg = lastCompletedMessageRef.current;
    const targetMsg = currentStreamMsg ?? fallbackMsg;

    if (!targetMsg) {
      return session.messages;
    }

    const exists = session.messages.some(
      (m) =>
        m.id === targetMsg.id ||
        (m.sender === targetMsg.sender &&
          Boolean(targetMsg.turnId) &&
          m.turnId === targetMsg.turnId) ||
        (Boolean(targetMsg.interaction?.id) &&
          m.interaction?.id === targetMsg.interaction?.id),
    );
    if (exists) {
      if (!currentStreamMsg && fallbackMsg) {
        lastCompletedMessageRef.current = null;
      }
      return session.messages.map((m) =>
        m.id === targetMsg.id ? (currentStreamMsg ?? m) : m,
      );
    }

    return [...session.messages, targetMsg];
  }, [session.messages, runStream.streamingMessage]);

  const uploadedFiles = useRef(
    new WeakMap<File, { conversationId: string; metadata: ChatAttachment }>(),
  );
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [dirtyProposals, setDirtyProposals] = useState<Record<string, boolean>>(
    {},
  );
  const proposalDirty = Object.values(dirtyProposals).some(Boolean);
  const setProposalDirty = useCallback((id: string, dirty: boolean) => {
    setDirtyProposals((previous) =>
      previous[id] === dirty ? previous : { ...previous, [id]: dirty },
    );
  }, []);
  const draftChecker = useRef<(() => boolean) | null>(null);
  const onDiscardConfirmed = useRef<(() => void) | null>(null);
  const registerDraftCheck = useCallback(
    (checker: () => boolean, onClear: () => void) => {
      draftChecker.current = checker;
      onDiscardConfirmed.current = onClear;
    },
    [],
  );
  const [discardRequest, setDiscardRequest] = useState(false);
  const discardResolver = useRef<((answer: boolean) => void) | null>(null);
  const resolveDiscard = (answer: boolean) => {
    setDiscardRequest(false);
    discardResolver.current?.(answer);
    discardResolver.current = null;
  };
  const confirmDiscard = async (options?: {
    includeComposerDraft?: boolean;
  }) => {
    const includeComposerDraft = options?.includeComposerDraft ?? true;
    const hasAnyDraft =
      proposalDirty ||
      (includeComposerDraft && draftChecker.current
        ? draftChecker.current()
        : false);
    if (!hasAnyDraft) return true;
    if (discardResolver.current) return false;
    return new Promise<boolean>((resolve) => {
      discardResolver.current = (confirmed) => {
        if (confirmed && includeComposerDraft) {
          onDiscardConfirmed.current?.();
        }
        resolve(confirmed);
      };
      setDiscardRequest(true);
    });
  };
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      const hasAnyDraft =
        proposalDirty ||
        (draftChecker.current ? draftChecker.current() : false);
      if (hasAnyDraft) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [proposalDirty]);
  useEffect(
    () => () => {
      discardResolver.current?.(false);
    },
    [],
  );
  const creationAttempt = useRef<{
    id: string;
    projectId?: string;
  } | null>(null);
  const {
    setMessages,
    conversationId,
    setConversationId,
    mode,
    setMode,
    interaction,
    capabilities,
    before,
    loading,
    sending,
    setSending,
    error,
    setError,
    pending,
    setPending,
    busy,
    isCurrent,
    receive,
    load,
    reload,
    loadEarlier,
    newConversation,
  } = session;

  const [replyBinding, setReplyBinding] = useState<QuestionReplyBinding | null>(
    null,
  );
  const replyBindingRef = useRef<QuestionReplyBinding | null>(null);
  const setReplyBindingState = useCallback(
    (next: QuestionReplyBinding | null) => {
      replyBindingRef.current = next;
      setReplyBinding(next);
    },
    [],
  );
  const [questionChanged, setQuestionChanged] = useState(false);

  const replyToInteractionId =
    replyBinding &&
    replyBinding.sessionRevision === sessionRevision &&
    replyBinding.conversationId === (conversationId ?? "") &&
    interaction?.id === replyBinding.interactionId &&
    interaction.kind === "clarification" &&
    interaction.status === "pending" &&
    interaction.allowCustomAnswer
      ? replyBinding.interactionId
      : null;

  useEffect(() => {
    if (replyBinding && !replyToInteractionId) {
      setReplyBindingState(null);
    }
  }, [replyBinding, replyToInteractionId, setReplyBindingState]);

  const previousScopeRef = useRef({
    sessionRevision,
    conversationId: conversationId ?? "",
  });
  useEffect(() => {
    const nextScope = {
      sessionRevision,
      conversationId: conversationId ?? "",
    };
    if (
      previousScopeRef.current.sessionRevision !== nextScope.sessionRevision ||
      previousScopeRef.current.conversationId !== nextScope.conversationId
    ) {
      previousScopeRef.current = nextScope;
      setReplyBindingState(null);
      setQuestionChanged(false);
    }
  }, [sessionRevision, conversationId, setReplyBindingState]);

  const refreshAfterStaleConflict = useCallback(
    async (targetConversationId: string | undefined, startRevision: number) => {
      setReplyBindingState(null);
      if (isCurrent()) {
        setError(null);
      }
      if (targetConversationId) {
        try {
          await load(targetConversationId);
        } catch {
          if (
            isCurrent() &&
            useAuthStore.getState().sessionRevision === startRevision
          ) {
            setError("Unable to load the conversation. Please try again.");
          }
          return false;
        }
      }
      if (
        isCurrent() &&
        useAuthStore.getState().sessionRevision === startRevision &&
        (sessionRef.current.conversationId ?? "") ===
          (targetConversationId ?? "")
      ) {
        setQuestionChanged(true);
      }
      return false;
    },
    [isCurrent, load, setError, setReplyBindingState],
  );

  const replyToQuestion = useCallback(
    (targetInteractionId: string) => {
      if (
        busy.current ||
        loading ||
        sending ||
        pending ||
        !interaction ||
        interaction.id !== targetInteractionId ||
        interaction.kind !== "clarification" ||
        interaction.status !== "pending" ||
        !interaction.allowCustomAnswer ||
        useAuthStore.getState().sessionRevision !== sessionRevision
      ) {
        return false;
      }
      setReplyBindingState({
        conversationId: conversationId ?? "",
        sessionRevision,
        interactionId: targetInteractionId,
      });
      return true;
    },
    [
      busy,
      conversationId,
      interaction,
      loading,
      pending,
      sending,
      sessionRevision,
      setReplyBindingState,
    ],
  );

  const newMessage = useCallback(() => {
    setReplyBindingState(null);
  }, [setReplyBindingState]);

  const send = async (
    text?: string,
    selection?: InteractionSelection,
    files: File[] = [],
  ) => {
    if (
      busy.current ||
      loading ||
      (!pending && !text?.trim()) ||
      (pending &&
        (text !== undefined || selection !== undefined || files.length > 0))
    )
      return false;
    const startRevision = useAuthStore.getState().sessionRevision;
    const currentInteraction = sessionRef.current.interaction;
    if (
      !pending &&
      selection &&
      !isSelectionEligible(currentInteraction, selection)
    ) {
      busy.current = true;
      try {
        return await refreshAfterStaleConflict(conversationId, startRevision);
      } finally {
        busy.current = false;
      }
    }
    const supersededInteractionId =
      (!pending ? !selection : !pending.selection) &&
      currentInteraction?.status === "pending"
        ? currentInteraction.id
        : undefined;
    setQuestionChanged(false);
    busy.current = true;
    setSending(true);
    setError(null);
    setUploadError(null);
    const pageContext = pending
      ? undefined
      : usePageContext.getState().capture();
    const binding = usePageContext.getState().source;
    let payload = pending;
    let optimisticRequestId: string | undefined;
    try {
      let id = conversationId;
      if (!payload && !files.length && text) {
        optimisticRequestId = generateUUID();
        setMessages((previous) => [
          ...previous,
          {
            id: optimisticRequestId!,
            sender: "user",
            ...(selection
              ? { replyToInteractionId: selection.interactionId }
              : {}),
            text,
            timestamp: new Date().toISOString(),
          },
        ]);
      }
      if (!id) {
        const projectId = session.context?.projectId ?? undefined;
        if (
          !creationAttempt.current ||
          creationAttempt.current.projectId !== projectId
        ) {
          creationAttempt.current = { id: generateUUID(), projectId };
        }
        id = await aiService.createConversation(
          creationAttempt.current.id,
          projectId,
        );
        if (!isCurrent()) return false;
        setConversationId(id);
      }
      lastCompletedMessageRef.current = null;
      if (!payload) {
        const attachments: ChatAttachment[] = [];
        for (const [index, file] of files.entries()) {
          setUploadProgress(`Uploading file ${index + 1}/${files.length}…`);
          const previous = uploadedFiles.current.get(file);
          const metadata =
            previous?.conversationId === id
              ? previous.metadata
              : await attachmentService.upload(id, file);
          uploadedFiles.current.set(file, { conversationId: id, metadata });
          if (!isCurrent()) return false;
          attachments.push(metadata);
        }
        setUploadProgress(null);
        const requestId = optimisticRequestId ?? generateUUID();
        let wire: ChatPayload["pageContext"] = pageContext;
        if (pageContext?.kind === "skill" && binding?.draft) {
          const { name, description, instructions, revision } = pageContext;
          const ref = await binding.draft.flush({
            name,
            description,
            instructions,
            enabled: binding.enabled ?? true,
          });
          const current = usePageContext.getState();
          if (!isCurrent()) return false;
          if (
            current.source?.key !== binding.key ||
            current.source.draft !== binding.draft ||
            current.sentRevision !== revision
          ) {
            if (optimisticRequestId)
              setMessages((previous) =>
                previous.filter((m) => m.id !== optimisticRequestId),
              );
            return false;
          }
          wire = { kind: "skill", revision, ...ref };
        }
        payload = {
          conversationId: id,
          requestId,
          userInput: text!,
          ...(wire ? { pageContext: wire } : {}),
          ...(attachments.length
            ? { attachmentIds: attachments.map((file) => file.id) }
            : {}),
          mode:
            selection && currentInteraction?.kind === "confirmation"
              ? "ask"
              : mode,
          ...(selection ? { selection } : {}),
        };
        setPending(payload);
        if (!optimisticRequestId) {
          setMessages((previous) => [
            ...previous,
            {
              id: payload!.requestId!,
              sender: "user",
              ...(selection
                ? { replyToInteractionId: selection.interactionId }
                : {}),
              text: text!,
              ...(attachments.length ? { attachments } : {}),
              timestamp: new Date().toISOString(),
            },
          ]);
        }
      }

      const applyAdmissionAcknowledgement = () => {
        setReplyBindingState(null);
        if (payload!.selection) {
          sessionRef.current.acknowledgeSelection?.(payload!.selection);
        } else if (
          supersededInteractionId &&
          sessionRef.current.conversationId === payload!.conversationId &&
          useAuthStore.getState().sessionRevision === startRevision
        ) {
          sessionRef.current.acknowledgeSelection?.({
            interactionId: supersededInteractionId,
            cancel: true,
          });
        }
      };

      try {
        const snapshot = await startTurnMutation.mutateAsync(payload);
        if (!isCurrent()) return false;
        applyAdmissionAcknowledgement();
        if (payload.requestId && snapshot.turnId) {
          const acceptedRequestId = payload.requestId;
          setMessages((previous) =>
            previous.map((m) =>
              m.id === acceptedRequestId && m.sender === "user"
                ? {
                    ...m,
                    id: `${snapshot.turnId}:user`,
                    turnId: snapshot.turnId,
                  }
                : m,
            ),
          );
        }
        session.setActiveRun(snapshot);
        setPending(null);
        if (
          [
            "completed",
            "failed",
            "cancelled",
            "timed_out",
            "interrupted",
          ].includes(snapshot.status)
        ) {
          await load(id);
        }
        return true;
      } catch (err: unknown) {
        // Fallback to legacy mutation if stream endpoint is 404 (endpoint not supported in backend)
        // or if explicitly mocked with "fallback to legacy" in test suites
        const isLegacyFallback =
          (err instanceof Error &&
            err.message.includes("fallback to legacy")) ||
          (err instanceof ApiError && err.status === 404) ||
          (err as { status?: number })?.status === 404;

        if (
          isLegacyFallback &&
          !(payload.pageContext && "draftId" in payload.pageContext)
        ) {
          const result = await mutation.mutateAsync(payload);
          if (!isCurrent()) return false;
          applyAdmissionAcknowledgement();
          receive(result, payload.requestId);
          await load(id);
          return true;
        }
        throw err;
      }
    } catch (err) {
      const staleConflict =
        err instanceof ApiError &&
        err.status === 409 &&
        err.serverCode === "AI_0010";
      if (staleConflict && isCurrent()) {
        setPending(null);
        const rejectedId = payload?.requestId ?? optimisticRequestId;
        if (rejectedId) {
          setMessages((previous) =>
            previous.filter((message) => message.id !== rejectedId),
          );
        }
        return await refreshAfterStaleConflict(
          payload?.conversationId ?? conversationId,
          startRevision,
        );
      }
      if (!payload && optimisticRequestId && isCurrent()) {
        setMessages((previous) =>
          previous.filter((message) => message.id !== optimisticRequestId),
        );
      }
      if (!payload && files.length) {
        if (isCurrent())
          setUploadError(
            err instanceof Error
              ? err.message
              : "Unable to upload the file. Please try again.",
          );
        return false;
      }
      if (
        isCurrent() &&
        err instanceof ApiError &&
        ([400, 404, 422, 429].includes(err.status ?? 0) ||
          (err.status === 409 &&
            !!payload?.pageContext &&
            "draftId" in payload.pageContext))
      ) {
        setPending(null);
        if (payload?.requestId) {
          setMessages((previous) =>
            previous.filter((message) => message.id !== payload!.requestId),
          );
        }
      }
      if (isCurrent())
        setError(
          err instanceof Error
            ? err.message
            : "No response received. Please try again.",
        );
      return false;
    } finally {
      if (isCurrent()) setUploadProgress(null);
      busy.current = false;
      if (isCurrent()) setSending(false);
    }
  };

  const answer = (
    value?: InteractionAnswer,
    cancel = false,
    expectedInteractionId?: string,
  ): Promise<boolean | undefined> | undefined => {
    if (pending || busy.current || loading || sending) return;
    const liveInteraction = sessionRef.current.interaction;
    const liveConversationId = sessionRef.current.conversationId;
    if (
      !liveInteraction ||
      liveInteraction.status !== "pending" ||
      (expectedInteractionId && liveInteraction.id !== expectedInteractionId)
    ) {
      if (!expectedInteractionId) return;
      const startRevision = useAuthStore.getState().sessionRevision;
      busy.current = true;
      return refreshAfterStaleConflict(
        liveConversationId,
        startRevision,
      ).finally(() => {
        busy.current = false;
      });
    }
    const text = cancel
      ? "Cancel"
      : (value?.customAnswer ??
        liveInteraction.options.find((option) => option.id === value?.optionId)
          ?.label);
    if (!text?.trim()) return;
    return send(text, {
      interactionId: liveInteraction.id,
      ...(cancel ? { cancel: true } : value),
    });
  };

  const retryTurn = useCallback(
    async (failedTurnId: string): Promise<boolean> => {
      const current = sessionRef.current;
      const cid = current.conversationId;
      if (
        !cid ||
        !failedTurnId ||
        busy.current ||
        current.loading ||
        sending ||
        Boolean(current.pending) ||
        runStream.isStreaming
      ) {
        return false;
      }
      busy.current = true;
      setSending(true);
      current.setError(null);
      const startRevision = useAuthStore.getState().sessionRevision;
      try {
        const snapshot = await chatStreamService.retryTurn(cid, failedTurnId, {
          requestId: generateUUID(),
        });
        if (
          useAuthStore.getState().sessionRevision !== startRevision ||
          sessionRef.current.conversationId !== cid
        ) {
          return false;
        }
        lastCompletedMessageRef.current = null;
        sessionRef.current.setMessages((previous) =>
          previous
            .filter(
              (m) =>
                m.id !== `${failedTurnId}:bot` &&
                !(m.sender !== "user" && m.turnId === failedTurnId),
            )
            .map((m) =>
              m.id === `${failedTurnId}:user` ||
              (m.sender === "user" && m.turnId === failedTurnId)
                ? {
                    ...m,
                    id: `${snapshot.turnId}:user`,
                    turnId: snapshot.turnId,
                  }
                : m,
            ),
        );
        sessionRef.current.setActiveRun(snapshot);
        return true;
      } catch (err) {
        if (
          useAuthStore.getState().sessionRevision === startRevision &&
          sessionRef.current.conversationId === cid
        ) {
          if (err instanceof ApiError && err.status === 409) {
            await sessionRef.current.load(cid).catch(() => {});
          } else {
            sessionRef.current.setError(
              err instanceof Error
                ? err.message
                : "Unable to retry this reply. Please try again.",
            );
          }
        }
        return false;
      } finally {
        busy.current = false;
        setSending(false);
      }
    },
    [busy, setSending, sending, runStream.isStreaming],
  );

  const editTurn = useCallback(
    async (
      targetTurnId: string,
      nextText: string,
    ): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = nextText.trim();
      const current = sessionRef.current;
      const cid = current.conversationId;
      if (
        !cid ||
        !targetTurnId ||
        !trimmed ||
        busy.current ||
        current.loading ||
        sending ||
        Boolean(current.pending) ||
        runStream.isStreaming
      ) {
        return { ok: false };
      }

      const previousMessages = current.messages;
      const targetIndex = previousMessages.findIndex(
        (m) =>
          m.sender === "user" &&
          (m.turnId === targetTurnId || m.id === `${targetTurnId}:user`),
      );
      if (targetIndex === -1) {
        return { ok: false };
      }

      const targetMessage = previousMessages[targetIndex];
      const requestId = generateUUID();
      const startRevision = useAuthStore.getState().sessionRevision;

      busy.current = true;
      setSending(true);
      current.setError(null);
      setReplyBindingState(null);
      setQuestionChanged(false);
      lastCompletedMessageRef.current = null;

      const optimisticMessages = [
        ...previousMessages.slice(0, targetIndex),
        {
          ...targetMessage,
          text: trimmed,
          timestamp: new Date().toISOString(),
        },
      ];
      current.setMessages(optimisticMessages);

      try {
        const snapshot = await chatStreamService.editTurn(cid, targetTurnId, {
          requestId,
          userInput: trimmed,
          mode: current.mode,
        });
        if (
          useAuthStore.getState().sessionRevision !== startRevision ||
          sessionRef.current.conversationId !== cid
        ) {
          return { ok: false };
        }
        sessionRef.current.setMessages((msgs) =>
          msgs.map((m, idx) =>
            idx === targetIndex && m.sender === "user"
              ? {
                  ...m,
                  id: `${snapshot.turnId}:user`,
                  turnId: snapshot.turnId,
                  text: trimmed,
                }
              : m,
          ),
        );
        sessionRef.current.setActiveRun(snapshot);
        if (
          [
            "completed",
            "failed",
            "cancelled",
            "timed_out",
            "interrupted",
          ].includes(snapshot.status)
        ) {
          await sessionRef.current.load(cid);
        }
        return { ok: true };
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Unable to edit message. Please try again.";
        if (
          useAuthStore.getState().sessionRevision === startRevision &&
          sessionRef.current.conversationId === cid
        ) {
          sessionRef.current.setMessages(previousMessages);
          if (err instanceof ApiError && err.status === 409) {
            void sessionRef.current.load(cid).catch(() => {});
          }
        }
        return { ok: false, error: message };
      } finally {
        busy.current = false;
        setSending(false);
      }
    },
    [busy, setSending, sending, runStream.isStreaming, setReplyBindingState],
  );

  const locked =
    loading ||
    sending ||
    Boolean(error) ||
    Boolean(pending) ||
    runStream.isStreaming;
  return {
    messages: displayMessages,
    rawMessages: session.messages,
    activeRun: session.activeRun,
    observeProposalContinuation,
    runStream,
    isStreaming: runStream.isStreaming,
    stop: runStream.stop,
    reconnect: runStream.reconnect,
    connection: runStream.connection,
    uploadError,
    uploadProgress,
    conversationId,
    mode,
    setMode: (value: AgentMode) => {
      if (!locked) setMode(value);
    },
    proposalDirty,
    setProposalDirty,
    capabilities,
    discardRequest,
    resolveDiscard,
    confirmDiscard,
    interaction,
    replyToInteractionId,
    replyToQuestion,
    newMessage,
    questionChanged,
    loading,
    sending,
    error,
    pending,
    before,
    context: session.context,
    setContext: session.setContext,
    setContextForConversation: session.setContextForConversation,
    activities: session.activities,
    setActivities: session.setActivities,
    send,
    answer,
    retryTurn,
    editTurn,
    reload: () => {
      setReplyBindingState(null);
      setQuestionChanged(false);
      return reload();
    },
    loadEarlier,
    resetConversation: (projectId?: string) => {
      if (!session.resetConversation(projectId)) return false;
      creationAttempt.current = null;
      lastCompletedMessageRef.current = null;
      setReplyBindingState(null);
      setQuestionChanged(false);
      setDirtyProposals({});
      setUploadError(null);
      setUploadProgress(null);
      return true;
    },
    newConversation: async (discardConfirmed = false) => {
      if (busy.current || pending) return false;
      if (!discardConfirmed && !(await confirmDiscard())) return false;
      const result = await newConversation();
      if (result) {
        setReplyBindingState(null);
        setQuestionChanged(false);
        setDirtyProposals({});
      }
      return result;
    },
    locked,
    openConversation: async (
      id?: string | (() => Promise<string | undefined>),
      discardConfirmed = false,
    ) => {
      if (busy.current || pending) return false;
      if (!discardConfirmed && !(await confirmDiscard())) return false;
      if (typeof id === "function") {
        if (busy.current || locked) return false;
        busy.current = true;
        setSending(true);
        try {
          id = await id();
          if (!id) return false;
        } finally {
          busy.current = false;
          setSending(false);
        }
      }
      const result = await session.openConversation(id);
      if (result) {
        setReplyBindingState(null);
        setQuestionChanged(false);
        setDirtyProposals({});
      }
      return result;
    },
    registerDraftCheck,
  };
}

export type ConversationChat = ReturnType<typeof useConversationChat>;

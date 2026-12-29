import i18n from "@/shared/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/shared/services/apiError";
import { aiService } from "@/shared/services/aiService";
import {
  hasEditableOrProposalUi,
  parseSuggestedReplies,
} from "@/shared/services/suggestedReplyValidation";
import { generateUUID } from "@/shared/utils/id";
import { useAuthStore } from "@/stores/useAuthStore";
import type { TurnSnapshot } from "@/shared/types/chatStream";
import type {
  AgentMode,
  AgentInteraction,
  AgentActivity,
  ChatPayload,
  ChatResponse,
  ConversationMessage,
  InteractionSelection,
} from "@/shared/types/domain";

export type ConversationSessionOptions = {
  initialConversationId?: string;
  skipInitialLoad?: boolean;
};

type ConversationProjectContext = {
  projectId: string | null;
  available: boolean;
};

// Owns the current conversation snapshot and guards asynchronous session updates.
export function useConversationSession(options?: ConversationSessionOptions) {
  const sessionRevision = useAuthStore((state) => state.sessionRevision);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>(
    options?.initialConversationId,
  );
  const [mode, setMode] = useState<AgentMode>("auto");
  const [interaction, setInteraction] = useState<AgentInteraction>();
  const [before, setBefore] = useState<number | null>(null);
  const [loading, setLoading] = useState(!options?.skipInitialLoad);
  const [sending, setSending] = useState(false);
  const [capabilities, setCapabilities] = useState<{
    taskProposals?: boolean;
    uiComposition?: boolean;
    interactiveUi?: boolean;
    blockMessages?: boolean;
    suggestedReplies?: boolean;
    suggestedRepliesMaxCount?: number;
    uiActions?: string[];
  }>({
    taskProposals: false,
    uiComposition: false,
    interactiveUi: false,
    blockMessages: false,
    suggestedReplies: false,
    suggestedRepliesMaxCount: 4,
    uiActions: [],
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<ChatPayload | null>(null);
  const [activeRun, setActiveRun] = useState<TurnSnapshot | null>(null);
  const [context, setContext] = useState<ConversationProjectContext>();
  const [activities, setActivities] = useState<AgentActivity[]>([]);
  const active = useRef(true);
  const busy = useRef(false);
  const loadVersion = useRef(0);
  const blank = useRef(Boolean(options?.skipInitialLoad));
  const currentConversationId = useRef(conversationId);
  currentConversationId.current = conversationId;
  const isCurrent = useCallback(
    () =>
      active.current &&
      useAuthStore.getState().sessionRevision === sessionRevision,
    [sessionRevision],
  );

  const resetConversation = (projectId?: string) => {
    if (busy.current) return false;
    loadVersion.current++;
    blank.current = true;
    setConversationId(undefined);
    setMessages([]);
    setMode("auto");
    setInteraction(undefined);
    setContext(projectId ? { projectId, available: true } : undefined);
    setActivities([]);
    setBefore(null);
    setPending(null);
    setActiveRun(null);
    setError(null);
    return true;
  };

  const load = useCallback(
    async (id?: string) => {
      const version = ++loadVersion.current;
      const [result, caps] = await Promise.all([
        aiService.getConversation(id),
        aiService.getConversationCapabilities().catch(() => ({
          taskProposals: false,
          suggestedReplies: false,
          suggestedRepliesMaxCount: 4,
        })),
      ]);
      if (!isCurrent() || version !== loadVersion.current) return;
      blank.current = !result;
      setCapabilities({
        suggestedReplies: false,
        ...caps,
        ...(result?.capabilities ?? {}),
        suggestedRepliesMaxCount:
          result?.capabilities?.suggestedRepliesMaxCount ??
          caps.suggestedRepliesMaxCount ??
          4,
      });
      setConversationId(result?.conversationId);
      setMessages(
        (result?.messages ?? []).map((message) => ({
          ...message,
          isHistorical: true,
        })),
      );
      setBefore(result?.before ?? null);
      setMode(result?.mode ?? "auto");
      setInteraction(result?.interaction);
      setContext(result?.context);
      setActivities(result?.activities ?? []);
      setActiveRun(result?.activeRun ?? null);
      const turn = result?.pending[0];
      setPending(
        turn ? { ...turn, conversationId: result!.conversationId } : null,
      );
    },
    [isCurrent],
  );

  const lastRevision = useRef(sessionRevision);
  useEffect(() => {
    if (lastRevision.current !== sessionRevision) {
      lastRevision.current = sessionRevision;
      setMessages([]);
      setConversationId(undefined);
      setInteraction(undefined);
      setPending(null);
      setActiveRun(null);
      setError(null);
      setContext(undefined);
      setActivities([]);
      setBefore(null);
      busy.current = true;
      setLoading(true);
      void load()
        .catch(() => {
          if (isCurrent())
            setError("Unable to load the conversation. Please try again.");
        })
        .finally(() => {
          busy.current = false;
          if (isCurrent()) setLoading(false);
        });
    }
  }, [sessionRevision, load, isCurrent]);

  useEffect(() => {
    active.current = true;
    if (options?.skipInitialLoad) {
      setLoading(false);
      void aiService
        .getConversationCapabilities()
        .then((caps) => {
          if (isCurrent())
            setCapabilities({
              ...caps,
              suggestedReplies: caps.suggestedReplies ?? false,
              suggestedRepliesMaxCount: caps.suggestedRepliesMaxCount ?? 4,
            });
        })
        .catch(() => {});
      return () => {
        active.current = false;
      };
    }
    busy.current = true;
    void load(options?.initialConversationId)
      .catch((err: unknown) => {
        if (isCurrent()) {
          const isNotFound =
            err instanceof ApiError && [400, 404].includes(err.status ?? 0);
          setError(
            isNotFound
              ? i18n.t("agent:conversationUnavailableOrDeleted")
              : "Unable to load the conversation. Please try again.",
          );
        }
      })
      .finally(() => {
        busy.current = false;
        if (isCurrent()) setLoading(false);
      });
    return () => {
      active.current = false;
    };
  }, [
    load,
    isCurrent,
    options?.initialConversationId,
    options?.skipInitialLoad,
  ]);

  const openConversation = async (id?: string) => {
    if (busy.current) return;
    if (id && id !== conversationId) resetConversation();
    blank.current = false;
    busy.current = true;
    setLoading(true);
    try {
      await load(id);
      if (isCurrent()) setError(null);
      return isCurrent();
    } catch (err: unknown) {
      if (isCurrent()) {
        const isNotFound =
          err instanceof ApiError && [400, 404].includes(err.status ?? 0);
        setError(
          isNotFound
            ? i18n.t("agent:conversationUnavailableOrDeleted")
            : "Unable to load the conversation. Please try again.",
        );
      }
      return false;
    } finally {
      busy.current = false;
      if (isCurrent()) setLoading(false);
    }
  };

  const reload = () => {
    if (!conversationId && blank.current) setError(null);
    else return openConversation(conversationId);
  };

  const newConversation = async () => {
    if (busy.current) return false;
    busy.current = true;
    setLoading(true);
    try {
      const id = await aiService.createConversation(generateUUID());
      if (!isCurrent()) return false;
      setConversationId(id);
      setMessages([]);
      setInteraction(undefined);
      setContext(undefined);
      setActivities([]);
      setBefore(null);
      setPending(null);
      setActiveRun(null);
      setError(null);
      return true;
    } catch {
      if (isCurrent())
        setError("Unable to create a conversation. Please try again.");
      return false;
    } finally {
      busy.current = false;
      if (isCurrent()) setLoading(false);
    }
  };

  const acknowledgeSelection = ({
    interactionId,
    optionId,
    customAnswer,
    cancel,
  }: InteractionSelection) => {
    setInteraction((current) =>
      current?.id === interactionId ? undefined : current,
    );
    setMessages((previous) =>
      previous.map((message) => {
        const question = message.interaction;
        if (question?.id !== interactionId || question.status !== "pending")
          return message;

        const cancelled =
          cancel || (question.kind === "confirmation" && optionId === "cancel");
        return {
          ...message,
          interaction: {
            ...question,
            status: cancelled ? "cancelled" : "answered",
            answer: cancelled
              ? { optionId: "cancel" }
              : { optionId, customAnswer },
          },
        };
      }),
    );
  };

  const receive = (result: ChatResponse, requestId?: string) => {
    setInteraction(result.interaction);
    if (result.status !== "processing") setPending(null);
    if (result.activities && result.activities.length > 0) {
      setActivities((previous) => {
        const existingIds = new Set(previous.map((a) => a.id));
        const newOnes = result.activities!.filter(
          (a) => !existingIds.has(a.id),
        );
        return [...previous, ...newOnes];
      });
    }
    const suggestedReplies =
      result.status !== "processing" &&
      result.status !== "failed" &&
      result.status !== "cancelled" &&
      !hasEditableOrProposalUi(result) &&
      Boolean(
        result.data?.trim() ||
        result.reply?.blocks?.length ||
        result.surface?.text?.trim(),
      )
        ? parseSuggestedReplies(result.suggestedReplies)
        : undefined;
    if (result.data || result.interaction || result.reply)
      setMessages((previous) => [
        ...previous.filter((message) => message.id !== `${requestId}:bot`),
        {
          id: `${requestId}:bot`,
          ...(result.turnId ? { turnId: result.turnId } : {}),
          sender: "bot",
          skillsRead: result.skillsRead ?? [],
          ...(result.skillDraftRef
            ? { skillDraftRef: result.skillDraftRef }
            : {}),
          ...(result.skillDraft ? { skillDraft: result.skillDraft } : {}),
          text: result.interaction?.question ?? result.data,
          ...(result.reply ? { reply: result.reply } : {}),
          ...(suggestedReplies ? { suggestedReplies } : {}),
          ...(!result.reply && result.companionText
            ? { companionText: result.companionText }
            : {}),
          interaction: result.interaction,
          ...(!result.reply
            ? {
                proposal: result.proposal,
                a2ui: result.a2ui,
                surface: result.surface,
                ...(result.actionBindings
                  ? { actionBindings: result.actionBindings }
                  : {}),
              }
            : {}),
          ...(result.uiActionOutcomes
            ? { uiActionOutcomes: result.uiActionOutcomes }
            : {}),
          isHistorical: false,
          timestamp: new Date().toISOString(),
        },
      ]);
  };

  const loadEarlier = async () => {
    if (!before || !conversationId || busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const result = await aiService.getConversation(conversationId, before);
      if (isCurrent() && result) {
        setMessages((previous) => [
          ...result.messages.map((message) => ({
            ...message,
            isHistorical: true,
          })),
          ...previous,
        ]);
        setBefore(result.before);
        if (result.activities && result.activities.length > 0) {
          setActivities((previous) => {
            const existingIds = new Set(previous.map((a) => a.id));
            const newOnes = result.activities!.filter(
              (a) => !existingIds.has(a.id),
            );
            return [...newOnes, ...previous];
          });
        }
      }
    } catch {
      if (isCurrent()) setError("Unable to load earlier messages.");
    } finally {
      busy.current = false;
      if (isCurrent()) setLoading(false);
    }
  };

  return {
    messages,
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
    load,
    acknowledgeSelection,
    receive,
    reload,
    openConversation,
    context,
    setContext,
    setContextForConversation: (
      id: string,
      value: ConversationProjectContext,
    ) => {
      if (isCurrent() && currentConversationId.current === id)
        setContext(value);
    },
    activities,
    setActivities,
    loadEarlier,
    newConversation,
    resetConversation,
    activeRun,
    setActiveRun,
  };
}

export type ConversationSession = ReturnType<typeof useConversationSession>;

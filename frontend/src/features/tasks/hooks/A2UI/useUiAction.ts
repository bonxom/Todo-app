import { useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AgentSessionContext } from "@/features/agent/agentSessionContext";
import { conversationKeys } from "@/features/agent/useInfiniteConversations";
import i18n from "@/shared/i18n";
import { ApiError, getApiErrorMessage } from "@/shared/services/apiError";
import { taskService } from "@/shared/services/taskService";
import {
  ContextualResponseUncertainError,
  uiActionService,
} from "@/shared/services/uiActionService";
import {
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualActionBinding,
  type ContextualActionRecoveryEntry,
  type ContextualActionResult,
} from "@/shared/types/A2UI/contextualUi";
import type {
  UiActionBinding,
  UiActionInput,
  UiActionLocation,
  UiActionOutcome,
  UiActionResult,
  UiActionState,
} from "@/shared/types/A2UI/uiAction";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import type { Task } from "@/shared/types/domain";
import { generateUUID } from "@/shared/utils/id";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  invalidateTaskDependents,
  invalidateWorkspaceQueries,
} from "../../api/invalidation";

const MAX_BOUNDED_TARGETS = 10;

export type ContextualFixedActionBinding = Extract<
  ContextualActionBinding,
  { mode: "fixed" }
>;

export type AnyFixedActionBinding =
  UiActionBinding | ContextualFixedActionBinding;

export interface UseUiActionOptions {
  surface?: UiSurfaceEnvelope;
  location: UiActionLocation;
  bindings: AnyFixedActionBinding[];
  outcomes?: UiActionOutcome[];
  disabled?: boolean;
  onCommitted?: (result: UiActionResult | ContextualActionResult) => void;
}

function isContextualFixedBinding(
  binding: AnyFixedActionBinding,
): binding is ContextualFixedActionBinding {
  return "mode" in binding && binding.mode === "fixed";
}

function mapTaskToActionState(
  task: Task | null,
  error: unknown,
  hasConversationAttribution: boolean,
  surfaceDisabled?: boolean,
): UiActionState {
  if (error) {
    if (
      error instanceof ApiError &&
      (error.status === 403 || error.status === 404)
    ) {
      return {
        status: "unavailable",
        disabled: true,
        reason: i18n.t("agent:uiActionTargetUnavailable"),
      };
    }
    return {
      status: "unavailable",
      disabled: true,
      reason: i18n.t("agent:uiActionLoadFailed"),
    };
  }

  if (!task) {
    return {
      status: "unavailable",
      disabled: true,
      reason: i18n.t("agent:uiActionTargetUnavailable"),
    };
  }

  if (task.status === "completed") {
    return hasConversationAttribution
      ? {
          status: "succeeded",
          disabled: true,
          reason: i18n.t("agent:uiActionCompletedByAction"),
        }
      : {
          status: "unavailable",
          disabled: true,
          reason: i18n.t("agent:uiActionAlreadyCompleted"),
        };
  }

  if (task.status === "pending") {
    return {
      status: "unavailable",
      disabled: true,
      reason: i18n.t("agent:uiActionTaskNotStarted"),
    };
  }

  if (task.status === "given-up") {
    return {
      status: "unavailable",
      disabled: true,
      reason: i18n.t("agent:uiActionTaskGivenUp"),
    };
  }

  return {
    status: "ready",
    disabled: Boolean(surfaceDisabled),
  };
}

function extractContextualHydration(
  surface: UiSurfaceEnvelope | undefined,
  bindings: readonly ContextualFixedActionBinding[],
  disabled?: boolean,
): {
  states: Record<string, UiActionState>;
  frozenRequests: Map<string, UiActionInput>;
  actionRecovery: Record<string, ContextualActionRecoveryEntry>;
  serverDisabled: boolean;
} {
  const dataMsg = surface?.a2ui.messages[2] as
    | {
        updateDataModel?: {
          value?: {
            actionState?: Record<string, UiActionState>;
            actionRecovery?: Record<string, ContextualActionRecoveryEntry>;
          };
        };
      }
    | undefined;
  const modelValue = dataMsg?.updateDataModel?.value;
  const actionRecovery = modelValue?.actionRecovery ?? {};
  const states: Record<string, UiActionState> = {};
  const frozenRequests = new Map<string, UiActionInput>();
  let serverDisabled = false;

  for (const binding of bindings) {
    const rec = actionRecovery[binding.key];
    const serverState = modelValue?.actionState?.[binding.key];
    if (
      rec?.resolutionHydrated === false ||
      (serverState?.disabled === true &&
        serverState.reason === "Contextual actions are currently disabled.")
    ) {
      serverDisabled = true;
    }

    const effectiveDisabled = Boolean(disabled || serverDisabled);
    const resolution = rec?.resolution ?? { status: "ready" as const };
    if (resolution.status === "committed") {
      states[binding.id] = {
        status: "succeeded",
        disabled: true,
        reason: i18n.t("agent:contextualActionCompleted"),
      };
    } else if (
      resolution.status === "applying" ||
      resolution.status === "uncertain"
    ) {
      frozenRequests.set(binding.id, {
        requestId: resolution.frozen.requestId,
        actionId: binding.id,
      });
      states[binding.id] = effectiveDisabled
        ? {
            status: resolution.status === "uncertain" ? "uncertain" : "pending",
            disabled: true,
            reason: i18n.t("agent:contextualActionDisabledFlagOff"),
          }
        : resolution.status === "applying"
          ? { status: "pending", disabled: true }
          : {
              status: "uncertain",
              disabled: true,
              reason:
                resolution.reason ?? i18n.t("agent:contextualActionUncertain"),
            };
    } else if (resolution.status === "rejected") {
      states[binding.id] = {
        status: "unavailable",
        disabled: true,
        reason: resolution.message,
      };
    } else {
      states[binding.id] = effectiveDisabled
        ? { status: "unavailable", disabled: true }
        : { status: "ready", disabled: false };
    }
  }

  return { states, frozenRequests, actionRecovery, serverDisabled };
}

function formatContextualFixedSuccess(result: ContextualActionResult): string {
  const step = result.result.results[0];
  const label = step.action.startsWith("task.")
    ? (step.resource as { title: string }).title
    : (step.resource as { name: string }).name;
  if (
    step.action === "task.update" &&
    (step.resource as { status: string }).status === "completed"
  ) {
    return i18n.t("agent:uiActionCompletedTask", { title: label });
  }
  return `${i18n.t("agent:contextualActionCompleted")} (${label})`;
}

export function useUiAction({
  surface,
  location,
  bindings,
  outcomes,
  disabled,
  onCommitted,
}: UseUiActionOptions) {
  const queryClient = useQueryClient();
  const agentSession = useContext(AgentSessionContext);
  const sessionRevision = useAuthStore((state) => state.sessionRevision);

  const isContextual =
    surface?.a2ui.catalogId === UI_INTERACTIVE_V3_CATALOG_ID ||
    bindings.some(isContextualFixedBinding);

  const boundedBindings = useMemo(
    () => bindings.slice(0, MAX_BOUNDED_TARGETS),
    [bindings],
  );
  const bindingsKey = useMemo(
    () =>
      boundedBindings
        .map((b) =>
          isContextualFixedBinding(b)
            ? `${b.id}:${b.key}:${b.name}:${b.targetId}`
            : `${b.id}:${b.key}:${b.name}:${b.taskId}`,
        )
        .join("|"),
    [boundedBindings],
  );
  const bindingsRef = useRef(boundedBindings);
  bindingsRef.current = boundedBindings;

  const outcomesRef = useRef(outcomes);
  outcomesRef.current = outcomes;

  const contextualHydration = useMemo(
    () =>
      isContextual
        ? extractContextualHydration(
            surface,
            bindingsRef.current.filter(isContextualFixedBinding),
            disabled,
          )
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isContextual, surface, bindingsKey, disabled],
  );
  const contextualHydrationRef = useRef(contextualHydration);
  contextualHydrationRef.current = contextualHydration;

  const effectiveDisabled = Boolean(
    disabled || contextualHydration?.serverDisabled,
  );

  const identity = `${sessionRevision}:${location.conversationId}:${location.turnId}:${location.surfaceId}`;
  const currentIdentity = useRef(identity);
  const active = useRef(true);
  const savedSession = agentSession?.uiActionSessions?.get(identity);

  const [states, setStates] = useState<Record<string, UiActionState>>(() => {
    if (savedSession?.states) return savedSession.states;
    if (contextualHydration) return contextualHydration.states;
    return Object.fromEntries(
      boundedBindings.map((b) => [b.id, { status: "loading", disabled: true }]),
    );
  });
  const [statusMessage, setStatusMessage] = useState<string | null>(
    savedSession?.statusMessage ?? null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(
    savedSession?.errorMessage ?? null,
  );

  const frozenRequestsRef = useRef<Map<string, UiActionInput>>(
    savedSession?.frozenRequests ??
      contextualHydration?.frozenRequests ??
      new Map(),
  );
  const inFlightRef = useRef<Set<string>>(new Set());
  const statesRef = useRef(states);
  statesRef.current = states;

  useEffect(() => {
    if (!agentSession?.uiActionSessions) return;
    agentSession.uiActionSessions.set(identity, {
      states,
      frozenRequests: frozenRequestsRef.current,
      statusMessage,
      errorMessage,
    });
  }, [
    agentSession?.uiActionSessions,
    identity,
    states,
    statusMessage,
    errorMessage,
  ]);

  const isCurrent = useCallback(
    () =>
      active.current &&
      currentIdentity.current === identity &&
      useAuthStore.getState().sessionRevision === sessionRevision,
    [identity, sessionRevision],
  );

  const hasAttribution = useCallback(
    (actionId: string) =>
      Boolean(
        outcomesRef.current?.some(
          (o) =>
            o.turnId === location.turnId &&
            o.surfaceId === location.surfaceId &&
            o.actionId === actionId,
        ),
      ),
    [location.turnId, location.surfaceId],
  );

  useEffect(() => {
    currentIdentity.current = identity;
    active.current = true;
    const restored = agentSession?.uiActionSessions?.get(identity);
    const hydration = contextualHydrationRef.current;
    if (restored) {
      frozenRequestsRef.current = restored.frozenRequests;
      setStatusMessage(restored.statusMessage);
      setErrorMessage(restored.errorMessage);
    } else if (hydration) {
      frozenRequestsRef.current = new Map(hydration.frozenRequests);
      setStatusMessage(null);
      setErrorMessage(null);
    } else {
      frozenRequestsRef.current = new Map();
      setStatusMessage(null);
      setErrorMessage(null);
    }
    inFlightRef.current.clear();

    const activeBindings = bindingsRef.current;

    if (isContextual) {
      if (restored) {
        setStates(
          effectiveDisabled
            ? Object.fromEntries(
                Object.entries(restored.states).map(([id, st]) => [
                  id,
                  st.status === "succeeded" ? st : { ...st, disabled: true },
                ]),
              )
            : restored.states,
        );
      } else if (hydration) {
        setStates(hydration.states);
      }
      return () => {
        active.current = false;
      };
    }

    const v1Bindings = activeBindings.filter(
      (b): b is UiActionBinding => !isContextualFixedBinding(b),
    );
    const hasUncertainRestored = Boolean(
      restored &&
      Object.values(restored.states).some((s) => s.status === "uncertain"),
    );
    if (restored && hasUncertainRestored) {
      setStates(restored.states);
    } else {
      setStates(
        Object.fromEntries(
          v1Bindings.map((b) => [b.id, { status: "loading", disabled: true }]),
        ),
      );
    }

    if (v1Bindings.length === 0) {
      return () => {
        active.current = false;
      };
    }

    const controller = new AbortController();
    const uniqueTaskIds = [...new Set(v1Bindings.map((b) => b.taskId))];

    void Promise.all(
      uniqueTaskIds.map(async (taskId) => {
        try {
          const task = await taskService.getTaskById(taskId, {
            signal: controller.signal,
          });
          return { taskId, task, error: null as unknown };
        } catch (error) {
          return { taskId, task: null as Task | null, error };
        }
      }),
    ).then((results) => {
      if (controller.signal.aborted || !isCurrent()) return;

      const byTaskId = new Map(results.map((r) => [r.taskId, r]));
      const nextStates: Record<string, UiActionState> = {};
      for (const binding of bindingsRef.current) {
        if (isContextualFixedBinding(binding)) continue;
        const prevRestored = restored?.states[binding.id];
        if (
          prevRestored?.status === "uncertain" &&
          frozenRequestsRef.current.has(binding.id)
        ) {
          nextStates[binding.id] = prevRestored;
          continue;
        }
        const loaded = byTaskId.get(binding.taskId);
        nextStates[binding.id] = mapTaskToActionState(
          loaded?.task ?? null,
          loaded?.error ?? null,
          hasAttribution(binding.id),
          disabled,
        );
      }
      setStates(nextStates);
    });

    return () => {
      active.current = false;
      controller.abort();
    };
  }, [
    identity,
    bindingsKey,
    disabled,
    effectiveDisabled,
    isContextual,
    hasAttribution,
    isCurrent,
    agentSession?.uiActionSessions,
  ]);

  // Reflect newly loaded conversation outcomes onto completed v1 targets
  useEffect(() => {
    if (isContextual || !outcomes?.length) return;
    setStates((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const binding of bindingsRef.current) {
        const attributed = outcomes.some(
          (o) =>
            o.turnId === location.turnId &&
            o.surfaceId === location.surfaceId &&
            o.actionId === binding.id,
        );
        if (
          attributed &&
          next[binding.id] &&
          next[binding.id].status === "unavailable"
        ) {
          next[binding.id] = {
            status: "succeeded",
            disabled: true,
            reason: i18n.t("agent:uiActionCompletedByAction"),
          };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [isContextual, outcomes, location.turnId, location.surfaceId]);

  const reloadSingleTask = useCallback(
    async (taskId: string) => {
      try {
        const task = await taskService.getTaskById(taskId);
        if (!isCurrent()) return;
        setStates((prev) => {
          const next = { ...prev };
          for (const binding of bindingsRef.current) {
            if (
              !isContextualFixedBinding(binding) &&
              binding.taskId === taskId
            ) {
              next[binding.id] = mapTaskToActionState(
                task,
                null,
                hasAttribution(binding.id),
                disabled,
              );
            }
          }
          return next;
        });
      } catch (error) {
        if (!isCurrent()) return;
        setStates((prev) => {
          const next = { ...prev };
          for (const binding of bindingsRef.current) {
            if (
              !isContextualFixedBinding(binding) &&
              binding.taskId === taskId
            ) {
              next[binding.id] = mapTaskToActionState(
                null,
                error,
                false,
                disabled,
              );
            }
          }
          return next;
        });
      }
    },
    [disabled, hasAttribution, isCurrent],
  );

  const execute = useCallback(
    async (actionId: string, input: UiActionInput) => {
      const binding = bindingsRef.current.find((b) => b.id === actionId);
      if (!binding || inFlightRef.current.has(actionId)) return;

      inFlightRef.current.add(actionId);
      setErrorMessage(null);
      setStatusMessage(
        isContextualFixedBinding(binding)
          ? i18n.t("agent:contextualActionApplying")
          : i18n.t("agent:uiActionPending"),
      );
      setStates((prev) => ({
        ...prev,
        [actionId]: { status: "pending", disabled: true },
      }));

      try {
        if (isContextualFixedBinding(binding)) {
          const result = await uiActionService.submitContextual(location, {
            requestId: input.requestId,
            actionId: input.actionId,
          });
          if (!isCurrent()) return;

          if (result.kind !== binding.name) {
            throw new ContextualResponseUncertainError(
              "Mismatched contextual fixed action kind",
            );
          }

          frozenRequestsRef.current.delete(actionId);
          setStates((prev) => ({
            ...prev,
            [actionId]: {
              status: "succeeded",
              disabled: true,
              reason: i18n.t("agent:contextualActionCompleted"),
            },
          }));
          setStatusMessage(formatContextualFixedSuccess(result));
          setErrorMessage(null);

          await Promise.all([
            invalidateWorkspaceQueries(queryClient).catch(() => undefined),
            queryClient
              .invalidateQueries({ queryKey: conversationKeys.all })
              .catch(() => undefined),
          ]);
          if (isCurrent()) {
            onCommitted?.(result);
          }
          return;
        }

        const result = await uiActionService.submit(location, input);
        if (!isCurrent()) return;

        frozenRequestsRef.current.delete(actionId);
        setStates((prev) => {
          const next: Record<string, UiActionState> = {
            ...prev,
            [actionId]: {
              status: "succeeded",
              disabled: true,
              reason: i18n.t("agent:uiActionCompletedByAction"),
            },
          };
          for (const other of bindingsRef.current) {
            if (
              !isContextualFixedBinding(other) &&
              other.id !== actionId &&
              other.taskId === binding.taskId
            ) {
              next[other.id] = {
                status: "unavailable",
                disabled: true,
                reason: i18n.t("agent:uiActionAlreadyCompleted"),
              };
            }
          }
          return next;
        });
        setStatusMessage(
          i18n.t("agent:uiActionCompletedTask", { title: result.task.title }),
        );
        setErrorMessage(null);

        await Promise.all([
          invalidateTaskDependents(queryClient).catch(() => undefined),
          queryClient
            .invalidateQueries({ queryKey: conversationKeys.all })
            .catch(() => undefined),
        ]);
        if (isCurrent()) {
          onCommitted?.(result);
        }
      } catch (failure) {
        if (!isCurrent()) return;

        setStatusMessage(null);

        if (
          failure instanceof ContextualResponseUncertainError &&
          isContextualFixedBinding(binding)
        ) {
          const uncertainReason = i18n.t("agent:contextualActionUncertain");
          setErrorMessage(uncertainReason);
          setStates((prev) => ({
            ...prev,
            [actionId]: {
              status: "uncertain",
              disabled: true,
              reason: uncertainReason,
            },
          }));
          return;
        }

        const status = failure instanceof ApiError ? failure.status : undefined;
        const serverCode =
          failure instanceof ApiError ? failure.serverCode : undefined;

        if (isContextualFixedBinding(binding)) {
          if (status === 409 && serverCode === "UI_ACTION_0002") {
            const reason = i18n.t("agent:contextualActionDisabledFlagOff");
            setErrorMessage(reason);
            setStates((prev) => ({
              ...prev,
              [actionId]: { status: "unavailable", disabled: true, reason },
            }));
            return;
          }
          if (
            status === 400 ||
            status === 403 ||
            status === 404 ||
            status === 409 ||
            status === 422
          ) {
            frozenRequestsRef.current.delete(actionId);
            const reason = getApiErrorMessage(
              failure,
              status === 403 || status === 404
                ? i18n.t("agent:uiActionTargetUnavailable")
                : i18n.t("agent:uiActionConflict"),
            );
            setErrorMessage(reason);
            setStates((prev) => ({
              ...prev,
              [actionId]: { status: "unavailable", disabled: true, reason },
            }));
            return;
          }

          const uncertainReason = i18n.t("agent:contextualActionUncertain");
          setErrorMessage(uncertainReason);
          setStates((prev) => ({
            ...prev,
            [actionId]: {
              status: "uncertain",
              disabled: true,
              reason: uncertainReason,
            },
          }));
          return;
        }

        if (status === 422) {
          frozenRequestsRef.current.delete(actionId);
          setErrorMessage(
            getApiErrorMessage(
              failure,
              i18n.t("agent:uiActionTargetUnavailable"),
            ),
          );
          await reloadSingleTask(binding.taskId);
          return;
        }

        if (status === 403 || status === 404) {
          frozenRequestsRef.current.delete(actionId);
          const reason = i18n.t("agent:uiActionTargetUnavailable");
          setErrorMessage(reason);
          setStates((prev) => ({
            ...prev,
            [actionId]: { status: "unavailable", disabled: true, reason },
          }));
          return;
        }

        if (status === 409) {
          frozenRequestsRef.current.delete(actionId);
          const reason = getApiErrorMessage(
            failure,
            i18n.t("agent:uiActionConflict"),
          );
          setErrorMessage(reason);
          setStates((prev) => ({
            ...prev,
            [actionId]: { status: "unavailable", disabled: true, reason },
          }));
          await reloadSingleTask(binding.taskId);
          return;
        }

        const uncertainReason = i18n.t("agent:uiActionUncertain");
        setErrorMessage(uncertainReason);
        setStates((prev) => ({
          ...prev,
          [actionId]: {
            status: "uncertain",
            disabled: true,
            reason: uncertainReason,
          },
        }));
      } finally {
        inFlightRef.current.delete(actionId);
      }
    },
    [isCurrent, location, onCommitted, queryClient, reloadSingleTask],
  );

  const dispatch = useCallback(
    async (actionId: string) => {
      if (effectiveDisabled) return;
      const currentState = statesRef.current[actionId];
      if (!currentState || currentState.status !== "ready") return;
      if (
        inFlightRef.current.has(actionId) ||
        frozenRequestsRef.current.has(actionId)
      ) {
        return;
      }

      const input: UiActionInput = {
        requestId: generateUUID(),
        actionId,
      };
      frozenRequestsRef.current.set(actionId, input);
      await execute(actionId, input);
    },
    [effectiveDisabled, execute],
  );

  const retry = useCallback(
    async (actionId: string) => {
      if (effectiveDisabled) return;
      const currentState = statesRef.current[actionId];
      if (!currentState || currentState.status !== "uncertain") return;
      if (inFlightRef.current.has(actionId)) return;

      const frozen = frozenRequestsRef.current.get(actionId);
      if (!frozen) return;
      await execute(actionId, frozen);
    },
    [effectiveDisabled, execute],
  );

  return {
    states,
    actionRecovery: contextualHydration?.actionRecovery ?? {},
    serverDisabled: Boolean(contextualHydration?.serverDisabled),
    statusMessage,
    errorMessage,
    dispatch,
    retry,
  };
}

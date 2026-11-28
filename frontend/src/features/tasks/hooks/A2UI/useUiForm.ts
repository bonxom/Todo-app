import { useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AgentSessionContext,
  type UiFormSessionState,
} from "@/features/agent/agentSessionContext";
import { conversationKeys } from "@/features/agent/useInfiniteConversations";
import i18n from "@/shared/i18n";
import { ApiError, getApiErrorMessage } from "@/shared/services/apiError";
import { uiActionService } from "@/shared/services/uiActionService";
import type {
  UiActionLocation,
  UiActionState,
} from "@/shared/types/A2UI/uiAction";
import type {
  FormActionBinding,
  FormPageInfo,
  FormPreviewRow,
  FormSubmitInput,
  FormValue,
  FormValues,
} from "@/shared/types/A2UI/uiForm";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import { generateUUID } from "@/shared/utils/id";
import { useAuthStore } from "@/stores/useAuthStore";
import { invalidateTaskDependents } from "../../api/invalidation";
import {
  createUiFormSession,
  editUiFormField,
  freezeUiFormSubmit,
  storeUiFormSession,
  type UiFormSession,
} from "./uiFormSession";

export interface UseUiFormOptions {
  surface: UiSurfaceEnvelope;
  location: UiActionLocation;
  bindings: FormActionBinding[];
  disabled?: boolean;
  onDirtyChange?: (surfaceId: string, dirty: boolean) => void;
}

type FieldMetadata = {
  formKey: string;
  fieldKey: string;
  requiredTitle?: boolean;
};

type ParsedInitialFormData = {
  forms: Record<string, UiFormSession>;
  actionStates: Record<string, UiActionState>;
  results: Record<string, FormPreviewRow[]>;
  fieldMeta: FieldMetadata[];
};

function parseInitialFormData(
  surface: UiSurfaceEnvelope,
  disabled?: boolean,
): ParsedInitialFormData {
  const dataMsg = surface.a2ui.messages[2] as
    | {
        updateDataModel?: {
          value?: {
            forms?: Record<string, { values?: FormValues }>;
            formState?: Record<string, { baseUpdatedAt?: string }>;
            actionState?: Record<string, UiActionState>;
            results?: Record<string, FormPreviewRow[]>;
          };
        };
      }
    | undefined;
  const compMsg = surface.a2ui.messages[1] as
    | {
        updateComponents?: {
          components?: Array<Record<string, unknown>>;
        };
      }
    | undefined;

  const modelValue = dataMsg?.updateDataModel?.value;
  const forms: Record<string, UiFormSession> = {};
  for (const [formKey, entry] of Object.entries(modelValue?.forms ?? {})) {
    const baseUpdatedAt = modelValue?.formState?.[formKey]?.baseUpdatedAt;
    forms[formKey] = createUiFormSession(entry.values ?? {}, baseUpdatedAt);
  }

  const actionStates: Record<string, UiActionState> = {};
  for (const [actionKey, state] of Object.entries(
    modelValue?.actionState ?? {},
  )) {
    actionStates[actionKey] = disabled
      ? { status: "unavailable", disabled: true }
      : { ...state };
  }

  const results: Record<string, FormPreviewRow[]> = {};
  for (const [resultKey, rows] of Object.entries(modelValue?.results ?? {})) {
    results[resultKey] = Array.isArray(rows) ? [...rows] : [];
  }

  const fieldMeta: FieldMetadata[] = [];
  for (const comp of compMsg?.updateComponents?.components ?? []) {
    if (
      (comp.component === "Input" ||
        comp.component === "Select" ||
        comp.component === "Slider") &&
      typeof comp.formKey === "string" &&
      typeof comp.fieldKey === "string"
    ) {
      fieldMeta.push({
        formKey: comp.formKey,
        fieldKey: comp.fieldKey,
        requiredTitle:
          comp.component === "Input" &&
          comp.fieldRole === "title" &&
          Boolean((comp.rules as { required?: boolean } | undefined)?.required),
      });
    }
  }

  return { forms, actionStates, results, fieldMeta };
}

function buildInitialState(
  surface: UiSurfaceEnvelope,
  stored: UiFormSessionState | undefined,
  disabled?: boolean,
): UiFormSessionState {
  if (stored) {
    return {
      ...stored,
      forms: Object.fromEntries(
        Object.entries(stored.forms).map(([fk, sess]) => [
          fk,
          {
            ...sess,
            values: { ...sess.values },
            baseline: { ...sess.baseline },
            errors: { ...sess.errors },
          },
        ]),
      ),
      actionStates: disabled
        ? Object.fromEntries(
            Object.entries(stored.actionStates).map(([k]) => [
              k,
              { status: "unavailable" as const, disabled: true },
            ]),
          )
        : { ...stored.actionStates },
      results: { ...stored.results },
      previewMeta: { ...stored.previewMeta },
    };
  }

  const parsed = parseInitialFormData(surface, disabled);
  return {
    forms: parsed.forms,
    actionStates: parsed.actionStates,
    results: parsed.results,
    previewMeta: {},
    statusMessage: null,
    errorMessage: null,
  };
}

export function useUiForm({
  surface,
  location,
  bindings,
  disabled,
  onDirtyChange,
}: UseUiFormOptions) {
  const queryClient = useQueryClient();
  const sessionCtx = useContext(AgentSessionContext);
  const uiFormSessions = sessionCtx?.uiFormSessions;
  const sessionRevision = useAuthStore((s) => s.sessionRevision);

  const fieldMeta = useMemo(
    () => parseInitialFormData(surface, disabled).fieldMeta,
    [surface, disabled],
  );
  const bindingsRef = useRef(bindings);
  const fieldMetaRef = useRef(fieldMeta);

  const [state, setState] = useState<UiFormSessionState>(() =>
    buildInitialState(
      surface,
      uiFormSessions?.get(location.surfaceId),
      disabled,
    ),
  );

  const stateRef = useRef(state);

  useLayoutEffect(() => {
    bindingsRef.current = bindings;
    fieldMetaRef.current = fieldMeta;
    stateRef.current = state;
  });

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const persistState = useCallback(
    (next: UiFormSessionState): { ok: boolean } => {
      if (!uiFormSessions) return { ok: true };
      const stored = storeUiFormSession(
        uiFormSessions,
        location.conversationId,
        location.surfaceId,
        next,
      );
      return stored;
    },
    [uiFormSessions, location.conversationId, location.surfaceId],
  );

  const commitState = useCallback(
    (
      updater: (prev: UiFormSessionState) => UiFormSessionState,
      enforceCap = false,
    ) => {
      setState((prev) => {
        const next = updater(prev);
        if (enforceCap) {
          const cap = persistState(next);
          if (!cap.ok) {
            return {
              ...prev,
              errorMessage: i18n.t("agent:uiFormDraftCapacity"),
            };
          }
        } else {
          persistState(next);
        }
        return next;
      });
    },
    [persistState],
  );

  useEffect(() => {
    const anyDirty = Object.values(state.forms).some(
      (s) => s.dirty || s.pending !== null,
    );
    onDirtyChange?.(location.surfaceId, anyDirty);
  }, [state.forms, location.surfaceId, onDirtyChange]);

  const onFieldChange = useCallback(
    (formKey: string, fieldKey: string, value: FormValue) => {
      commitState((prev) => {
        const currentForm = prev.forms[formKey];
        if (!currentForm || currentForm.pending !== null) {
          return prev;
        }

        const updatedForm = editUiFormField(currentForm, fieldKey, value);
        const nextActionStates = { ...prev.actionStates };
        for (const binding of bindingsRef.current) {
          if (binding.formKey === formKey && binding.name === "task.update") {
            nextActionStates[binding.key] = updatedForm.dirty
              ? { status: "ready", disabled: false }
              : { status: "loading", disabled: true };
          }
        }

        return {
          ...prev,
          forms: { ...prev.forms, [formKey]: updatedForm },
          actionStates: nextActionStates,
          errorMessage: null,
        };
      }, true);
    },
    [commitState],
  );

  const executeFrozenRequest = useCallback(
    async (
      binding: FormActionBinding,
      frozenRequest: FormSubmitInput,
      submitGeneration: number,
    ) => {
      const submitRevision = useAuthStore.getState().sessionRevision;
      const formKey = binding.formKey;
      const isCurrent = () =>
        useAuthStore.getState().sessionRevision === submitRevision;

      commitState((prev) => ({
        ...prev,
        actionStates: {
          ...prev.actionStates,
          [binding.key]: { status: "pending", disabled: true },
        },
        statusMessage:
          binding.name === "task.update"
            ? i18n.t("agent:uiFormSaving")
            : i18n.t("agent:uiFormSearching"),
        errorMessage: null,
        lastPendingFormKey: formKey,
      }));

      try {
        const result = await uiActionService.submitForm(
          location,
          frozenRequest,
        );
        if (!isCurrent()) return;

        if (result.kind === "task.update") {
          commitState((prev) => {
            const curr = prev.forms[formKey];
            if (!curr || curr.generation !== submitGeneration) return prev;
            const nextBaseline: FormValues = { ...frozenRequest.values };
            const refreshedSession = createUiFormSession(
              nextBaseline,
              result.updatedAt,
              curr.generation + 1,
            );
            return {
              ...prev,
              forms: { ...prev.forms, [formKey]: refreshedSession },
              actionStates: {
                ...prev.actionStates,
                [binding.key]: { status: "succeeded", disabled: true },
              },
              statusMessage: i18n.t("agent:uiFormSaveSuccess", {
                title: result.task.title,
              }),
              errorMessage: null,
              lastPendingFormKey: undefined,
            };
          });

          await Promise.all([
            invalidateTaskDependents(queryClient).catch(() => undefined),
            queryClient
              .invalidateQueries({ queryKey: conversationKeys.all })
              .catch(() => undefined),
          ]);
          return;
        }

        // tasks.preview: updates only declared result table, no mutation query invalidation
        commitState((prev) => {
          const curr = prev.forms[formKey];
          if (!curr) return prev;
          return {
            ...prev,
            forms: {
              ...prev.forms,
              [formKey]: { ...curr, pending: null },
            },
            actionStates: {
              ...prev.actionStates,
              [binding.key]: { status: "ready", disabled: false },
            },
            results: {
              ...prev.results,
              [result.resultKey]: result.rows,
            },
            previewMeta: {
              ...prev.previewMeta,
              [result.resultKey]: { pageInfo: result.pageInfo },
            },
            statusMessage:
              result.rows.length > 0
                ? i18n.t("agent:uiFormPreviewSuccess", {
                    count: result.rows.length,
                  })
                : i18n.t("agent:uiFormPreviewEmpty"),
            errorMessage: null,
            lastPendingFormKey: undefined,
          };
        });
      } catch (failure) {
        if (!isCurrent()) return;

        const apiErr = failure instanceof ApiError ? failure : undefined;
        if (
          apiErr?.status === 409 &&
          apiErr.serverCode === "TASK_VERSION_CONFLICT"
        ) {
          const msg = i18n.t("agent:uiFormConflict");
          commitState((prev) => {
            const curr = prev.forms[formKey];
            if (!curr) return prev;
            return {
              ...prev,
              forms: {
                ...prev.forms,
                [formKey]: {
                  ...curr,
                  pending: null,
                  conflict: {
                    baseUpdatedAt: curr.baseUpdatedAt,
                    message: msg,
                  },
                },
              },
              actionStates: {
                ...prev.actionStates,
                [binding.key]: { status: "ready", disabled: !curr.dirty },
              },
              statusMessage: null,
              errorMessage: null,
              lastPendingFormKey: undefined,
            };
          });
          return;
        }

        if (apiErr?.status === 400 && apiErr.details?.length) {
          const nextErrors: Record<string, string> = {};
          for (const detail of apiErr.details) {
            const stripped = detail.fieldName.replace(/^values\./, "");
            nextErrors[stripped] = detail.message;
          }
          commitState((prev) => {
            const curr = prev.forms[formKey];
            if (!curr) return prev;
            return {
              ...prev,
              forms: {
                ...prev.forms,
                [formKey]: {
                  ...curr,
                  pending: null,
                  errors: { ...curr.errors, ...nextErrors },
                },
              },
              actionStates: {
                ...prev.actionStates,
                [binding.key]: {
                  status: "ready",
                  disabled:
                    binding.name === "task.update" ? !curr.dirty : false,
                },
              },
              statusMessage: null,
              errorMessage: i18n.t("agent:uiFormValidationFailed"),
              lastPendingFormKey: undefined,
            };
          });
          return;
        }

        if (
          apiErr &&
          (apiErr.kind === "network" ||
            apiErr.kind === "timeout" ||
            (apiErr.status !== undefined && apiErr.status >= 500))
        ) {
          const uncertainReason = i18n.t("agent:uiFormUncertain");
          commitState((prev) => ({
            ...prev,
            actionStates: {
              ...prev.actionStates,
              [binding.key]: {
                status: "uncertain",
                disabled: true,
                reason: uncertainReason,
              },
            },
            statusMessage: null,
            errorMessage: uncertainReason,
            lastPendingFormKey: formKey,
          }));
          return;
        }

        const genericMsg = getApiErrorMessage(failure);
        commitState((prev) => {
          const curr = prev.forms[formKey];
          if (!curr) return prev;
          return {
            ...prev,
            forms: {
              ...prev.forms,
              [formKey]: { ...curr, pending: null },
            },
            actionStates: {
              ...prev.actionStates,
              [binding.key]: {
                status: "ready",
                disabled: binding.name === "task.update" ? !curr.dirty : false,
              },
            },
            statusMessage: null,
            errorMessage: genericMsg,
            lastPendingFormKey: undefined,
          };
        });
      }
    },
    [commitState, location, queryClient],
  );

  const submitForm = useCallback(
    async (actionId: string, formKey: string) => {
      if (disabled) return;
      const binding = bindingsRef.current.find(
        (b) => b.id === actionId && b.formKey === formKey,
      );
      if (!binding) return;

      const currentForm = stateRef.current.forms[formKey];
      if (!currentForm || currentForm.pending !== null) return;

      // Client-side required title validation before dispatching task.update
      if (binding.name === "task.update") {
        const localErrors: Record<string, string> = {};
        for (const meta of fieldMetaRef.current) {
          if (meta.formKey === formKey && meta.requiredTitle) {
            const val = currentForm.values[meta.fieldKey];
            if (typeof val !== "string" || val.trim().length === 0) {
              localErrors[meta.fieldKey] = i18n.t("agent:uiFormTitleRequired");
            }
          }
        }
        if (Object.keys(localErrors).length > 0) {
          commitState((prev) => ({
            ...prev,
            forms: {
              ...prev.forms,
              [formKey]: {
                ...prev.forms[formKey],
                errors: { ...prev.forms[formKey].errors, ...localErrors },
              },
            },
            errorMessage: i18n.t("agent:uiFormValidationFailed"),
          }));
          return;
        }
      }

      const frozenSession = freezeUiFormSubmit(currentForm, {
        requestId: generateUUID(),
        actionId: binding.id,
      });

      commitState((prev) => ({
        ...prev,
        forms: { ...prev.forms, [formKey]: frozenSession },
      }));

      await executeFrozenRequest(
        binding,
        frozenSession.pending!,
        currentForm.generation,
      );
    },
    [commitState, disabled, executeFrozenRequest],
  );

  const retryForm = useCallback(
    async (formKey: string) => {
      if (disabled) return;
      const currentForm = stateRef.current.forms[formKey];
      if (!currentForm?.pending) return;
      const binding = bindingsRef.current.find(
        (b) => b.id === currentForm.pending!.actionId,
      );
      if (!binding) return;
      await executeFrozenRequest(
        binding,
        currentForm.pending,
        currentForm.generation,
      );
    },
    [disabled, executeFrozenRequest],
  );

  const keepEditing = useCallback(
    (formKey: string) => {
      commitState((prev) => {
        const curr = prev.forms[formKey];
        if (!curr) return prev;
        return {
          ...prev,
          forms: {
            ...prev.forms,
            [formKey]: { ...curr, conflict: null },
          },
          errorMessage: null,
        };
      });
    },
    [commitState],
  );

  const discardFormChanges = useCallback(
    (formKey: string) => {
      commitState((prev) => {
        const curr = prev.forms[formKey];
        if (!curr) return prev;
        const resetSession = createUiFormSession(
          curr.baseline,
          curr.baseUpdatedAt,
          curr.generation,
        );
        const nextActionStates = { ...prev.actionStates };
        for (const b of bindingsRef.current) {
          if (b.formKey === formKey && b.name === "task.update") {
            nextActionStates[b.key] = { status: "loading", disabled: true };
          }
        }
        return {
          ...prev,
          forms: { ...prev.forms, [formKey]: resetSession },
          actionStates: nextActionStates,
          statusMessage: null,
          errorMessage: null,
        };
      });
    },
    [commitState],
  );

  const dataPatches = useMemo(() => {
    const patches: Record<string, unknown> = {};
    for (const [formKey, formSession] of Object.entries(state.forms)) {
      for (const [fieldKey, val] of Object.entries(formSession.values)) {
        patches[`/forms/${formKey}/values/${fieldKey}`] = val;
        patches[`/formState/${formKey}/errors/${fieldKey}`] =
          formSession.errors[fieldKey] ?? "";
      }
      patches[`/formState/${formKey}/dirty`] = formSession.dirty;
      patches[`/formState/${formKey}/frozen`] = formSession.pending !== null;
    }
    for (const [actionKey, actionState] of Object.entries(state.actionStates)) {
      patches[`/actionState/${actionKey}`] = actionState;
    }
    for (const [resultKey, rows] of Object.entries(state.results)) {
      patches[`/results/${resultKey}`] = rows;
    }
    return patches;
  }, [state]);

  return {
    forms: state.forms,
    actionStates: state.actionStates,
    results: state.results,
    previewMeta: state.previewMeta as Record<
      string,
      { pageInfo: FormPageInfo } | undefined
    >,
    statusMessage: state.statusMessage,
    errorMessage: state.errorMessage,
    sessionRevision,
    dataPatches,
    onFieldChange,
    submitForm,
    retryForm,
    keepEditing,
    discardFormChanges,
  };
}

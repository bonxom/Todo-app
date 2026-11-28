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
import { taskService } from "@/shared/services/taskService";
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
import {
  buildBaselineFromTask,
  extractDeclaredFieldErrors,
  findFirstInvalidFieldKey,
  validateFormValues,
  type FieldMetadata,
} from "./uiFormValidation";

export interface UseUiFormOptions {
  surface: UiSurfaceEnvelope;
  location: UiActionLocation;
  bindings: FormActionBinding[];
  disabled?: boolean;
  onDirtyChange?: (surfaceId: string, dirty: boolean) => void;
}

export type InvalidFocusTarget = {
  formKey: string;
  fieldKey?: string;
  seq: number;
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
      const rules = comp.rules as { maxLength?: number } | undefined;
      const options = Array.isArray(comp.options)
        ? (comp.options as Array<{ value?: unknown }>)
            .map((o) => o.value)
            .filter((v): v is string => typeof v === "string")
        : undefined;
      fieldMeta.push({
        formKey: comp.formKey,
        fieldKey: comp.fieldKey,
        fieldRole:
          typeof comp.fieldRole === "string" ? comp.fieldRole : undefined,
        ...(typeof rules?.maxLength === "number"
          ? { maxLength: rules.maxLength }
          : {}),
        ...(options?.length ? { options } : {}),
        ...(typeof comp.min === "number" ? { min: comp.min } : {}),
        ...(typeof comp.max === "number" ? { max: comp.max } : {}),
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
  const [invalidFocusTarget, setInvalidFocusTarget] =
    useState<InvalidFocusTarget | null>(null);
  const invalidFocusSeqRef = useRef(0);

  const requestFocusInvalid = useCallback(
    (formKey: string, errors: Record<string, string>) => {
      const fieldKey = findFirstInvalidFieldKey(
        fieldMetaRef.current,
        formKey,
        errors,
      );
      if (!fieldKey) return;
      invalidFocusSeqRef.current += 1;
      setInvalidFocusTarget({
        formKey,
        fieldKey,
        seq: invalidFocusSeqRef.current,
      });
    },
    [],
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

        if (!Object.hasOwn(currentForm.values, fieldKey)) return prev;
        const updatedForm = editUiFormField(currentForm, fieldKey, value);
        updatedForm.errors = {
          ...updatedForm.errors,
          ...validateFormValues(updatedForm.values, fieldMetaRef.current, formKey),
        };
        const nextActionStates = { ...prev.actionStates };
        for (const binding of bindingsRef.current) {
          if (binding.formKey === formKey) {
            nextActionStates[binding.key] = Object.keys(updatedForm.errors).length === 0 && (binding.name === "tasks.preview" || updatedForm.dirty)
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

        if (
          result.requestId !== frozenRequest.requestId ||
          result.actionId !== binding.id ||
          result.kind !== binding.name
        ) {
          throw new Error(i18n.t("agent:uiActionFailed"));
        }
        if (
          result.kind === "tasks.preview" &&
          binding.name === "tasks.preview" &&
          (result.resultKey !== binding.resultKey ||
            !Object.hasOwn(stateRef.current.results, result.resultKey))
        ) {
          throw new Error(i18n.t("agent:uiActionFailed"));
        }

        if (result.kind === "task.update") {
          commitState((prev) => {
            const curr = prev.forms[formKey];
            if (!curr || curr.generation !== submitGeneration) return prev;
            const nextBaseline = buildBaselineFromTask(
              frozenRequest.values,
              fieldMetaRef.current,
              formKey,
              result.task,
            );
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

        if (apiErr?.status === 400 || apiErr?.status === 422) {
          const nextErrors = apiErr.details?.length
            ? extractDeclaredFieldErrors(
                apiErr.details,
                fieldMetaRef.current,
                formKey,
                frozenRequest.values,
              )
            : {};
          const hasFieldErrors = Object.keys(nextErrors).length > 0;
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
                    hasFieldErrors ||
                    (binding.name === "task.update" && !curr.dirty),
                },
              },
              statusMessage: null,
              errorMessage: hasFieldErrors
                ? i18n.t("agent:uiFormValidationFailed")
                : getApiErrorMessage(
                    apiErr,
                    i18n.t("agent:uiFormValidationFailed"),
                  ),
              lastPendingFormKey: undefined,
            };
          });
          if (hasFieldErrors) {
            requestFocusInvalid(formKey, nextErrors);
          }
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

        const genericMsg =
          failure instanceof ApiError
            ? getApiErrorMessage(failure, i18n.t("agent:uiActionFailed"))
            : i18n.t("agent:uiActionFailed");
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
    [commitState, location, queryClient, requestFocusInvalid],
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
      if (binding.name === "task.update" && !currentForm.dirty) return;

      {
        const localErrors = { ...currentForm.errors, ...validateFormValues(currentForm.values, fieldMetaRef.current, formKey) };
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
          requestFocusInvalid(formKey, localErrors);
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
    [commitState, disabled, executeFrozenRequest, requestFocusInvalid],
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
    async (formKey: string) => {
      const current = stateRef.current.forms[formKey];
      if (!current || current.pending) return;
      const binding = bindingsRef.current.find(b => b.formKey === formKey && b.name === "task.update");
      let baseline = current.baseline;
      let baseUpdatedAt = current.baseUpdatedAt;
      const revision = useAuthStore.getState().sessionRevision;
      if (current.conflict && binding?.name === "task.update") {
        try {
          const latest = await taskService.getTaskById(binding.taskId);
          if (
            useAuthStore.getState().sessionRevision !== revision ||
            stateRef.current.forms[formKey] !== current
          ) {
            return;
          }
          if (!latest.updatedAt) {
            throw new ApiError(i18n.t("agent:uiActionLoadFailed"), 500);
          }
          baseline = buildBaselineFromTask(
            current.baseline,
            fieldMetaRef.current,
            formKey,
            { title: latest.title, priority: latest.priority },
          );
          baseUpdatedAt = latest.updatedAt;
        } catch (error) {
          if (useAuthStore.getState().sessionRevision === revision) {
            const msg =
              error instanceof ApiError &&
              (error.status === 404 || error.status === 403)
                ? i18n.t("agent:uiActionTargetUnavailable")
                : error instanceof ApiError
                  ? getApiErrorMessage(error, i18n.t("agent:uiActionLoadFailed"))
                  : i18n.t("agent:uiActionLoadFailed");
            commitState((prev) =>
              prev.forms[formKey] === current
                ? { ...prev, errorMessage: msg }
                : prev,
            );
          }
          return;
        }
      }
      commitState((prev) => {
        const curr = prev.forms[formKey];
        if (!curr || curr !== current) return prev;
        const resetSession = createUiFormSession(
          baseline,
          baseUpdatedAt,
          curr.generation + 1,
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
    invalidFocusTarget,
    dataPatches,
    onFieldChange,
    submitForm,
    retryForm,
    keepEditing,
    discardFormChanges,
  };
}

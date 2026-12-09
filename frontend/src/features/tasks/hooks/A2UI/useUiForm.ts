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
import { taskService } from "@/shared/services/taskService";
import {
  ContextualResponseUncertainError,
  uiActionService,
} from "@/shared/services/uiActionService";
import {
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualActionBinding,
  type ContextualActionRecoveryEntry,
  type ContextualStepResult,
  type ContextualValues,
} from "@/shared/types/A2UI/contextualUi";
import type {
  UiActionLocation,
  UiActionState,
} from "@/shared/types/A2UI/uiAction";
import type {
  FormActionBinding,
  FormPageInfo,
  FormPreviewRow,
  FormSubmitInput,
  FormValues,
} from "@/shared/types/A2UI/uiForm";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import { generateUUID } from "@/shared/utils/id";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  invalidateTaskDependents,
  invalidateWorkspaceQueries,
} from "../../api/invalidation";
import {
  acceptContextualBaselineRecovery,
  computeDirty,
  createContextualFormSession,
  createUiFormSession,
  editUiFormField,
  freezeUiFormSubmit,
  registerActiveFormSurface,
  stageContextualBaselineRecovery,
  storeUiFormSession,
  subscribeUiFormSession,
  type UiFormPendingSubmission,
  type UiFormSession,
  type UiFormSessionValue,
} from "./uiFormSession";
import {
  buildBaselineFromTask,
  buildContextualBaselineFromStepResult,
  buildContextualBaselineFromTask,
  extractDeclaredFieldErrors,
  findFirstInvalidFieldKey,
  validateFormValues,
  type FieldMetadata,
} from "./uiFormValidation";

export type ContextualFormActionBinding = Extract<
  ContextualActionBinding,
  { mode: "form" }
>;

export type AnyFormActionBinding =
  FormActionBinding | ContextualFormActionBinding;

export interface UseUiFormOptions {
  surface: UiSurfaceEnvelope;
  location: UiActionLocation;
  bindings: AnyFormActionBinding[];
  disabled?: boolean;
  isHistorical?: boolean;
  onDirtyChange?: (surfaceId: string, dirty: boolean) => void;
}

export type InvalidFocusTarget = {
  formKey: string;
  fieldKey?: string;
  seq: number;
};

type ParsedInitialFormData = {
  isContextual: boolean;
  forms: Record<string, UiFormSession>;
  actionStates: Record<string, UiActionState>;
  actionRecovery: Record<string, ContextualActionRecoveryEntry>;
  results: Record<string, FormPreviewRow[]>;
  fieldMeta: FieldMetadata[];
  serverExecutionDisabled: boolean;
};

function isContextualBinding(
  binding: AnyFormActionBinding,
): binding is ContextualFormActionBinding {
  return "mode" in binding && binding.mode === "form";
}

function toContextualValues(
  values: Record<string, UiFormSessionValue>,
): ContextualValues {
  const out: ContextualValues = {};
  for (const [k, v] of Object.entries(values)) {
    out[k] = typeof v === "string" || v === null ? v : String(v);
  }
  return out;
}

function hasMissingRequiredOptions(
  fields: readonly FieldMetadata[],
  formKey: string,
): boolean {
  for (const field of fields) {
    if (field.formKey !== formKey) continue;
    if (field.fieldRole === "categoryId") {
      const disabledSet = new Set(field.disabledOptions ?? []);
      const validCount = (field.options ?? []).filter(
        (o) => typeof o === "string" && !disabledSet.has(o),
      ).length;
      if (validCount === 0) return true;
    }
  }
  return false;
}

function computeContextualActionState(
  binding: ContextualFormActionBinding,
  formSession: UiFormSession,
  fields: readonly FieldMetadata[],
  disabled?: boolean,
): UiActionState {
  if (disabled) {
    return { status: "unavailable", disabled: true };
  }
  if (formSession.committed && binding.name.endsWith(".create")) {
    return { status: "succeeded", disabled: true };
  }
  if (formSession.recoveryRequired) {
    return {
      status: "conflict",
      disabled: true,
      reason: i18n.t("agent:contextualConflictTitle"),
    };
  }
  if (hasMissingRequiredOptions(fields, binding.formKey)) {
    return {
      status: "unavailable",
      disabled: true,
      reason: i18n.t("agent:contextualNoValidOptions"),
    };
  }
  const validationErrors = validateFormValues(
    formSession.values,
    fields as FieldMetadata[],
    binding.formKey,
    formSession.invalidFields,
  );
  const hasErrors =
    Object.keys(formSession.errors).length > 0 ||
    Object.keys(validationErrors).length > 0 ||
    Object.values(formSession.invalidFields ?? {}).some(Boolean);
  const isCreate = binding.name.endsWith(".create");
  if (hasErrors || (!isCreate && !formSession.dirty)) {
    return { status: "ready", disabled: true };
  }
  return { status: "ready", disabled: false };
}

function formatContextualCommitStatus(step: ContextualStepResult): string {
  const label = step.action.startsWith("task.")
    ? (step.resource as { title: string }).title
    : (step.resource as { name: string }).name;
  if (step.action.endsWith(".update")) {
    return i18n.t("agent:uiFormSaveSuccess", { title: label });
  }
  if (step.action.endsWith(".create")) {
    return `${i18n.t("agent:contextualActionCompleted")} (${label})`;
  }
  return i18n.t("agent:contextualActionCompleted");
}

function parseInitialFormData(
  surface: UiSurfaceEnvelope,
  bindings: readonly AnyFormActionBinding[],
  disabled?: boolean,
  isHistorical = false,
): ParsedInitialFormData {
  const isContextual = surface.a2ui.catalogId === UI_INTERACTIVE_V3_CATALOG_ID;
  const dataMsg = surface.a2ui.messages[2] as
    | {
        updateDataModel?: {
          value?: {
            forms?: Record<
              string,
              { values?: Record<string, UiFormSessionValue> }
            >;
            formState?: Record<
              string,
              {
                dirty?: boolean;
                errors?: Record<string, string>;
                baseline?: ContextualValues;
                baseUpdatedAt?: string;
                proposed?: ContextualValues;
                frozen?: boolean;
                recoveryRequired?: boolean;
              }
            >;
            actionState?: Record<string, UiActionState>;
            actionRecovery?: Record<string, ContextualActionRecoveryEntry>;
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
  const actionRecovery: Record<string, ContextualActionRecoveryEntry> = {
    ...(modelValue?.actionRecovery ?? {}),
  };

  const fieldMeta: FieldMetadata[] = [];
  for (const comp of compMsg?.updateComponents?.components ?? []) {
    if (
      (comp.component === "Input" ||
        comp.component === "Textarea" ||
        comp.component === "Select" ||
        comp.component === "RadioGroup" ||
        comp.component === "DateTimeInput" ||
        comp.component === "ColorInput" ||
        comp.component === "Slider") &&
      typeof comp.formKey === "string" &&
      typeof comp.fieldKey === "string"
    ) {
      const rules = comp.rules as { maxLength?: number } | undefined;
      const rawOptions = Array.isArray(comp.options)
        ? (comp.options as Array<{ value?: unknown; disabled?: unknown }>)
        : undefined;
      const options = rawOptions
        ?.map((o) => o.value)
        .filter((v): v is string | null => typeof v === "string" || v === null);
      const disabledOptions = rawOptions
        ?.filter((o) => o.disabled === true)
        .map((o) => o.value)
        .filter((v): v is string | null => typeof v === "string" || v === null);
      fieldMeta.push({
        formKey: comp.formKey,
        fieldKey: comp.fieldKey,
        fieldRole:
          typeof comp.fieldRole === "string" ? comp.fieldRole : undefined,
        purpose: typeof comp.purpose === "string" ? comp.purpose : undefined,
        ...(typeof rules?.maxLength === "number"
          ? { maxLength: rules.maxLength }
          : {}),
        ...(options?.length ? { options } : {}),
        ...(disabledOptions?.length ? { disabledOptions } : {}),
        ...(comp.nullable === true ? { nullable: true } : {}),
        ...(typeof comp.min === "number" ? { min: comp.min } : {}),
        ...(typeof comp.max === "number" ? { max: comp.max } : {}),
      });
    }
  }

  let serverExecutionDisabled = false;
  if (isContextual) {
    for (const binding of bindings) {
      if (!isContextualBinding(binding)) continue;
      const rec = actionRecovery[binding.key];
      const serverState = modelValue?.actionState?.[binding.key];
      if (
        rec?.resolutionHydrated === false ||
        (serverState?.disabled === true &&
          serverState.reason === "Contextual actions are currently disabled.")
      ) {
        serverExecutionDisabled = true;
      }
    }
  }

  const effectiveDisabled = Boolean(disabled || serverExecutionDisabled);

  const forms: Record<string, UiFormSession> = {};
  const actionStates: Record<string, UiActionState> = {};

  if (!isContextual) {
    for (const [formKey, entry] of Object.entries(modelValue?.forms ?? {})) {
      const baseUpdatedAt = modelValue?.formState?.[formKey]?.baseUpdatedAt;
      forms[formKey] = createUiFormSession(entry.values ?? {}, baseUpdatedAt);
    }

    for (const [actionKey, state] of Object.entries(
      modelValue?.actionState ?? {},
    )) {
      actionStates[actionKey] = effectiveDisabled
        ? { status: "unavailable", disabled: true }
        : { ...state };
    }
  } else {
    const bindingByFormKey = new Map<string, ContextualFormActionBinding>();
    for (const b of bindings) {
      if (isContextualBinding(b)) {
        bindingByFormKey.set(b.formKey, b);
      }
    }

    for (const [formKey, entry] of Object.entries(modelValue?.forms ?? {})) {
      const fs = modelValue?.formState?.[formKey];
      const baselineValues = toContextualValues(
        fs?.baseline ?? entry.values ?? {},
      );
      const baseUpdatedAt = fs?.baseUpdatedAt;
      const proposed = fs?.proposed;
      const binding = bindingByFormKey.get(formKey);
      const recovery = binding ? actionRecovery[binding.key] : undefined;
      const resolution = recovery?.resolution ?? { status: "ready" as const };

      if (resolution.status === "committed" && binding) {
        const step = resolution.result.result.results[0];
        const reconciled = buildContextualBaselineFromStepResult(
          baselineValues,
          fieldMeta,
          formKey,
          step,
        );
        const sess = createContextualFormSession({
          values: reconciled.baseline,
          ...(reconciled.baseUpdatedAt
            ? { baseUpdatedAt: reconciled.baseUpdatedAt }
            : {}),
        });
        sess.committed = binding.name.endsWith(".create");
        forms[formKey] = sess;
        actionStates[binding.key] = { status: "succeeded", disabled: true };
      } else if (
        (resolution.status === "applying" ||
          resolution.status === "uncertain") &&
        binding
      ) {
        const sess = createContextualFormSession({
          values: baselineValues,
          ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
        });
        const frozenVals = resolution.frozen.values
          ? { ...baselineValues, ...resolution.frozen.values }
          : { ...baselineValues };
        sess.values = frozenVals;
        sess.dirty = computeDirty(frozenVals, baselineValues);
        sess.pending = {
          requestId: resolution.frozen.requestId,
          actionId: binding.id,
          values: resolution.frozen.values ?? { ...baselineValues },
          ...(resolution.frozen.baseUpdatedAt !== undefined
            ? { baseUpdatedAt: resolution.frozen.baseUpdatedAt }
            : {}),
        };
        forms[formKey] = sess;
        actionStates[binding.key] = effectiveDisabled
          ? {
              status:
                resolution.status === "uncertain" ? "uncertain" : "pending",
              disabled: true,
              reason: i18n.t("agent:contextualActionDisabledFlagOff"),
            }
          : resolution.status === "applying"
            ? { status: "pending", disabled: true }
            : {
                status: "uncertain",
                disabled: true,
                reason:
                  resolution.reason ??
                  i18n.t("agent:contextualActionUncertain"),
              };
      } else if (resolution.status === "rejected" && binding) {
        const sess = createContextualFormSession({
          values: baselineValues,
          ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
        });
        if (resolution.fieldErrors) {
          sess.errors = { ...resolution.fieldErrors };
        }
        if (resolution.requiresBaselineRecovery) {
          sess.recoveryRequired = true;
          sess.conflict = {
            baseUpdatedAt,
            message: i18n.t("agent:contextualConflictTitle"),
          };
        }
        forms[formKey] = sess;
        actionStates[binding.key] = computeContextualActionState(
          binding,
          sess,
          fieldMeta,
          effectiveDisabled,
        );
      } else {
        // Ready: apply proposed overlay ONLY on newly authored surfaces, not historical reloads.
        const sess = createContextualFormSession(
          {
            values: baselineValues,
            ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
          },
          isHistorical ? undefined : proposed,
        );
        forms[formKey] = sess;
        if (binding) {
          actionStates[binding.key] = computeContextualActionState(
            binding,
            sess,
            fieldMeta,
            effectiveDisabled,
          );
        }
      }
    }

    for (const [actionKey, state] of Object.entries(
      modelValue?.actionState ?? {},
    )) {
      if (!Object.hasOwn(actionStates, actionKey)) {
        actionStates[actionKey] = effectiveDisabled
          ? { status: "unavailable", disabled: true }
          : { ...state };
      }
    }
  }

  const results: Record<string, FormPreviewRow[]> = {};
  for (const [resultKey, rows] of Object.entries(modelValue?.results ?? {})) {
    results[resultKey] = Array.isArray(rows) ? [...rows] : [];
  }

  return {
    isContextual,
    forms,
    actionStates,
    actionRecovery,
    results,
    fieldMeta,
    serverExecutionDisabled,
  };
}

function buildInitialState(
  surface: UiSurfaceEnvelope,
  bindings: readonly AnyFormActionBinding[],
  stored: UiFormSessionState | undefined,
  disabled?: boolean,
  isHistorical = false,
): UiFormSessionState {
  const parsed = parseInitialFormData(
    surface,
    bindings,
    disabled,
    isHistorical,
  );
  const effectiveDisabled = Boolean(disabled || parsed.serverExecutionDisabled);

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
            ...(sess.invalidFields
              ? { invalidFields: { ...sess.invalidFields } }
              : {}),
            ...(sess.proposed ? { proposed: { ...sess.proposed } } : {}),
            ...(sess.recoveryCandidate
              ? {
                  recoveryCandidate: {
                    values: { ...sess.recoveryCandidate.values },
                    baseUpdatedAt: sess.recoveryCandidate.baseUpdatedAt,
                  },
                }
              : {}),
          },
        ]),
      ),
      actionStates: effectiveDisabled
        ? Object.fromEntries(
            Object.entries(stored.actionStates).map(([k, prevState]) => [
              k,
              prevState.status === "succeeded"
                ? prevState
                : { status: "unavailable" as const, disabled: true },
            ]),
          )
        : { ...stored.actionStates },
      results: { ...stored.results },
      previewMeta: { ...stored.previewMeta },
    };
  }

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
  isHistorical = false,
  onDirtyChange,
}: UseUiFormOptions) {
  const queryClient = useQueryClient();
  const sessionCtx = useContext(AgentSessionContext);
  const uiFormSessions = sessionCtx?.uiFormSessions;
  const sessionRevision = useAuthStore((s) => s.sessionRevision);

  const parsedMeta = useMemo(
    () => parseInitialFormData(surface, bindings, disabled, isHistorical),
    [surface, bindings, disabled, isHistorical],
  );
  const isContextual = parsedMeta.isContextual;
  const fieldMeta = parsedMeta.fieldMeta;
  const actionRecovery = parsedMeta.actionRecovery;
  const effectiveDisabled = Boolean(
    disabled || parsedMeta.serverExecutionDisabled,
  );

  const bindingsRef = useRef(bindings);
  const fieldMetaRef = useRef(fieldMeta);

  const [state, setState] = useState<UiFormSessionState>(() =>
    buildInitialState(
      surface,
      bindings,
      uiFormSessions?.get(location.surfaceId),
      disabled,
      isHistorical,
    ),
  );
  const [loadingLatestForms, setLoadingLatestForms] = useState<
    Record<string, boolean>
  >({});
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
  const inFlightFormsRef = useRef<Set<string>>(new Set());
  const prevServerDisabledRef = useRef(parsedMeta.serverExecutionDisabled);
  const sessionScopeRef = useRef({
    conversationId: location.conversationId,
    surfaceId: location.surfaceId,
    sessionRevision,
  });

  useEffect(() => {
    const wasDisabled = prevServerDisabledRef.current;
    prevServerDisabledRef.current = parsedMeta.serverExecutionDisabled;
    if (!isContextual || !wasDisabled || parsedMeta.serverExecutionDisabled) {
      return;
    }
    setState((prev) => {
      const nextActionStates = { ...prev.actionStates };
      let changed = false;
      for (const b of bindingsRef.current) {
        if (!isContextualBinding(b)) continue;
        const formSession = prev.forms[b.formKey];
        const prevAct = prev.actionStates[b.key];
        if (
          !formSession ||
          prevAct?.status === "pending" ||
          prevAct?.status === "succeeded"
        ) {
          continue;
        }
        const computed = computeContextualActionState(
          b,
          formSession,
          fieldMetaRef.current,
          Boolean(disabled),
        );
        if (
          prevAct?.status !== computed.status ||
          prevAct?.disabled !== computed.disabled
        ) {
          nextActionStates[b.key] = computed;
          changed = true;
        }
      }
      if (!changed) return prev;
      const next = { ...prev, actionStates: nextActionStates };
      stateRef.current = next;
      return next;
    });
  }, [isContextual, parsedMeta.serverExecutionDisabled, disabled]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!uiFormSessions) return;
    const unregister = registerActiveFormSurface(
      uiFormSessions,
      location.surfaceId,
    );
    const unsubscribe = subscribeUiFormSession(
      uiFormSessions,
      location.surfaceId,
      () => {
        if (!mountedRef.current) return;
        const latest = uiFormSessions.get(location.surfaceId);
        if (latest && latest !== stateRef.current) {
          stateRef.current = latest;
          setState(
            buildInitialState(
              surface,
              bindingsRef.current,
              latest,
              disabled,
              isHistorical,
            ),
          );
        }
      },
    );
    return () => {
      unsubscribe();
      unregister();
    };
  }, [uiFormSessions, location.surfaceId, surface, disabled, isHistorical]);

  useEffect(() => {
    const prevScope = sessionScopeRef.current;
    if (
      prevScope.conversationId !== location.conversationId ||
      prevScope.surfaceId !== location.surfaceId ||
      prevScope.sessionRevision !== sessionRevision
    ) {
      sessionScopeRef.current = {
        conversationId: location.conversationId,
        surfaceId: location.surfaceId,
        sessionRevision,
      };
      inFlightFormsRef.current.clear();
      setLoadingLatestForms({});
      const restored = buildInitialState(
        surface,
        bindingsRef.current,
        uiFormSessions?.get(location.surfaceId),
        disabled,
        isHistorical,
      );
      stateRef.current = restored;
      setState(restored);
    }
  }, [
    location.conversationId,
    location.surfaceId,
    sessionRevision,
    surface,
    uiFormSessions,
    disabled,
    isHistorical,
  ]);

  const commitState = useCallback(
    (
      updater: (prev: UiFormSessionState) => UiFormSessionState,
      enforceCap = false,
      targetLocation: UiActionLocation = location,
    ): boolean => {
      const authoritativePrev =
        uiFormSessions?.get(targetLocation.surfaceId) ?? stateRef.current;
      const next = updater(authoritativePrev);
      if (next === authoritativePrev) {
        return true;
      }

      if (uiFormSessions) {
        const cap = storeUiFormSession(
          uiFormSessions,
          targetLocation.conversationId,
          targetLocation.surfaceId,
          next,
        );
        if (!cap.ok) {
          const capacityErrorState: UiFormSessionState = {
            ...authoritativePrev,
            errorMessage: i18n.t("agent:uiFormDraftCapacity"),
          };
          stateRef.current = capacityErrorState;
          if (mountedRef.current) {
            setState(capacityErrorState);
          }
          return false;
        }
        void enforceCap;
      }

      stateRef.current = next;
      if (mountedRef.current) {
        setState(next);
      }
      return true;
    },
    [location, uiFormSessions],
  );

  useEffect(() => {
    const anyDirty = Object.values(state.forms).some(
      (s) => s.dirty || s.pending !== null || Boolean(s.recoveryRequired),
    );
    onDirtyChange?.(location.surfaceId, anyDirty);
  }, [state.forms, location.surfaceId, onDirtyChange]);

  const onFieldChange = useCallback(
    (formKey: string, fieldKey: string, value: UiFormSessionValue) => {
      if (inFlightFormsRef.current.has(formKey)) return;
      commitState((prev) => {
        const currentForm = prev.forms[formKey];
        if (!currentForm || currentForm.pending !== null) {
          return prev;
        }
        const formBinding = bindingsRef.current.find(
          (b) => b.formKey === formKey,
        );
        if (
          isContextual &&
          currentForm.committed &&
          formBinding?.name.endsWith(".create")
        ) {
          return prev;
        }
        if (!Object.hasOwn(currentForm.values, fieldKey)) return prev;

        const nextInvalidFields = currentForm.invalidFields
          ? { ...currentForm.invalidFields, [fieldKey]: false }
          : undefined;
        const editedForm = editUiFormField(
          {
            ...currentForm,
            ...(nextInvalidFields ? { invalidFields: nextInvalidFields } : {}),
          },
          fieldKey,
          value,
        );
        editedForm.errors = {
          ...editedForm.errors,
          ...validateFormValues(
            editedForm.values,
            fieldMetaRef.current,
            formKey,
            editedForm.invalidFields,
          ),
        };

        const nextActionStates = { ...prev.actionStates };
        for (const binding of bindingsRef.current) {
          if (binding.formKey !== formKey) continue;
          if (isContextualBinding(binding)) {
            nextActionStates[binding.key] = computeContextualActionState(
              binding,
              editedForm,
              fieldMetaRef.current,
              effectiveDisabled,
            );
          } else {
            nextActionStates[binding.key] =
              Object.keys(editedForm.errors).length === 0 &&
              (binding.name === "tasks.preview" || editedForm.dirty)
                ? { status: "ready", disabled: false }
                : { status: "loading", disabled: true };
          }
        }

        return {
          ...prev,
          forms: { ...prev.forms, [formKey]: editedForm },
          actionStates: nextActionStates,
          errorMessage: null,
        };
      }, true);
    },
    [commitState, effectiveDisabled, isContextual],
  );

  const onFieldValidityChange = useCallback(
    (formKey: string, fieldKey: string, valid: boolean) => {
      if (!isContextual || inFlightFormsRef.current.has(formKey)) return;
      commitState((prev) => {
        const currentForm = prev.forms[formKey];
        if (!currentForm || currentForm.pending !== null) return prev;
        const wasInvalid = Boolean(currentForm.invalidFields?.[fieldKey]);
        if (wasInvalid === !valid) return prev;

        const nextInvalidFields = {
          ...(currentForm.invalidFields ?? {}),
          [fieldKey]: !valid,
        };
        const nextErrors = { ...currentForm.errors };
        if (valid) {
          delete nextErrors[fieldKey];
        }
        const validatedErrors = {
          ...nextErrors,
          ...validateFormValues(
            currentForm.values,
            fieldMetaRef.current,
            formKey,
            nextInvalidFields,
          ),
        };
        const updatedForm: UiFormSession = {
          ...currentForm,
          invalidFields: nextInvalidFields,
          errors: validatedErrors,
        };

        const nextActionStates = { ...prev.actionStates };
        for (const binding of bindingsRef.current) {
          if (binding.formKey === formKey && isContextualBinding(binding)) {
            nextActionStates[binding.key] = computeContextualActionState(
              binding,
              updatedForm,
              fieldMetaRef.current,
              effectiveDisabled,
            );
          }
        }

        return {
          ...prev,
          forms: { ...prev.forms, [formKey]: updatedForm },
          actionStates: nextActionStates,
        };
      }, true);
    },
    [commitState, effectiveDisabled, isContextual],
  );

  const executeFrozenRequest = useCallback(
    async (
      binding: AnyFormActionBinding,
      frozenRequest: UiFormPendingSubmission,
      submitGeneration: number,
    ) => {
      const submitRevision = useAuthStore.getState().sessionRevision;
      const submitLocation = { ...location };
      const formKey = binding.formKey;
      const isCurrent = () =>
        useAuthStore.getState().sessionRevision === submitRevision &&
        (!uiFormSessions || uiFormSessions.has(submitLocation.surfaceId));

      commitState(
        (prev) => {
          const curr = prev.forms[formKey];
          if (!curr || curr.generation !== submitGeneration) return prev;
          return {
            ...prev,
            actionStates: {
              ...prev.actionStates,
              [binding.key]: { status: "pending", disabled: true },
            },
            statusMessage: isContextualBinding(binding)
              ? i18n.t("agent:contextualActionApplying")
              : binding.name === "task.update"
                ? i18n.t("agent:uiFormSaving")
                : i18n.t("agent:uiFormSearching"),
            errorMessage: null,
            lastPendingFormKey: formKey,
          };
        },
        false,
        submitLocation,
      );

      try {
        if (isContextualBinding(binding)) {
          const contextualValues = toContextualValues(frozenRequest.values);
          const result = await uiActionService.submitContextual(
            submitLocation,
            {
              requestId: frozenRequest.requestId,
              actionId: frozenRequest.actionId,
              values: contextualValues,
              ...(binding.name === "task.update" &&
              frozenRequest.baseUpdatedAt !== undefined
                ? { baseUpdatedAt: frozenRequest.baseUpdatedAt }
                : {}),
            },
          );
          if (!isCurrent()) return;

          const step = result.result.results[0];
          if (
            result.requestId !== frozenRequest.requestId ||
            result.actionId !== binding.id ||
            result.kind !== binding.name ||
            step.action !== binding.name
          ) {
            throw new ContextualResponseUncertainError(
              "Mismatched contextual form response identity",
            );
          }

          commitState(
            (prev) => {
              const curr = prev.forms[formKey];
              if (
                !curr ||
                curr.generation !== submitGeneration ||
                curr.pending?.requestId !== frozenRequest.requestId
              ) {
                return prev;
              }
              const reconciled = buildContextualBaselineFromStepResult(
                frozenRequest.values,
                fieldMetaRef.current,
                formKey,
                step,
              );
              const refreshedSession = createContextualFormSession(
                {
                  values: reconciled.baseline,
                  ...(reconciled.baseUpdatedAt
                    ? { baseUpdatedAt: reconciled.baseUpdatedAt }
                    : {}),
                },
                undefined,
                curr.generation + 1,
              );
              refreshedSession.committed = binding.name.endsWith(".create");
              return {
                ...prev,
                forms: { ...prev.forms, [formKey]: refreshedSession },
                actionStates: {
                  ...prev.actionStates,
                  [binding.key]: { status: "succeeded", disabled: true },
                },
                statusMessage: formatContextualCommitStatus(step),
                errorMessage: null,
                lastPendingFormKey: undefined,
              };
            },
            false,
            submitLocation,
          );

          if (useAuthStore.getState().sessionRevision === submitRevision) {
            await Promise.all([
              invalidateWorkspaceQueries(queryClient).catch(() => undefined),
              queryClient
                .invalidateQueries({ queryKey: conversationKeys.all })
                .catch(() => undefined),
            ]);
          }
          return;
        }

        // Legacy v2 form submission
        const result = await uiActionService.submitForm(
          submitLocation,
          frozenRequest as FormSubmitInput,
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
            !Object.hasOwn(
              (
                uiFormSessions?.get(submitLocation.surfaceId) ??
                stateRef.current
              ).results,
              result.resultKey,
            ))
        ) {
          throw new Error(i18n.t("agent:uiActionFailed"));
        }

        if (result.kind === "task.update") {
          commitState(
            (prev) => {
              const curr = prev.forms[formKey];
              if (
                !curr ||
                curr.generation !== submitGeneration ||
                curr.pending?.requestId !== frozenRequest.requestId
              ) {
                return prev;
              }
              const nextBaseline = buildBaselineFromTask(
                frozenRequest.values,
                fieldMetaRef.current,
                formKey,
                result.task,
              );
              const refreshedSession = createUiFormSession(
                nextBaseline as FormValues,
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
            },
            false,
            submitLocation,
          );

          await Promise.all([
            invalidateTaskDependents(queryClient).catch(() => undefined),
            queryClient
              .invalidateQueries({ queryKey: conversationKeys.all })
              .catch(() => undefined),
          ]);
          return;
        }

        // tasks.preview: updates only declared result table, no mutation query invalidation
        const storedPreview = commitState(
          (prev) => {
            const curr = prev.forms[formKey];
            if (
              !curr ||
              curr.generation !== submitGeneration ||
              curr.pending?.requestId !== frozenRequest.requestId
            ) {
              return prev;
            }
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
          },
          true,
          submitLocation,
        );
        if (!storedPreview) {
          commitState(
            (prev) => {
              const curr = prev.forms[formKey];
              if (!curr || curr.generation !== submitGeneration) return prev;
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
                statusMessage: null,
                errorMessage: i18n.t("agent:uiFormDraftCapacity"),
                lastPendingFormKey: undefined,
              };
            },
            false,
            submitLocation,
          );
        }
      } catch (failure) {
        if (!isCurrent()) return;

        // Malformed/identity-mismatched response after contextual submit is UNCERTAIN, not zero effect.
        if (
          failure instanceof ContextualResponseUncertainError &&
          isContextualBinding(binding)
        ) {
          const uncertainReason = i18n.t("agent:contextualActionUncertain");
          commitState(
            (prev) => {
              const curr = prev.forms[formKey];
              if (
                !curr ||
                curr.generation !== submitGeneration ||
                curr.pending?.requestId !== frozenRequest.requestId
              ) {
                return prev;
              }
              return {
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
              };
            },
            false,
            submitLocation,
          );
          return;
        }

        const apiErr = failure instanceof ApiError ? failure : undefined;
        if (
          apiErr?.status === 409 &&
          apiErr.serverCode === "TASK_VERSION_CONFLICT" &&
          binding.name === "task.update"
        ) {
          const msg = isContextualBinding(binding)
            ? i18n.t("agent:contextualConflictTitle")
            : i18n.t("agent:uiFormConflict");
          commitState(
            (prev) => {
              const curr = prev.forms[formKey];
              if (
                !curr ||
                curr.generation !== submitGeneration ||
                curr.pending?.requestId !== frozenRequest.requestId
              ) {
                return prev;
              }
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
                    ...(isContextualBinding(binding)
                      ? { recoveryRequired: true, recoveryCandidate: null }
                      : {}),
                  },
                },
                actionStates: {
                  ...prev.actionStates,
                  [binding.key]: isContextualBinding(binding)
                    ? { status: "conflict", disabled: true, reason: msg }
                    : { status: "ready", disabled: !curr.dirty },
                },
                statusMessage: null,
                errorMessage: null,
                lastPendingFormKey: undefined,
              };
            },
            false,
            submitLocation,
          );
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
          commitState(
            (prev) => {
              const curr = prev.forms[formKey];
              if (
                !curr ||
                curr.generation !== submitGeneration ||
                curr.pending?.requestId !== frozenRequest.requestId
              ) {
                return prev;
              }
              const updatedForm: UiFormSession = {
                ...curr,
                pending: null,
                errors: { ...curr.errors, ...nextErrors },
              };
              return {
                ...prev,
                forms: {
                  ...prev.forms,
                  [formKey]: updatedForm,
                },
                actionStates: {
                  ...prev.actionStates,
                  [binding.key]: isContextualBinding(binding)
                    ? computeContextualActionState(
                        binding,
                        updatedForm,
                        fieldMetaRef.current,
                        effectiveDisabled,
                      )
                    : {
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
            },
            false,
            submitLocation,
          );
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
          const uncertainReason = isContextualBinding(binding)
            ? i18n.t("agent:contextualActionUncertain")
            : i18n.t("agent:uiFormUncertain");
          commitState(
            (prev) => {
              const curr = prev.forms[formKey];
              if (
                !curr ||
                curr.generation !== submitGeneration ||
                curr.pending?.requestId !== frozenRequest.requestId
              ) {
                return prev;
              }
              return {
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
              };
            },
            false,
            submitLocation,
          );
          return;
        }

        // Flag disabled (UI_ACTION_0002): disable without clearing an already-uncertain claim
        if (
          isContextualBinding(binding) &&
          apiErr?.status === 409 &&
          apiErr.serverCode === "UI_ACTION_0002"
        ) {
          const flagOffMsg = i18n.t("agent:contextualActionDisabledFlagOff");
          commitState(
            (prev) => {
              const curr = prev.forms[formKey];
              if (
                !curr ||
                curr.generation !== submitGeneration ||
                curr.pending?.requestId !== frozenRequest.requestId
              ) {
                return prev;
              }
              return {
                ...prev,
                forms: {
                  ...prev.forms,
                  [formKey]: { ...curr, pending: null },
                },
                actionStates: {
                  ...prev.actionStates,
                  [binding.key]: {
                    status: "unavailable",
                    disabled: true,
                    reason: flagOffMsg,
                  },
                },
                statusMessage: null,
                errorMessage: flagOffMsg,
                lastPendingFormKey: undefined,
              };
            },
            false,
            submitLocation,
          );
          return;
        }

        const genericMsg =
          failure instanceof ApiError
            ? getApiErrorMessage(failure, i18n.t("agent:uiActionFailed"))
            : i18n.t("agent:uiActionFailed");
        commitState(
          (prev) => {
            const curr = prev.forms[formKey];
            if (
              !curr ||
              curr.generation !== submitGeneration ||
              curr.pending?.requestId !== frozenRequest.requestId
            ) {
              return prev;
            }
            const nextForm: UiFormSession = { ...curr, pending: null };
            return {
              ...prev,
              forms: {
                ...prev.forms,
                [formKey]: nextForm,
              },
              actionStates: {
                ...prev.actionStates,
                [binding.key]: isContextualBinding(binding)
                  ? computeContextualActionState(
                      binding,
                      nextForm,
                      fieldMetaRef.current,
                      effectiveDisabled,
                    )
                  : {
                      status: "ready",
                      disabled:
                        binding.name === "task.update" ? !curr.dirty : false,
                    },
              },
              statusMessage: null,
              errorMessage: genericMsg,
              lastPendingFormKey: undefined,
            };
          },
          false,
          submitLocation,
        );
      } finally {
        inFlightFormsRef.current.delete(formKey);
      }
    },
    [
      commitState,
      effectiveDisabled,
      location,
      queryClient,
      requestFocusInvalid,
      uiFormSessions,
    ],
  );

  const submitForm = useCallback(
    async (actionId: string, formKey: string) => {
      if (effectiveDisabled || inFlightFormsRef.current.has(formKey)) return;
      const binding = bindingsRef.current.find(
        (b) => b.id === actionId && b.formKey === formKey,
      );
      if (!binding) return;

      const authoritative =
        uiFormSessions?.get(location.surfaceId) ?? stateRef.current;
      const currentForm = authoritative.forms[formKey];
      if (!currentForm || currentForm.pending !== null) return;

      if (isContextualBinding(binding)) {
        if (currentForm.recoveryRequired) return;
        if (currentForm.committed && binding.name.endsWith(".create")) return;
        if (!binding.name.endsWith(".create") && !currentForm.dirty) return;
      } else {
        if (binding.name === "task.update" && !currentForm.dirty) return;
      }

      {
        const localErrors = {
          ...currentForm.errors,
          ...validateFormValues(
            currentForm.values,
            fieldMetaRef.current,
            formKey,
            currentForm.invalidFields,
          ),
        };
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

      const stored = commitState(
        (prev) => ({
          ...prev,
          forms: { ...prev.forms, [formKey]: frozenSession },
        }),
        true,
      );
      if (!stored) {
        return;
      }

      inFlightFormsRef.current.add(formKey);
      await executeFrozenRequest(
        binding,
        frozenSession.pending!,
        currentForm.generation,
      );
    },
    [
      commitState,
      effectiveDisabled,
      executeFrozenRequest,
      location.surfaceId,
      requestFocusInvalid,
      uiFormSessions,
    ],
  );

  const retryForm = useCallback(
    async (formKey: string) => {
      if (effectiveDisabled || inFlightFormsRef.current.has(formKey)) return;
      const authoritative =
        uiFormSessions?.get(location.surfaceId) ?? stateRef.current;
      const currentForm = authoritative.forms[formKey];
      if (!currentForm?.pending) return;
      const binding = bindingsRef.current.find(
        (b) => b.id === currentForm.pending!.actionId,
      );
      if (!binding) return;
      inFlightFormsRef.current.add(formKey);
      await executeFrozenRequest(
        binding,
        currentForm.pending,
        currentForm.generation,
      );
    },
    [
      effectiveDisabled,
      executeFrozenRequest,
      location.surfaceId,
      uiFormSessions,
    ],
  );

  const keepEditing = useCallback(
    (formKey: string) => {
      commitState((prev) => {
        const curr = prev.forms[formKey];
        if (!curr) return prev;
        // For v3, Keep editing CANNOT dismiss recoveryRequired or re-enable Save.
        if (isContextual && curr.recoveryRequired) {
          return {
            ...prev,
            errorMessage: null,
          };
        }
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
    [commitState, isContextual],
  );

  const loadLatestBaseline = useCallback(
    async (formKey: string) => {
      if (!isContextual || inFlightFormsRef.current.has(formKey)) return;
      const authoritative =
        uiFormSessions?.get(location.surfaceId) ?? stateRef.current;
      const current = authoritative.forms[formKey];
      if (!current || !current.recoveryRequired) return;

      const binding = bindingsRef.current.find(
        (b): b is Extract<ContextualFormActionBinding, { targetId: string }> =>
          isContextualBinding(b) &&
          b.formKey === formKey &&
          b.name === "task.update" &&
          "targetId" in b,
      );
      if (!binding) return;

      const revision = useAuthStore.getState().sessionRevision;
      const startGeneration = current.generation;
      const startScope = { ...sessionScopeRef.current };

      setLoadingLatestForms((prev) => ({ ...prev, [formKey]: true }));
      commitState((prev) => ({ ...prev, errorMessage: null }));

      try {
        const latest = await taskService.getTaskById(binding.targetId);
        if (
          !mountedRef.current ||
          useAuthStore.getState().sessionRevision !== revision ||
          sessionScopeRef.current.conversationId !==
            startScope.conversationId ||
          sessionScopeRef.current.surfaceId !== startScope.surfaceId
        ) {
          return;
        }
        if (!latest.updatedAt) {
          throw new ApiError(i18n.t("agent:contextualLoadLatestFailed"), 500);
        }

        const candidateValues = buildContextualBaselineFromTask(
          current.baseline,
          fieldMetaRef.current,
          formKey,
          latest,
        );

        commitState((prev) => {
          const curr = prev.forms[formKey];
          if (
            !curr ||
            curr.generation !== startGeneration ||
            !curr.recoveryRequired
          ) {
            return prev;
          }
          const staged = stageContextualBaselineRecovery(curr, {
            values: candidateValues,
            baseUpdatedAt: latest.updatedAt!,
          });
          return {
            ...prev,
            forms: { ...prev.forms, [formKey]: staged },
            errorMessage: null,
          };
        });
      } catch (error) {
        if (
          !mountedRef.current ||
          useAuthStore.getState().sessionRevision !== revision ||
          sessionScopeRef.current.conversationId !==
            startScope.conversationId ||
          sessionScopeRef.current.surfaceId !== startScope.surfaceId
        ) {
          return;
        }
        const unavailable =
          error instanceof ApiError &&
          (error.status === 403 || error.status === 404);
        const msg = unavailable
          ? i18n.t("agent:uiActionTargetUnavailable")
          : i18n.t("agent:contextualLoadLatestFailed");
        commitState((prev) => {
          const curr = prev.forms[formKey];
          if (!curr || curr.generation !== startGeneration) return prev;
          return {
            ...prev,
            actionStates: unavailable
              ? {
                  ...prev.actionStates,
                  [binding.key]: {
                    status: "unavailable",
                    disabled: true,
                    reason: msg,
                  },
                }
              : prev.actionStates,
            errorMessage: msg,
          };
        });
      } finally {
        if (mountedRef.current) {
          setLoadingLatestForms((prev) => ({ ...prev, [formKey]: false }));
        }
      }
    },
    [commitState, isContextual, location.surfaceId, uiFormSessions],
  );

  const acceptBaselineRecovery = useCallback(
    (formKey: string, choice: "keep-draft" | "discard-draft") => {
      if (!isContextual || inFlightFormsRef.current.has(formKey)) return;
      commitState((prev) => {
        const curr = prev.forms[formKey];
        if (!curr || !curr.recoveryCandidate) return prev;
        const accepted = acceptContextualBaselineRecovery(curr, choice);
        accepted.errors = validateFormValues(
          accepted.values,
          fieldMetaRef.current,
          formKey,
          accepted.invalidFields,
        );
        const nextActionStates = { ...prev.actionStates };
        for (const b of bindingsRef.current) {
          if (b.formKey === formKey && isContextualBinding(b)) {
            nextActionStates[b.key] = computeContextualActionState(
              b,
              accepted,
              fieldMetaRef.current,
              effectiveDisabled,
            );
          }
        }
        return {
          ...prev,
          forms: { ...prev.forms, [formKey]: accepted },
          actionStates: nextActionStates,
          errorMessage: null,
        };
      });
    },
    [commitState, effectiveDisabled, isContextual],
  );

  const discardFormChanges = useCallback(
    async (formKey: string) => {
      if (inFlightFormsRef.current.has(formKey)) return;
      const authoritative =
        uiFormSessions?.get(location.surfaceId) ?? stateRef.current;
      const current = authoritative.forms[formKey];
      if (!current) return;

      if (isContextual) {
        // In v3, discarding during conflict requires staged candidate via acceptBaselineRecovery.
        if (current.recoveryRequired) {
          if (current.recoveryCandidate) {
            acceptBaselineRecovery(formKey, "discard-draft");
          }
          return;
        }
        // Normal discard restores authoritative baseline with ZERO network requests.
        commitState((prev) => {
          const curr = prev.forms[formKey];
          if (!curr || curr !== current) return prev;
          const resetSession = createContextualFormSession(
            {
              values: toContextualValues(curr.baseline),
              ...(curr.baseUpdatedAt !== undefined
                ? { baseUpdatedAt: curr.baseUpdatedAt }
                : {}),
            },
            undefined,
            curr.generation + 1,
          );
          const nextActionStates = { ...prev.actionStates };
          for (const b of bindingsRef.current) {
            if (b.formKey === formKey && isContextualBinding(b)) {
              nextActionStates[b.key] = computeContextualActionState(
                b,
                resetSession,
                fieldMetaRef.current,
                effectiveDisabled,
              );
            }
          }
          return {
            ...prev,
            forms: { ...prev.forms, [formKey]: resetSession },
            actionStates: nextActionStates,
            statusMessage: null,
            errorMessage: null,
            lastPendingFormKey:
              prev.lastPendingFormKey === formKey
                ? undefined
                : prev.lastPendingFormKey,
          };
        });
        return;
      }

      // Legacy v2 discard behavior
      const binding = bindingsRef.current.find(
        (b): b is Extract<FormActionBinding, { name: "task.update" }> =>
          !isContextualBinding(b) &&
          b.formKey === formKey &&
          b.name === "task.update",
      );
      let baseline = current.baseline;
      let baseUpdatedAt = current.baseUpdatedAt;
      const revision = useAuthStore.getState().sessionRevision;
      if (current.conflict && binding?.name === "task.update") {
        try {
          const latest = await taskService.getTaskById(binding.taskId);
          const latestAuthoritative =
            uiFormSessions?.get(location.surfaceId) ?? stateRef.current;
          if (
            useAuthStore.getState().sessionRevision !== revision ||
            latestAuthoritative.forms[formKey] !== current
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
                  ? getApiErrorMessage(
                      error,
                      i18n.t("agent:uiActionLoadFailed"),
                    )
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
          if (b.formKey === formKey) {
            nextActionStates[b.key] =
              b.name === "task.update"
                ? { status: "loading", disabled: true }
                : { status: "ready", disabled: false };
          }
        }
        return {
          ...prev,
          forms: { ...prev.forms, [formKey]: resetSession },
          actionStates: nextActionStates,
          statusMessage: null,
          errorMessage: null,
          lastPendingFormKey:
            prev.lastPendingFormKey === formKey
              ? undefined
              : prev.lastPendingFormKey,
        };
      });
    },
    [
      acceptBaselineRecovery,
      commitState,
      effectiveDisabled,
      isContextual,
      location.surfaceId,
      uiFormSessions,
    ],
  );

  const actionStates = useMemo(
    () =>
      effectiveDisabled
        ? Object.fromEntries(
            Object.entries(state.actionStates).map(([key, prevState]) => [
              key,
              prevState.status === "succeeded"
                ? prevState
                : { status: "unavailable" as const, disabled: true },
            ]),
          )
        : state.actionStates,
    [effectiveDisabled, state.actionStates],
  );

  const dataPatches = useMemo(() => {
    const patches: Record<string, unknown> = {};
    for (const [formKey, formSession] of Object.entries(state.forms)) {
      const formBinding = bindings.find((b) => b.formKey === formKey);
      const isCreateCommitted =
        isContextual &&
        Boolean(formSession.committed) &&
        Boolean(formBinding?.name.endsWith(".create"));
      for (const [fieldKey, val] of Object.entries(formSession.values)) {
        patches[`/forms/${formKey}/values/${fieldKey}`] = val;
        patches[`/formState/${formKey}/errors/${fieldKey}`] =
          formSession.errors[fieldKey] ?? "";
      }
      patches[`/formState/${formKey}/dirty`] = formSession.dirty;
      patches[`/formState/${formKey}/frozen`] =
        formSession.pending !== null || isCreateCommitted;
    }
    for (const [actionKey, actionState] of Object.entries(actionStates)) {
      patches[`/actionState/${actionKey}`] = actionState;
    }
    for (const [resultKey, rows] of Object.entries(state.results)) {
      patches[`/results/${resultKey}`] = rows;
    }
    return patches;
  }, [state, actionStates, bindings, isContextual]);

  return {
    isContextual,
    forms: state.forms,
    actionStates,
    actionRecovery,
    fieldMeta,
    results: state.results,
    previewMeta: state.previewMeta as Record<
      string,
      { pageInfo: FormPageInfo } | undefined
    >,
    statusMessage: state.statusMessage,
    errorMessage: state.errorMessage,
    loadingLatestForms,
    serverExecutionDisabled: parsedMeta.serverExecutionDisabled,
    sessionRevision,
    invalidFocusTarget,
    dataPatches,
    onFieldChange,
    onFieldValidityChange,
    submitForm,
    retryForm,
    keepEditing,
    discardFormChanges,
    loadLatestBaseline,
    acceptBaselineRecovery,
  };
}

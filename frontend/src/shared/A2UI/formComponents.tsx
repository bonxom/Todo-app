import { Check, ChevronDown, Clock, Loader2, Trash2, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  createBinderlessComponentImplementation,
  useSignalValue,
} from "@a2ui/react/v0_9";
import { z } from "zod";
import DateTimeInput from "@/shared/components/DateTimeInput";
import {
  getLocalTimeZoneLabel,
  toDateTimeInputValue,
  toISOStringLocal,
} from "@/shared/utils/dateTime";
import type { UiActionState } from "@/shared/types/A2UI/uiAction";
import type {
  ContextualActionRecoveryEntry,
  ContextualValue,
} from "@/shared/types/A2UI/contextualUi";
import type { FormValue } from "@/shared/types/A2UI/uiForm";
import { displayPathSchema } from "./compositionSchema";
import {
  compiledContextualButtonPropertiesSchema,
  compiledContextualColorInputPropertiesSchema,
  compiledContextualDateTimeInputPropertiesSchema,
  compiledContextualInputPropertiesSchema,
  compiledContextualRadioGroupPropertiesSchema,
  compiledContextualSelectPropertiesSchema,
  compiledContextualTextareaPropertiesSchema,
} from "./contextualSchema";
import {
  compiledFormButtonPropertiesSchema,
  compiledFormInputPropertiesSchema,
  compiledFormSelectPropertiesSchema,
  compiledFormSliderPropertiesSchema,
  resultsPathSchema,
} from "./formSchema";
import {
  createTableComponent,
  presentationComponents,
} from "./presentationComponents";

export type FormFieldChangeHandler = (
  formKey: string,
  fieldKey: string,
  value: FormValue,
) => void;

export type ContextualFieldChangeHandler = (
  formKey: string,
  fieldKey: string,
  value: ContextualValue,
) => void;

export type AnyFormFieldChangeHandler = (
  formKey: string,
  fieldKey: string,
  value: FormValue | ContextualValue,
) => void;

export type FormFieldValidityHandler = (
  formKey: string,
  fieldKey: string,
  valid: boolean,
) => void;

const NULL_SELECT_SENTINEL = "__orbit_null__";
const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

const FIELD_LABEL_CLASS =
  "text-[0.72rem] font-medium text-[var(--v2-muted,var(--color-text-muted,#667085))]";

const CONTROL_INPUT_CLASS =
  "box-border min-h-[44px] w-full min-w-0 rounded-[9px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-input-fill,var(--color-surface,#ffffff))] px-2.5 py-2 text-[0.835rem] text-[var(--v2-ink,var(--color-text,#1f2328))] transition-[border-color,box-shadow] duration-150 focus:border-[var(--v2-accent,var(--color-accent,#456b8c))] focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_16%,transparent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--v2-accent,var(--color-accent,#456b8c))] disabled:cursor-not-allowed disabled:opacity-60";

const ERROR_TEXT_CLASS =
  "m-0 text-xs font-medium text-[var(--color-danger,#b25547)]";

const HELPER_TEXT_CLASS =
  "m-0 text-[0.72rem] text-[var(--v2-muted,var(--color-text-muted,#667085))]";

export function createFormComponents(options?: {
  catalogVersion?: "v2" | "v3";
  onFieldChange?: AnyFormFieldChangeHandler;
  onFieldValidityChange?: FormFieldValidityHandler;
}) {
  const {
    catalogVersion = "v2",
    onFieldChange,
    onFieldValidityChange,
  } = options ?? {};
  const isV3 = catalogVersion === "v3";

  const tableComponent = createTableComponent(
    isV3 ? displayPathSchema : z.union([displayPathSchema, resultsPathSchema]),
  );

  const buttonSchema = isV3
    ? compiledContextualButtonPropertiesSchema
    : compiledFormButtonPropertiesSchema;

  const formButtonComponent = createBinderlessComponentImplementation(
    {
      name: "Button",
      schema: buttonSchema,
    },
    ({ context }) => {
      const props = buttonSchema.parse(context.componentModel.properties);
      const buttonReasonId = useId();
      const model = context.dataContext.dataModel;
      const signal = model.getSignal<UiActionState>(props.actionState.path);
      const recoveryPath =
        "actionRecovery" in props
          ? props.actionRecovery.path
          : props.actionState.path;
      const recoverySignal = model.getSignal<unknown>(recoveryPath);
      const state = useSignalValue(signal) ?? {
        status: "loading" as const,
        disabled: true,
      };
      const rawRecovery = useSignalValue(recoverySignal);
      const isDestructive =
        isV3 &&
        Boolean(
          rawRecovery &&
          typeof rawRecovery === "object" &&
          "summary" in rawRecovery &&
          Boolean(
            (rawRecovery as ContextualActionRecoveryEntry).summary?.consequence,
          ),
        );

      const isDisabled = state.disabled || state.status !== "ready";
      const isPending = state.status === "pending";
      const isSucceeded = state.status === "succeeded";
      const unavailableReason =
        (state.status === "unavailable" || state.status === "uncertain") &&
        state.reason
          ? state.reason
          : undefined;

      return (
        <div className="a2ui-button-group flex flex-col items-start gap-1">
          <button
            type="button"
            disabled={isDisabled}
            aria-busy={isPending}
            aria-describedby={unavailableReason ? buttonReasonId : undefined}
            onClick={() => {
              if (isDisabled) return;
              const resolved = context.dataContext.resolveAction(props.action, {
                userActivation: true,
              });
              void context.dispatchAction(resolved as Record<string, unknown>);
            }}
            className={`a2ui-button task-proposal-glass-btn relative box-border inline-flex min-h-[44px] items-center justify-center gap-2 overflow-hidden rounded-full border px-4 py-1.5 text-[0.8rem] font-semibold backdrop-blur-[12px] backdrop-saturate-150 transition-[filter,transform,opacity,background-color] duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--v2-accent,var(--color-accent,#456b8c))] ${
              isSucceeded
                ? "border-[color-mix(in_srgb,var(--v2-success,var(--color-success,#2f7d5a))_45%,transparent)] bg-[var(--color-success-soft,#eaf5ef)] text-[var(--v2-success,var(--color-success,#2f7d5a))]"
                : isDestructive
                  ? "border-[color-mix(in_srgb,var(--color-danger,#b25547)_40%,transparent)] bg-[var(--color-danger-soft,#f9ecea)] !text-[var(--color-danger,#b25547)]"
                  : "border-[color-mix(in_srgb,var(--v2-glass-border,rgb(255_255_255_/_50%))_45%,transparent)] bg-[linear-gradient(155deg,color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_86%,#ffffff),var(--v2-accent,var(--color-accent,#456b8c))_58%,color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_88%,#000000))] !text-[var(--v2-accent-ink,var(--color-primary-text,#ffffff))] shadow-[inset_0_1px_0_rgb(255_255_255_/_46%),0_6px_16px_-8px_var(--v2-accent,var(--color-accent,#456b8c))]"
            } ${
              isDisabled
                ? "cursor-not-allowed opacity-55"
                : isDestructive
                  ? "cursor-pointer hover:brightness-95 active:translate-y-[1px]"
                  : "cursor-pointer hover:brightness-[1.06] active:translate-y-[1px]"
            }`}
          >
            {isPending && (
              <Loader2
                size={15}
                className="motion-safe:animate-spin"
                aria-hidden="true"
              />
            )}
            {isSucceeded && <Check size={15} aria-hidden="true" />}
            {!isPending && !isSucceeded && isDestructive && (
              <Trash2 size={14} aria-hidden="true" />
            )}
            <span>{props.label}</span>
          </button>
          {unavailableReason && (
            <p
              id={buttonReasonId}
              className="m-0 text-xs text-[var(--color-text-muted,#57606a)]"
            >
              {unavailableReason}
            </p>
          )}
        </div>
      );
    },
  );

  const inputSchema = isV3
    ? compiledContextualInputPropertiesSchema
    : compiledFormInputPropertiesSchema;

  const inputComponent = createBinderlessComponentImplementation(
    {
      name: "Input",
      schema: inputSchema,
    },
    ({ context }) => {
      const props = inputSchema.parse(context.componentModel.properties);
      const inputId = useId();
      const errorId = `${inputId}-error`;
      const model = context.dataContext.dataModel;

      const valueSignal = model.getSignal<string>(props.value.path);
      const errorSignal = model.getSignal<string | undefined>(props.error.path);
      const frozenSignal = model.getSignal<boolean | undefined>(
        `/formState/${props.formKey}/frozen`,
      );

      const signalValue = useSignalValue(valueSignal) ?? "";
      const errorText = useSignalValue(errorSignal);
      const isFrozen = Boolean(useSignalValue(frozenSignal));

      const composingRef = useRef(false);
      const [localValue, setLocalValue] = useState(String(signalValue));

      useEffect(() => {
        if (!composingRef.current) {
          setLocalValue(String(signalValue ?? ""));
        }
      }, [signalValue]);

      return (
        <div className="a2ui-form-field flex min-w-0 flex-col gap-1.5">
          <label htmlFor={inputId} className={FIELD_LABEL_CLASS}>
            {props.label}
          </label>
          <input
            id={inputId}
            type="text"
            data-form-key={props.formKey}
            data-field-key={props.fieldKey}
            value={localValue}
            disabled={isFrozen}
            maxLength={props.rules.maxLength}
            required={props.rules.required}
            aria-invalid={errorText ? true : undefined}
            aria-describedby={errorText ? errorId : undefined}
            className={`${CONTROL_INPUT_CLASS} ${
              errorText ? "border-[var(--color-danger,#b25547)]" : ""
            }`}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
              }
            }}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false;
              const nextValue = e.currentTarget.value;
              setLocalValue(nextValue);
              onFieldChange?.(props.formKey, props.fieldKey, nextValue);
            }}
            onChange={(e) => {
              const nextValue = e.target.value;
              setLocalValue(nextValue);
              if (!composingRef.current) {
                onFieldChange?.(props.formKey, props.fieldKey, nextValue);
              }
            }}
          />
          {errorText && (
            <p id={errorId} className={ERROR_TEXT_CLASS} role="alert">
              {errorText}
            </p>
          )}
        </div>
      );
    },
  );

  const selectSchema = isV3
    ? compiledContextualSelectPropertiesSchema
    : compiledFormSelectPropertiesSchema;

  const selectComponent = createBinderlessComponentImplementation(
    {
      name: "Select",
      schema: selectSchema,
    },
    ({ context }) => {
      const { t } = useTranslation("agent");
      const props = selectSchema.parse(context.componentModel.properties);
      const selectId = useId();
      const errorId = `${selectId}-error`;
      const hintId = `${selectId}-hint`;
      const model = context.dataContext.dataModel;

      const valueSignal = model.getSignal<string | null>(props.value.path);
      const errorSignal = model.getSignal<string | undefined>(props.error.path);
      const frozenSignal = model.getSignal<boolean | undefined>(
        `/formState/${props.formKey}/frozen`,
      );

      const rawSignalValue = useSignalValue(valueSignal);
      const errorText = useSignalValue(errorSignal);
      const isFrozen = Boolean(useSignalValue(frozenSignal));

      const isTruncated = "truncated" in props && Boolean(props.truncated);
      const isEmpty = props.options.length === 0;

      const encodedValue = isV3
        ? rawSignalValue === null
          ? NULL_SELECT_SENTINEL
          : typeof rawSignalValue === "string" &&
              props.options.some((opt) => opt.value === rawSignalValue)
            ? rawSignalValue
            : ""
        : String(rawSignalValue ?? props.options[0]?.value ?? "");

      const describedBy = [
        errorText ? errorId : null,
        isTruncated || isEmpty ? hintId : null,
      ]
        .filter(Boolean)
        .join(" ");

      return (
        <div className="a2ui-form-field flex min-w-0 flex-col gap-1.5">
          <label htmlFor={selectId} className={FIELD_LABEL_CLASS}>
            {props.label}
          </label>
          <div className="relative">
            <select
              id={selectId}
              data-form-key={props.formKey}
              data-field-key={props.fieldKey}
              value={encodedValue}
              disabled={isFrozen || isEmpty}
              aria-invalid={errorText ? true : undefined}
              aria-describedby={describedBy || undefined}
              className={`${CONTROL_INPUT_CLASS} appearance-none pr-9 ${
                errorText ? "border-[var(--color-danger,#b25547)]" : ""
              }`}
              onChange={(e) => {
                const raw = e.target.value;
                if (isV3 && raw === NULL_SELECT_SENTINEL) {
                  onFieldChange?.(props.formKey, props.fieldKey, null);
                  return;
                }
                onFieldChange?.(props.formKey, props.fieldKey, raw);
              }}
            >
              {isV3 && encodedValue === "" && (
                <option value="" disabled>
                  {t("contextualSelectPlaceholder")}
                </option>
              )}
              {props.options.map((opt) => {
                const optVal =
                  opt.value === null ? NULL_SELECT_SENTINEL : opt.value;
                const optLabel =
                  opt.value === null ? t("contextualNoProject") : opt.label;
                const optDisabled =
                  "disabled" in opt ? Boolean(opt.disabled) : false;
                return (
                  <option key={optVal} value={optVal} disabled={optDisabled}>
                    {optLabel}
                  </option>
                );
              })}
            </select>
            <ChevronDown
              size={15}
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--v2-muted,var(--color-text-muted,#667085))]"
            />
          </div>
          {isEmpty && (
            <p id={hintId} className={ERROR_TEXT_CLASS}>
              {t("contextualNoValidOptions")}
            </p>
          )}
          {!isEmpty && isTruncated && (
            <p id={hintId} className={HELPER_TEXT_CLASS}>
              {t("contextualOptionsTruncated")}
            </p>
          )}
          {errorText && (
            <p id={errorId} className={ERROR_TEXT_CLASS} role="alert">
              {errorText}
            </p>
          )}
        </div>
      );
    },
  );

  if (!isV3) {
    const sliderComponent = createBinderlessComponentImplementation(
      {
        name: "Slider",
        schema: compiledFormSliderPropertiesSchema,
      },
      ({ context }) => {
        const props = compiledFormSliderPropertiesSchema.parse(
          context.componentModel.properties,
        );
        const sliderId = useId();
        const errorId = `${sliderId}-error`;
        const model = context.dataContext.dataModel;

        const valueSignal = model.getSignal<number>(props.value.path);
        const errorSignal = model.getSignal<string | undefined>(
          props.error.path,
        );
        const frozenSignal = model.getSignal<boolean | undefined>(
          `/formState/${props.formKey}/frozen`,
        );

        const numericValue = useSignalValue(valueSignal) ?? props.min;
        const errorText = useSignalValue(errorSignal);
        const isFrozen = Boolean(useSignalValue(frozenSignal));

        return (
          <div className="a2ui-form-field flex min-w-0 flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={sliderId} className={FIELD_LABEL_CLASS}>
                {props.label}
              </label>
              <output
                htmlFor={sliderId}
                className="rounded-[var(--radius-sm,6px)] bg-[var(--color-surface-muted,#f4f6f8)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--color-text,#1f2328)]"
              >
                {numericValue}
              </output>
            </div>
            <input
              id={sliderId}
              type="range"
              data-form-key={props.formKey}
              data-field-key={props.fieldKey}
              min={props.min}
              max={props.max}
              step={props.step}
              value={Number(numericValue)}
              disabled={isFrozen}
              aria-invalid={errorText ? true : undefined}
              aria-describedby={errorText ? errorId : undefined}
              className="min-h-[44px] w-full cursor-pointer accent-[var(--v2-accent,var(--color-accent,#456b8c))] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--v2-accent,var(--color-accent,#456b8c))] disabled:cursor-not-allowed disabled:opacity-60"
              onChange={(e) => {
                onFieldChange?.(
                  props.formKey,
                  props.fieldKey,
                  Number(e.target.value),
                );
              }}
            />
            {errorText && (
              <p id={errorId} className={ERROR_TEXT_CLASS} role="alert">
                {errorText}
              </p>
            )}
          </div>
        );
      },
    );

    return [
      ...presentationComponents.filter((comp) => comp.name !== "Table"),
      tableComponent,
      formButtonComponent,
      inputComponent,
      selectComponent,
      sliderComponent,
    ];
  }

  // V3 contextual controls: Textarea, RadioGroup, DateTimeInput, ColorInput
  const textareaComponent = createBinderlessComponentImplementation(
    {
      name: "Textarea",
      schema: compiledContextualTextareaPropertiesSchema,
    },
    ({ context }) => {
      const props = compiledContextualTextareaPropertiesSchema.parse(
        context.componentModel.properties,
      );
      const textareaId = useId();
      const errorId = `${textareaId}-error`;
      const model = context.dataContext.dataModel;

      const valueSignal = model.getSignal<string | null>(props.value.path);
      const errorSignal = model.getSignal<string | undefined>(props.error.path);
      const frozenSignal = model.getSignal<boolean | undefined>(
        `/formState/${props.formKey}/frozen`,
      );

      const signalValue = useSignalValue(valueSignal) ?? "";
      const errorText = useSignalValue(errorSignal);
      const isFrozen = Boolean(useSignalValue(frozenSignal));

      const composingRef = useRef(false);
      const [localValue, setLocalValue] = useState(String(signalValue));

      useEffect(() => {
        if (!composingRef.current) {
          setLocalValue(String(signalValue ?? ""));
        }
      }, [signalValue]);

      return (
        <div className="a2ui-form-field flex min-w-0 flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={textareaId} className={FIELD_LABEL_CLASS}>
              {props.label}
            </label>
            <span
              className={`text-[0.68rem] tabular-nums ${
                localValue.length >= props.rules.maxLength * 0.9
                  ? "font-medium text-[var(--v2-warning,var(--color-warning,#a46a2a))]"
                  : "text-[var(--v2-muted,var(--color-text-muted,#667085))]"
              }`}
            >
              {localValue.length}/{props.rules.maxLength}
            </span>
          </div>
          <textarea
            id={textareaId}
            rows={3}
            data-form-key={props.formKey}
            data-field-key={props.fieldKey}
            value={localValue}
            disabled={isFrozen}
            maxLength={props.rules.maxLength}
            aria-invalid={errorText ? true : undefined}
            aria-describedby={errorText ? errorId : undefined}
            className={`${CONTROL_INPUT_CLASS} min-h-[88px] resize-y leading-relaxed ${
              errorText ? "border-[var(--color-danger,#b25547)]" : ""
            }`}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false;
              const nextValue = e.currentTarget.value;
              setLocalValue(nextValue);
              onFieldChange?.(props.formKey, props.fieldKey, nextValue);
            }}
            onChange={(e) => {
              const nextValue = e.target.value;
              setLocalValue(nextValue);
              if (!composingRef.current) {
                onFieldChange?.(props.formKey, props.fieldKey, nextValue);
              }
            }}
          />
          {errorText && (
            <p id={errorId} className={ERROR_TEXT_CLASS} role="alert">
              {errorText}
            </p>
          )}
        </div>
      );
    },
  );

  const radioGroupComponent = createBinderlessComponentImplementation(
    {
      name: "RadioGroup",
      schema: compiledContextualRadioGroupPropertiesSchema,
    },
    ({ context }) => {
      const props = compiledContextualRadioGroupPropertiesSchema.parse(
        context.componentModel.properties,
      );
      const groupId = useId();
      const errorId = `${groupId}-error`;
      const model = context.dataContext.dataModel;

      const valueSignal = model.getSignal<string | null>(props.value.path);
      const errorSignal = model.getSignal<string | undefined>(props.error.path);
      const frozenSignal = model.getSignal<boolean | undefined>(
        `/formState/${props.formKey}/frozen`,
      );

      const currentValue = useSignalValue(valueSignal);
      const errorText = useSignalValue(errorSignal);
      const isFrozen = Boolean(useSignalValue(frozenSignal));

      return (
        <fieldset
          className="a2ui-form-field m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0"
          aria-invalid={errorText ? true : undefined}
          aria-describedby={errorText ? errorId : undefined}
        >
          <legend className={`${FIELD_LABEL_CLASS} mb-1 p-0`}>
            {props.label}
          </legend>
          <div className="flex flex-wrap gap-2">
            {props.options.map((opt) => {
              const optVal = opt.value ?? "";
              const checked = currentValue === optVal;
              const optDisabled = isFrozen || Boolean(opt.disabled);
              return (
                <label
                  key={optVal}
                  className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[9px] border px-3 py-1.5 text-[0.82rem] transition-[border-color,background-color,box-shadow] duration-150 ${
                    checked
                      ? "border-[var(--v2-accent,var(--color-accent,#456b8c))] bg-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_10%,transparent)] font-medium text-[var(--v2-ink,var(--color-text,#1f2328))] shadow-[0_1px_2px_rgba(16,24,40,0.05)]"
                      : "border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-input-fill,var(--color-surface,#ffffff))] text-[var(--v2-ink,var(--color-text,#1f2328))] hover:border-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_50%,var(--v2-border,var(--color-line,#d9dee5)))]"
                  } ${optDisabled ? "cursor-not-allowed opacity-60" : ""}`}
                >
                  <input
                    type="radio"
                    name={`${groupId}-${props.formKey}-${props.fieldKey}`}
                    value={optVal}
                    checked={checked}
                    disabled={optDisabled}
                    data-form-key={props.formKey}
                    data-field-key={props.fieldKey}
                    className="h-4 w-4 accent-[var(--v2-accent,var(--color-accent,#456b8c))]"
                    onChange={() => {
                      if (optDisabled) return;
                      onFieldChange?.(props.formKey, props.fieldKey, optVal);
                    }}
                  />
                  <span>{opt.label}</span>
                </label>
              );
            })}
          </div>
          {errorText && (
            <p id={errorId} className={ERROR_TEXT_CLASS} role="alert">
              {errorText}
            </p>
          )}
        </fieldset>
      );
    },
  );

  const dateTimeInputComponent = createBinderlessComponentImplementation(
    {
      name: "DateTimeInput",
      schema: compiledContextualDateTimeInputPropertiesSchema,
    },
    ({ context }) => {
      const { t } = useTranslation("agent");
      const props = compiledContextualDateTimeInputPropertiesSchema.parse(
        context.componentModel.properties,
      );
      const inputId = useId();
      const errorId = `${inputId}-error`;
      const tzId = `${inputId}-tz`;
      const model = context.dataContext.dataModel;

      const valueSignal = model.getSignal<string | null>(props.value.path);
      const errorSignal = model.getSignal<string | undefined>(props.error.path);
      const frozenSignal = model.getSignal<boolean | undefined>(
        `/formState/${props.formKey}/frozen`,
      );

      const isoValue = useSignalValue(valueSignal) ?? null;
      const serverErrorText = useSignalValue(errorSignal);
      const isFrozen = Boolean(useSignalValue(frozenSignal));
      const [localInvalid, setLocalInvalid] = useState(false);

      const localInputValue = isoValue ? toDateTimeInputValue(isoValue) : "";
      const tzLabel = getLocalTimeZoneLabel(
        isoValue ? new Date(isoValue) : new Date(),
      );
      const effectiveError =
        serverErrorText || (localInvalid ? t("contextualInvalidDate") : "");

      const describedBy = [effectiveError ? errorId : null, tzId]
        .filter(Boolean)
        .join(" ");

      return (
        <div className="a2ui-form-field flex min-w-0 flex-col gap-1.5">
          <div className="flex min-h-[28px] items-center justify-between gap-2">
            <label htmlFor={inputId} className={FIELD_LABEL_CLASS}>
              {props.label}
            </label>
            {(isoValue || localInvalid) && (
              <button
                type="button"
                disabled={isFrozen}
                onClick={() => {
                  setLocalInvalid(false);
                  onFieldValidityChange?.(props.formKey, props.fieldKey, true);
                  onFieldChange?.(props.formKey, props.fieldKey, null);
                }}
                className="inline-flex min-h-[32px] min-w-[44px] cursor-pointer items-center justify-end gap-1 rounded-md px-1.5 text-xs font-medium text-[var(--v2-muted,var(--color-text-muted,#667085))] transition-colors hover:text-[var(--v2-ink,var(--color-text,#1f2328))] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--v2-accent,var(--color-accent,#456b8c))] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <X size={13} aria-hidden="true" />
                <span>{t("contextualClearDate")}</span>
              </button>
            )}
          </div>
          <DateTimeInput
            id={inputId}
            data-form-key={props.formKey}
            data-field-key={props.fieldKey}
            value={localInputValue}
            disabled={isFrozen}
            validationMode="strict"
            aria-invalid={effectiveError ? true : undefined}
            aria-describedby={describedBy}
            className={`${CONTROL_INPUT_CLASS} ${
              effectiveError ? "border-[var(--color-danger,#b25547)]" : ""
            }`}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
              }
            }}
            onValidityChange={(valid) => {
              setLocalInvalid(!valid);
              onFieldValidityChange?.(props.formKey, props.fieldKey, valid);
            }}
            onChange={(nextLocal) => {
              if (!nextLocal) {
                onFieldChange?.(props.formKey, props.fieldKey, null);
                return;
              }
              const nextIso = toISOStringLocal(nextLocal);
              onFieldChange?.(props.formKey, props.fieldKey, nextIso);
            }}
          />
          <p
            id={tzId}
            className={`${HELPER_TEXT_CLASS} flex items-center gap-1`}
          >
            <Clock
              size={11}
              className="shrink-0 opacity-75"
              aria-hidden="true"
            />
            <span>{t("contextualTimezoneHint", { timezone: tzLabel })}</span>
          </p>
          {effectiveError && (
            <p id={errorId} className={ERROR_TEXT_CLASS} role="alert">
              {effectiveError}
            </p>
          )}
        </div>
      );
    },
  );

  const colorInputComponent = createBinderlessComponentImplementation(
    {
      name: "ColorInput",
      schema: compiledContextualColorInputPropertiesSchema,
    },
    ({ context }) => {
      const { t } = useTranslation("agent");
      const props = compiledContextualColorInputPropertiesSchema.parse(
        context.componentModel.properties,
      );
      const inputId = useId();
      const errorId = `${inputId}-error`;
      const model = context.dataContext.dataModel;

      const valueSignal = model.getSignal<string | null>(props.value.path);
      const errorSignal = model.getSignal<string | undefined>(props.error.path);
      const frozenSignal = model.getSignal<boolean | undefined>(
        `/formState/${props.formKey}/frozen`,
      );

      const signalValue = useSignalValue(valueSignal) ?? "#E5E7EB";
      const serverErrorText = useSignalValue(errorSignal);
      const isFrozen = Boolean(useSignalValue(frozenSignal));

      const [textValue, setTextValue] = useState(String(signalValue));
      const [localInvalid, setLocalInvalid] = useState(false);

      useEffect(() => {
        setTextValue(String(signalValue ?? "#E5E7EB"));
        setLocalInvalid(false);
      }, [signalValue]);

      const safeSwatchHex = HEX_COLOR_REGEX.test(textValue)
        ? textValue.toUpperCase()
        : HEX_COLOR_REGEX.test(String(signalValue))
          ? String(signalValue).toUpperCase()
          : "#E5E7EB";

      const effectiveError =
        serverErrorText || (localInvalid ? t("contextualInvalidColor") : "");

      return (
        <div className="a2ui-form-field flex min-w-0 flex-col gap-1.5">
          <label htmlFor={inputId} className={FIELD_LABEL_CLASS}>
            {props.label}
          </label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label={t("contextualColorPickerAria", {
                label: props.label,
              })}
              value={safeSwatchHex}
              disabled={isFrozen}
              className="h-[44px] w-[44px] shrink-0 cursor-pointer rounded-[9px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-transparent p-1 disabled:cursor-not-allowed disabled:opacity-60"
              onChange={(e) => {
                const normalized = e.target.value.toUpperCase();
                setTextValue(normalized);
                setLocalInvalid(false);
                onFieldValidityChange?.(props.formKey, props.fieldKey, true);
                onFieldChange?.(props.formKey, props.fieldKey, normalized);
              }}
            />
            <input
              id={inputId}
              type="text"
              data-form-key={props.formKey}
              data-field-key={props.fieldKey}
              value={textValue}
              disabled={isFrozen}
              maxLength={7}
              aria-invalid={effectiveError ? true : undefined}
              aria-describedby={effectiveError ? errorId : undefined}
              className={`${CONTROL_INPUT_CLASS} max-w-[9.5rem] font-mono uppercase ${
                effectiveError ? "border-[var(--color-danger,#b25547)]" : ""
              }`}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                }
              }}
              onChange={(e) => {
                const raw = e.target.value.trim();
                setTextValue(raw);
                if (HEX_COLOR_REGEX.test(raw)) {
                  setLocalInvalid(false);
                  onFieldValidityChange?.(props.formKey, props.fieldKey, true);
                  onFieldChange?.(
                    props.formKey,
                    props.fieldKey,
                    raw.toUpperCase(),
                  );
                } else {
                  setLocalInvalid(true);
                  onFieldValidityChange?.(props.formKey, props.fieldKey, false);
                }
              }}
            />
          </div>
          {effectiveError && (
            <p id={errorId} className={ERROR_TEXT_CLASS} role="alert">
              {effectiveError}
            </p>
          )}
        </div>
      );
    },
  );

  return [
    ...presentationComponents.filter((comp) => comp.name !== "Table"),
    tableComponent,
    formButtonComponent,
    inputComponent,
    textareaComponent,
    selectComponent,
    radioGroupComponent,
    dateTimeInputComponent,
    colorInputComponent,
  ];
}

import { Check, Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import {
  createBinderlessComponentImplementation,
  useSignalValue,
} from "@a2ui/react/v0_9";
import { z } from "zod";
import type { UiActionState } from "@/shared/types/A2UI/uiAction";
import type { FormValue } from "@/shared/types/A2UI/uiForm";
import { displayPathSchema } from "./compositionSchema";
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

const FIELD_LABEL_CLASS =
  "text-[0.72rem] font-medium text-[var(--v2-muted,var(--color-text-muted,#667085))]";

const CONTROL_INPUT_CLASS =
  "box-border min-h-[44px] w-full min-w-0 rounded-[9px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-input-fill,var(--color-surface,#ffffff))] px-2.5 py-2 text-[0.835rem] text-[var(--v2-ink,var(--color-text,#1f2328))] transition-[border-color,box-shadow] duration-150 focus:border-[var(--v2-accent,var(--color-accent,#456b8c))] focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_16%,transparent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--v2-accent,var(--color-accent,#456b8c))] disabled:cursor-not-allowed disabled:opacity-60";

const ERROR_TEXT_CLASS =
  "m-0 text-xs font-medium text-[var(--color-danger,#b25547)]";

export function createFormComponents(options?: {
  onFieldChange?: FormFieldChangeHandler;
}) {
  const { onFieldChange } = options ?? {};

  const v2TableComponent = createTableComponent(
    z.union([displayPathSchema, resultsPathSchema]),
  );

  const formButtonComponent = createBinderlessComponentImplementation(
    {
      name: "Button",
      schema: compiledFormButtonPropertiesSchema,
    },
    ({ context }) => {
      const props = compiledFormButtonPropertiesSchema.parse(
        context.componentModel.properties,
      );
      const buttonReasonId = useId();
      const model = context.dataContext.dataModel;
      const signal = model.getSignal<UiActionState>(props.actionState.path);
      const state = useSignalValue(signal) ?? {
        status: "loading" as const,
        disabled: true,
      };

      const isDisabled = state.disabled || state.status !== "ready";
      const isPending = state.status === "pending";
      const isSucceeded = state.status === "succeeded";
      const unavailableReason =
        state.status === "unavailable" && state.reason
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
                : "border-[color-mix(in_srgb,var(--v2-glass-border,rgb(255_255_255_/_50%))_45%,transparent)] bg-[linear-gradient(155deg,color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_86%,#ffffff),var(--v2-accent,var(--color-accent,#456b8c))_58%,color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_88%,#000000))] !text-[var(--v2-accent-ink,var(--color-primary-text,#ffffff))] shadow-[inset_0_1px_0_rgb(255_255_255_/_46%),0_6px_16px_-8px_var(--v2-accent,var(--color-accent,#456b8c))]"
            } ${
              isDisabled
                ? "cursor-not-allowed opacity-55"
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

  const inputComponent = createBinderlessComponentImplementation(
    {
      name: "Input",
      schema: compiledFormInputPropertiesSchema,
    },
    ({ context }) => {
      const props = compiledFormInputPropertiesSchema.parse(
        context.componentModel.properties,
      );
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

  const selectComponent = createBinderlessComponentImplementation(
    {
      name: "Select",
      schema: compiledFormSelectPropertiesSchema,
    },
    ({ context }) => {
      const props = compiledFormSelectPropertiesSchema.parse(
        context.componentModel.properties,
      );
      const selectId = useId();
      const errorId = `${selectId}-error`;
      const model = context.dataContext.dataModel;

      const valueSignal = model.getSignal<string>(props.value.path);
      const errorSignal = model.getSignal<string | undefined>(props.error.path);
      const frozenSignal = model.getSignal<boolean | undefined>(
        `/formState/${props.formKey}/frozen`,
      );

      const currentValue =
        useSignalValue(valueSignal) ?? props.options[0]?.value ?? "";
      const errorText = useSignalValue(errorSignal);
      const isFrozen = Boolean(useSignalValue(frozenSignal));

      return (
        <div className="a2ui-form-field flex min-w-0 flex-col gap-1.5">
          <label htmlFor={selectId} className={FIELD_LABEL_CLASS}>
            {props.label}
          </label>
          <select
            id={selectId}
            data-form-key={props.formKey}
            data-field-key={props.fieldKey}
            value={String(currentValue)}
            disabled={isFrozen}
            aria-invalid={errorText ? true : undefined}
            aria-describedby={errorText ? errorId : undefined}
            className={`${CONTROL_INPUT_CLASS} ${
              errorText ? "border-[var(--color-danger,#b25547)]" : ""
            }`}
            onChange={(e) => {
              onFieldChange?.(props.formKey, props.fieldKey, e.target.value);
            }}
          >
            {props.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {errorText && (
            <p id={errorId} className={ERROR_TEXT_CLASS} role="alert">
              {errorText}
            </p>
          )}
        </div>
      );
    },
  );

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
      const errorSignal = model.getSignal<string | undefined>(props.error.path);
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
    v2TableComponent,
    formButtonComponent,
    inputComponent,
    selectComponent,
    sliderComponent,
  ];
}

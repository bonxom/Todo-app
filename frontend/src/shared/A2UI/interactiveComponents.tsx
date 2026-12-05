import { useId } from "react";
import { Check, Loader2 } from "lucide-react";
import {
  createBinderlessComponentImplementation,
  useSignalValue,
} from "@a2ui/react/v0_9";
import type { UiActionState } from "@/shared/types/A2UI/uiAction";
import { presentationComponents } from "./presentationComponents";
import { buttonPropertiesSchema } from "./interactiveSchema";

export const buttonComponent = createBinderlessComponentImplementation(
  {
    name: "Button",
    schema: buttonPropertiesSchema,
  },
  ({ context }) => {
    const props = buttonPropertiesSchema.parse(
      context.componentModel.properties,
    );
    const reasonId = useId();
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
      state.status === "unavailable" && state.reason ? state.reason : undefined;

    return (
      <div className="a2ui-button-group flex flex-col items-start gap-1">
        <button
          type="button"
          disabled={isDisabled}
          aria-busy={isPending}
          aria-describedby={unavailableReason ? reasonId : undefined}
          onClick={() => {
            if (isDisabled) return;
            const resolved = context.dataContext.resolveAction(props.action, {
              userActivation: true,
            });
            void context.dispatchAction(resolved as Record<string, unknown>);
          }}
          className={`a2ui-button ui-focus-ring box-border inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-[opacity,background-color,border-color] duration-150 ${
            isSucceeded
              ? "border-[color-mix(in_srgb,var(--v2-success,var(--color-success,#2f7d5a))_40%,transparent)] bg-[var(--color-success-soft,#eaf5ef)] text-[var(--v2-success,var(--color-success,#2f7d5a))]"
              : "border-transparent bg-[var(--v2-accent,var(--color-accent,#456b8c))] !text-[var(--v2-accent-ink,var(--color-primary-text,#ffffff))]"
          } ${
            isDisabled
              ? "cursor-not-allowed opacity-55"
              : "cursor-pointer hover:opacity-90"
          }`}
        >
          {isPending && (
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
          )}
          {isSucceeded && <Check size={15} aria-hidden="true" />}
          <span>{props.label}</span>
        </button>
        {unavailableReason && (
          <p
            id={reasonId}
            className="m-0 text-xs text-[var(--v2-muted,var(--color-text-muted,#57606a))]"
          >
            {unavailableReason}
          </p>
        )}
      </div>
    );
  },
);

export const interactiveComponents = [
  ...presentationComponents,
  buttonComponent,
];

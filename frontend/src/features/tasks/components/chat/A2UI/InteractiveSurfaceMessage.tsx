import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, CheckCircle2, RotateCcw } from "lucide-react";
import { A2uiHost } from "@/shared/A2UI/A2uiHost";
import { createContextualFormRegistry } from "@/shared/A2UI/formCatalog";
import { interactiveRegistry } from "@/shared/A2UI/interactiveCatalog";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualActionSummary,
} from "@/shared/types/A2UI/contextualUi";
import type {
  UiActionLocation,
  UiActionOutcome,
} from "@/shared/types/A2UI/uiAction";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import {
  useUiAction,
  type AnyFixedActionBinding,
  type ContextualFixedActionBinding,
} from "../../../hooks/A2UI/useUiAction";
import MarkdownText from "../MarkdownText";
import {
  ContextualDeleteConfirmPanel,
  ContextualSummaryBar,
} from "./ContextualActionOverlays";

export interface InteractiveSurfaceMessageProps {
  surface: UiSurfaceEnvelope;
  location: UiActionLocation;
  bindings: AnyFixedActionBinding[];
  outcomes?: UiActionOutcome[];
  disabled?: boolean;
}

function isContextualFixed(
  binding: AnyFixedActionBinding,
): binding is ContextualFixedActionBinding {
  return "mode" in binding && binding.mode === "fixed";
}

function isSimpleTaskActionSurface(
  surface: UiSurfaceEnvelope,
  bindings: AnyFixedActionBinding[],
): boolean {
  if (bindings.length !== 1) return false;
  const single = bindings[0];
  const isSimpleComplete =
    (!isContextualFixed(single) && single.name === "task.complete") ||
    (isContextualFixed(single) &&
      single.name === "task.update" &&
      single.summary.fixedChanges?.status === "completed" &&
      Object.keys(single.summary.fixedChanges).length === 1);
  if (!isSimpleComplete) return false;

  const updateMsg = surface.a2ui.messages.find(
    (m) =>
      m &&
      typeof m === "object" &&
      "updateComponents" in m &&
      m.updateComponents &&
      typeof m.updateComponents === "object" &&
      Array.isArray(
        (m.updateComponents as { components?: unknown }).components,
      ),
  ) as
    | { updateComponents: { components: Array<{ component?: string }> } }
    | undefined;
  if (!updateMsg) return false;

  const components = updateMsg.updateComponents.components;
  const buttonCount = components.filter((c) => c.component === "Button").length;
  const cardCount = components.filter((c) => c.component === "Card").length;
  const allowed = new Set(["Card", "Column", "Row", "Text", "Button"]);
  return (
    buttonCount === 1 &&
    cardCount <= 1 &&
    components.every(
      (c) => typeof c.component === "string" && allowed.has(c.component),
    )
  );
}

export function InteractiveSurfaceMessage({
  surface,
  location,
  bindings,
  outcomes,
  disabled,
}: InteractiveSurfaceMessageProps) {
  const { t } = useTranslation("agent");
  const isContextual = surface.a2ui.catalogId === UI_INTERACTIVE_V3_CATALOG_ID;

  const {
    states,
    serverDisabled,
    statusMessage,
    errorMessage,
    dispatch,
    retry,
  } = useUiAction({
    surface: isContextual ? surface : undefined,
    location,
    bindings,
    outcomes,
    disabled,
  });

  const [pendingDeleteBinding, setPendingDeleteBinding] =
    useState<ContextualFixedActionBinding | null>(null);

  const completedOutcome = useMemo(
    () =>
      outcomes?.find(
        (o) =>
          o.turnId === location.turnId &&
          o.surfaceId === location.surfaceId &&
          bindings.some((b) => b.id === o.actionId),
      ),
    [outcomes, location.turnId, location.surfaceId, bindings],
  );
  const announcedStatus =
    statusMessage ??
    (completedOutcome
      ? t("uiActionCompletedTask", { title: completedOutcome.task.title })
      : null);

  const dataPatches = useMemo(() => {
    const patches: Record<string, unknown> = {};
    for (const binding of bindings.slice(0, 10)) {
      if (states[binding.id]) {
        patches[`/actionState/${binding.key}`] = states[binding.id];
      }
    }
    return patches;
  }, [bindings, states]);

  const registry = useMemo(
    () =>
      isContextual ? createContextualFormRegistry({}) : interactiveRegistry,
    [isContextual],
  );

  const summaries = useMemo<ContextualActionSummary[]>(() => {
    if (!isContextual) return [];
    return bindings.filter(isContextualFixed).map((b) => b.summary);
  }, [isContextual, bindings]);

  const sessionRevision = useAuthStore((s) => s.sessionRevision);
  const isTaskRow = useMemo(
    () => isSimpleTaskActionSurface(surface, bindings),
    [surface, bindings],
  );

  if (!bindings.length || !location.conversationId || !location.turnId) {
    return <MarkdownText text={surface.text} />;
  }

  const uncertainBindings = bindings
    .slice(0, 10)
    .filter((b) => states[b.id]?.status === "uncertain");
  const retryDisabled = Boolean(disabled || serverDisabled);

  const identityKey = `${sessionRevision}:${location.turnId ?? "saved"}:${surface.a2ui.surfaceId}:${surface.a2ui.catalogId}`;

  return (
    <div className="flex min-w-0 flex-col gap-2 whitespace-normal">
      {isContextual && <ContextualSummaryBar summaries={summaries} />}

      <div
        data-task-row={isTaskRow ? "true" : undefined}
        className={isTaskRow ? "a2ui-task-row-host min-w-0" : "min-w-0"}
      >
        <A2uiHost
          identityKey={identityKey}
          payload={surface.a2ui}
          registry={registry}
          dataPatches={dataPatches}
          fallback={<MarkdownText text={surface.text} />}
          onAction={async (action) => {
            if (action.name !== "dispatch") {
              throw new Error("Unsupported interactive action");
            }
            const actionId =
              action.context && typeof action.context.actionId === "string"
                ? action.context.actionId
                : undefined;
            if (!actionId) {
              throw new Error("Missing actionId in dispatch context");
            }
            const targetBinding = bindings.find((b) => b.id === actionId);
            if (
              targetBinding &&
              isContextualFixed(targetBinding) &&
              targetBinding.name.endsWith(".delete")
            ) {
              setPendingDeleteBinding(targetBinding);
              return;
            }
            await dispatch(actionId);
          }}
        />
      </div>

      {pendingDeleteBinding && (
        <ContextualDeleteConfirmPanel
          binding={pendingDeleteBinding}
          onCancel={() => setPendingDeleteBinding(null)}
          onConfirm={() => {
            const target = pendingDeleteBinding;
            setPendingDeleteBinding(null);
            void dispatch(target.id);
          }}
        />
      )}

      <div
        role="status"
        aria-live="polite"
        className={
          announcedStatus
            ? "flex items-center gap-1.5 text-xs font-medium text-[var(--color-success,#2f7d5a)]"
            : "sr-only"
        }
      >
        {announcedStatus && (
          <>
            <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
            <span>{announcedStatus}</span>
          </>
        )}
      </div>

      {errorMessage && (
        <p
          role="alert"
          className="m-0 flex items-start gap-1.5 rounded-[10px] bg-[var(--color-danger-soft,#f9ecea)] px-2.5 py-2 text-[0.77rem] font-medium text-[var(--color-danger,#b25547)]"
        >
          <AlertCircle
            size={14}
            className="mt-0.5 shrink-0"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </p>
      )}

      {!retryDisabled && uncertainBindings.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {uncertainBindings.map((binding) => (
            <button
              key={binding.id}
              type="button"
              onClick={() => void retry(binding.id)}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--v2-glass-border,rgb(255_255_255_/_50%))_45%,transparent)] bg-[linear-gradient(155deg,color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_86%,#ffffff),var(--v2-accent,var(--color-accent,#456b8c))_58%,color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_88%,#000000))] px-4 py-2 text-xs font-semibold !text-[var(--v2-accent-ink,var(--color-primary-text,#ffffff))] shadow-[inset_0_1px_0_rgb(255_255_255_/_46%),0_6px_16px_-8px_var(--v2-accent,var(--color-accent,#456b8c))] transition-[filter,transform,opacity] duration-150 motion-reduce:transition-none hover:brightness-[1.06] active:translate-y-[1px]"
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>
                {isContextual ? t("contextualRetryExact") : t("uiActionRetry")}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

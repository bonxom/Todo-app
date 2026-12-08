import { WorkspaceSurfaceMessage } from "./WorkspaceSurfaceMessage";
import { A2uiHost } from "@/shared/A2UI/A2uiHost";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualActionBinding,
} from "@/shared/types/A2UI/contextualUi";
import type { ProposalEnvelope } from "@/shared/types/A2UI/taskProposal";
import {
  UI_INTERACTIVE_CATALOG_ID,
  type UiActionBinding,
  type UiActionOutcome,
} from "@/shared/types/A2UI/uiAction";
import {
  UI_INTERACTIVE_V2_CATALOG_ID,
  type AnyActionBinding,
  type FormActionBinding,
} from "@/shared/types/A2UI/uiForm";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import MarkdownText from "../MarkdownText";
import { compositionReadonlyRegistry } from "./compositionCatalog";
import { FormSurfaceMessage } from "./FormSurfaceMessage";
import { InteractiveSurfaceMessage } from "./InteractiveSurfaceMessage";
import { TaskProposalMessage } from "./TaskProposalMessage";

export interface UiSurfaceMessageProps {
  surface: UiSurfaceEnvelope;
  conversationId?: string;
  turnId?: string;
  actionBindings?: AnyActionBinding[];
  uiActionOutcomes?: UiActionOutcome[];
  proposalEnvelope?: ProposalEnvelope;
  disabled?: boolean;
  isHistorical?: boolean;
  onDirtyChange?: (id: string, dirty: boolean) => void;
}

function isContextualBinding(
  binding: AnyActionBinding,
): binding is ContextualActionBinding {
  return (
    "mode" in binding && (binding.mode === "form" || binding.mode === "fixed")
  );
}

export function UiSurfaceMessage({
  surface,
  conversationId,
  turnId,
  actionBindings,
  uiActionOutcomes,
  proposalEnvelope,
  disabled,
  isHistorical,
  onDirtyChange,
}: UiSurfaceMessageProps) {
  const sessionRevision = useAuthStore((s) => s.sessionRevision);

  if (surface.a2ui.catalogId === "urn:orbit:a2ui:workspace:v1") {
    if (!conversationId || !turnId) return <MarkdownText text={surface.text} />;
    return (
      <WorkspaceSurfaceMessage
        surface={surface}
        conversationId={conversationId}
        turnId={turnId}
        disabled={disabled}
      />
    );
  }

  if (proposalEnvelope) {
    return (
      <TaskProposalMessage
        envelope={{
          ...proposalEnvelope,
          surface,
        }}
        disabled={disabled}
        onDirtyChange={onDirtyChange}
      />
    );
  }

  if (surface.a2ui.catalogId === UI_INTERACTIVE_V3_CATALOG_ID) {
    if (!conversationId || !turnId || !actionBindings?.length) {
      return <MarkdownText text={surface.text} />;
    }
    const contextualBindings = actionBindings.filter(isContextualBinding);
    if (!contextualBindings.length) {
      return <MarkdownText text={surface.text} />;
    }
    const formBindings = contextualBindings.filter(
      (b): b is Extract<ContextualActionBinding, { mode: "form" }> =>
        b.mode === "form",
    );
    const fixedBindings = contextualBindings.filter(
      (b): b is Extract<ContextualActionBinding, { mode: "fixed" }> =>
        b.mode === "fixed",
    );
    const location = {
      conversationId,
      turnId,
      surfaceId: surface.a2ui.surfaceId,
    };

    if (formBindings.length > 0) {
      return (
        <FormSurfaceMessage
          surface={surface}
          location={location}
          bindings={formBindings}
          fixedBindings={fixedBindings}
          disabled={disabled}
          isHistorical={isHistorical}
          onDirtyChange={onDirtyChange}
        />
      );
    }

    return (
      <InteractiveSurfaceMessage
        surface={surface}
        location={location}
        bindings={fixedBindings}
        outcomes={uiActionOutcomes}
        disabled={disabled}
      />
    );
  }

  if (surface.a2ui.catalogId === UI_INTERACTIVE_V2_CATALOG_ID) {
    if (!conversationId || !turnId || !actionBindings?.length) {
      return <MarkdownText text={surface.text} />;
    }
    const formBindings = actionBindings.filter(
      (b): b is FormActionBinding =>
        !("mode" in b) &&
        (b.name === "task.update" || b.name === "tasks.preview"),
    );
    if (!formBindings.length) {
      return <MarkdownText text={surface.text} />;
    }
    return (
      <FormSurfaceMessage
        surface={surface}
        location={{
          conversationId,
          turnId,
          surfaceId: surface.a2ui.surfaceId,
        }}
        bindings={formBindings}
        disabled={disabled}
        onDirtyChange={onDirtyChange}
      />
    );
  }

  if (surface.a2ui.catalogId === UI_INTERACTIVE_CATALOG_ID) {
    if (!conversationId || !turnId || !actionBindings?.length) {
      return <MarkdownText text={surface.text} />;
    }
    const v1Bindings = actionBindings.filter(
      (b): b is UiActionBinding => !("mode" in b) && b.name === "task.complete",
    );
    return (
      <InteractiveSurfaceMessage
        surface={surface}
        location={{
          conversationId,
          turnId,
          surfaceId: surface.a2ui.surfaceId,
        }}
        bindings={v1Bindings}
        outcomes={uiActionOutcomes}
        disabled={disabled}
      />
    );
  }

  return (
    <A2uiHost
      identityKey={`${sessionRevision}:${turnId ?? "saved"}:${surface.a2ui.surfaceId}:${surface.a2ui.catalogId}`}
      payload={surface.a2ui}
      registry={compositionReadonlyRegistry}
      fallback={<MarkdownText text={surface.text} />}
      onAction={async () => {
        throw new Error("Read-only surface does not accept actions");
      }}
    />
  );
}

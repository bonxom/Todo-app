import { useContext, useId, useLayoutEffect, useRef } from "react";
import { create } from "zustand";
import { shallow } from "zustand/shallow";
import { useAuthStore } from "@/stores/useAuthStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { generateUUID } from "@/shared/utils/id";
import type {
  ConversationMessage,
  PageData,
  PageContext,
} from "@/shared/types/domain";
import { AgentSessionContext } from "./agentSessionContext";

type Binding = {
  key: string;
  label: string;
  offer?: string;
  removeLabel?: string;
  returnLabel?: string;
  data: PageData;
  draft?: import("@/shared/services/agentDraftService").EditorDraft;
  enabled?: boolean;
  busy?: boolean;
  // Page code owns parsing and local effects. The model cannot name a callback.
  proposal?: (
    message: ConversationMessage,
  ) => { revision: string; apply: () => void } | undefined;
};
interface Registry {
  source?: Binding;
  context?: PageContext;
  sentRevision?: string;
  applied?: string;
  taskChat: boolean;
  openRequest: number;
  attach: () => void;
  detach: () => void;
  capture: () => PageContext | undefined;
  deliver: (message: ConversationMessage) => void;
}
const detached = {
  taskChat: false,
  context: undefined,
  sentRevision: undefined,
  applied: undefined,
};
export const usePageContext = create<Registry>((set, get) => ({
  taskChat: false,
  openRequest: 0,
  attach: () => {
    const { source, openRequest } = get();
    if (!source || source.busy) return;
    set({
      ...detached,
      context: { ...source.data, revision: generateUUID() },
      taskChat: source.data.kind === "task",
      openRequest: openRequest + 1,
    });
  },
  detach: () => set(detached),
  capture: () => {
    const { source, context } = get();
    if (!context || source?.busy) return;
    const captured =
      context.kind === "skill"
        ? { ...context, revision: generateUUID() }
        : context;
    set({ sentRevision: captured.revision, context: captured });
    return captured;
  },
  deliver: (message) => {
    const { source, context, sentRevision, applied } = get();
    if (
      message.sender !== "bot" ||
      !context ||
      source?.busy ||
      sentRevision !== context.revision ||
      applied === sentRevision
    )
      return;
    const action = source?.proposal?.(message);
    if (!action || action.revision !== context.revision) return;
    set({
      applied: action.revision,
      context: { ...context, revision: generateUUID() },
    });
    action.apply();
  },
}));

// Exactly one mounted surface owns the bubble. A modal takes precedence
// over its parent page, which registers again when the modal closes.
export function usePageBinding(binding: Binding | null) {
  const owner = useId();
  const session = useAuthStore((s) => s.sessionRevision);
  const visible = useSettingsStore((s) => s.agent.showFloatingBubble);
  const agent = useContext(AgentSessionContext);
  const key =
    visible && agent && binding
      ? JSON.stringify([owner, session, binding.key])
      : undefined;
  const handler = useRef(binding?.proposal);
  useLayoutEffect(
    () => () => {
      if (key && usePageContext.getState().source?.key === key)
        usePageContext.setState({ ...detached, source: undefined });
    },
    [key],
  );
  useLayoutEffect(() => {
    handler.current = binding?.proposal;
    if (!binding || !key) return;
    const { source, context } = usePageContext.getState();
    const next = {
      ...binding,
      key,
      proposal: (message: ConversationMessage) => handler.current?.(message),
    };
    if (source?.key !== key) {
      usePageContext.setState({
        ...detached,
        source: next,
        context: { ...binding.data, revision: generateUUID() },
      });
      return;
    }
    const changed =
      source.enabled !== binding.enabled ||
      source.draft !== binding.draft ||
      !shallow(source.data, binding.data) ||
      source.busy !== binding.busy;
    if (
      changed ||
      source.label !== binding.label ||
      source.offer !== binding.offer ||
      source.removeLabel !== binding.removeLabel ||
      source.returnLabel !== binding.returnLabel
    ) {
      usePageContext.setState({
        source: next,
        ...(changed && context
          ? { context: { ...binding.data, revision: generateUUID() } }
          : {}),
      });
    }
  });
  const taskChat = usePageContext((s) =>
    Boolean(key && s.source?.key === key && s.taskChat),
  );
  return {
    available: Boolean(key),
    taskChat,
    attach: usePageContext.getState().attach,
  };
}

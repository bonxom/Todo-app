import { Component, type ReactNode } from "react";
import type { PublicReply } from "@/shared/types/replyBlocks";
import type { UiActionOutcome } from "@/shared/types/A2UI/uiAction";
import MarkdownText from "./MarkdownText";
import { UiSurfaceMessage } from "./A2UI/UiSurfaceMessage";

class BlockErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: { children: ReactNode }) {
    if (prevProps.children !== this.props.children && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export interface ReplyBlocksProps {
  reply: PublicReply;
  turnId?: string;
  conversationId?: string;
  disabled?: boolean;
  onDirtyChange?: (id: string, dirty: boolean) => void;
  uiActionOutcomes?: UiActionOutcome[];
  isHistorical?: boolean;
}

export function ReplyBlocks({
  reply,
  turnId,
  conversationId,
  disabled,
  onDirtyChange,
  uiActionOutcomes,
  isHistorical,
}: ReplyBlocksProps) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {reply.blocks.map((block) => {
        if (block.kind === "text") {
          return (
            <BlockErrorBoundary
              key={block.id}
              fallback={<p className="m-0 whitespace-pre-wrap">{block.text}</p>}
            >
              <div className="min-w-0">
                <MarkdownText text={block.text} />
              </div>
            </BlockErrorBoundary>
          );
        }

        const surfaceId = block.surface.a2ui.surfaceId;
        return (
          <BlockErrorBoundary
            key={block.id}
            fallback={<MarkdownText text={block.surface.text} />}
          >
            <div className="min-w-0">
              <UiSurfaceMessage
                key={`${conversationId ?? ""}:${block.proposal?.id ?? surfaceId}`}
                surface={block.surface}
                conversationId={conversationId}
                turnId={turnId}
                actionBindings={block.actionBindings}
                uiActionOutcomes={uiActionOutcomes}
                proposalEnvelope={
                  block.proposal
                    ? {
                        proposal: block.proposal,
                        text: block.surface.text,
                        surface: block.surface,
                      }
                    : undefined
                }
                disabled={disabled}
                isHistorical={isHistorical}
                onDirtyChange={onDirtyChange}
              />
            </div>
          </BlockErrorBoundary>
        );
      })}
    </div>
  );
}

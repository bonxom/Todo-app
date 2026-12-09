import { workspaceUiService } from "./A2UI/workspaceUiService.js";
import { sanitizeTerminalReason } from "../utils/conversationView.js";
import { UI_WORKSPACE_CATALOG_ID } from "../validations/A2UI/workspaceUiValidation.js";
import { createHash } from "node:crypto";
import { isTaskProposalsEnabled } from "../config/A2UI/a2ui.js";
import {
  isUiCompositionEnabled,
  isUiContextualActionsEnabled,
  isUiFormsEnabled,
  isUiInteractiveEnabled,
} from "../config/A2UI/composition.js";
import type {
  ProposalEnvelope,
  ProposalView,
} from "../types/A2UI/ITaskProposal.js";
import { UI_INTERACTIVE_CATALOG_ID } from "../types/A2UI/IUiAction.js";
import { UI_INTERACTIVE_V2_CATALOG_ID } from "../types/A2UI/IUiForm.js";
import {
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualActionLocation,
  type ContextualActionResolution,
} from "../types/A2UI/IContextualUi.js";
import {
  UI_COMPOSITION_CATALOG_ID,
  type StoredUiSurface,
  type UiSurfaceEnvelope,
} from "../types/A2UI/IUiSurface.js";
import type { ChatTurn } from "../types/IChatTurn.js";
import type { PublicChatResult } from "../types/IChatStream.js";
import type {
  PublicAnyActionBinding,
  PublicReply,
  PublicReplyBlock,
  StoredReply,
  StoredReplyBlock,
  TerminalResultRef,
} from "../types/IReplyBlock.js";
import {
  REPLY_LIMITS,
  parsePublicReply,
  parseStoredReply,
} from "../validations/replyValidation.js";
import {
  contextualUiService,
  toPublicContextualActionBindings,
} from "./A2UI/contextualUiService.js";
import { formUiService } from "./A2UI/formUiService.js";
import { interactiveUiService } from "./A2UI/interactiveUiService.js";
import { uiPresentationService } from "./A2UI/uiPresentationService.js";
import { uiSurfaceService } from "./A2UI/uiSurfaceService.js";

const DEFAULT_PROPOSAL_RESPONSE =
  "Tôi đã tạo đề xuất các công việc cho bạn. Vui lòng xem lại và xác nhận.";

export function truncateUtf8(input: string, maxBytes: number): string {
  if (Buffer.byteLength(input, "utf8") <= maxBytes) {
    return input;
  }
  let used = 0;
  let result = "";
  for (const ch of input) {
    const bytes = Buffer.byteLength(ch, "utf8");
    if (used + bytes > maxBytes) break;
    used += bytes;
    result += ch;
  }
  return result;
}

function deterministicUuid(seed: string): string {
  const bytes = createHash("sha256").update(seed).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function extractMessagesCompanionText(
  messages: ChatTurn["messages"] | undefined,
): string | undefined {
  if (!Array.isArray(messages) || messages.length === 0) return undefined;
  const parts: string[] = [];
  for (const msg of messages) {
    if (msg.role !== "assistant" || typeof msg.content !== "string") continue;
    const trimmed = msg.content.trim();
    if (trimmed) parts.push(trimmed);
  }
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}

function resolveLegacyCompanionText(
  turn: Pick<ChatTurn, "response" | "messages">,
  excluded: Array<string | undefined>,
): string | undefined {
  const isExcluded = (candidate: string) =>
    excluded.some((fallback) => fallback && candidate === fallback.trim());

  const trimmed = turn.response?.trim();
  if (trimmed && !isExcluded(trimmed)) {
    return trimmed;
  }

  const fromMessages = extractMessagesCompanionText(turn.messages);
  if (fromMessages && !isExcluded(fromMessages)) {
    return fromMessages;
  }

  return undefined;
}

export function concatenateReplyFallbackText(
  reply: StoredReply | PublicReply,
  maxBytes: number = REPLY_LIMITS.MAX_AGGREGATE_TEXT_BYTES,
): string {
  const parts: string[] = [];
  for (const block of reply.blocks) {
    if (block.kind === "text") {
      const trimmed = block.text.trim();
      if (trimmed) parts.push(trimmed);
    } else {
      const text =
        "spec" in block.surface
          ? block.surface.spec.fallbackText
          : block.surface.text;
      const trimmed = text?.trim();
      if (trimmed) parts.push(trimmed);
    }
  }
  return truncateUtf8(parts.join("\n\n"), maxBytes);
}

export function adaptLegacyReply(
  turn: Pick<
    ChatTurn,
    "_id" | "response" | "uiSurface" | "proposalId" | "messages"
  >,
): StoredReply {
  const blocks: StoredReplyBlock[] = [];
  const turnId = turn._id || "legacy";

  if (turn.uiSurface) {
    const companion = resolveLegacyCompanionText(turn, [
      turn.uiSurface.spec?.fallbackText,
      turn.proposalId ? DEFAULT_PROPOSAL_RESPONSE : undefined,
    ]);
    if (companion) {
      blocks.push({
        id: `${turnId}:legacy:text`,
        kind: "text",
        text: truncateUtf8(companion, REPLY_LIMITS.MAX_AGGREGATE_TEXT_BYTES),
      });
    }
    blocks.push({
      id: `${turnId}:legacy:ui`,
      kind: "ui",
      surface: turn.uiSurface,
      ...(turn.proposalId ? { proposalId: turn.proposalId } : {}),
    });
    return parseStoredReply({ version: 1, blocks });
  }

  if (turn.proposalId) {
    const companion = resolveLegacyCompanionText(turn, [
      DEFAULT_PROPOSAL_RESPONSE,
    ]);
    if (companion) {
      blocks.push({
        id: `${turnId}:legacy:text`,
        kind: "text",
        text: truncateUtf8(companion, REPLY_LIMITS.MAX_AGGREGATE_TEXT_BYTES),
      });
    }
    blocks.push({
      id: `${turnId}:legacy:ui`,
      kind: "ui",
      proposalId: turn.proposalId,
      surface: {
        catalogId: UI_COMPOSITION_CATALOG_ID,
        surfaceId: deterministicUuid(`${turnId}:legacy:ui`),
        spec: {
          fallbackText: DEFAULT_PROPOSAL_RESPONSE,
          components: [{ id: "root", component: "TaskProposalForm" }],
          displayData: {},
        },
      },
    });
    return parseStoredReply({ version: 1, blocks });
  }

  const trimmed = turn.response?.trim();
  if (trimmed) {
    blocks.push({
      id: `${turnId}:legacy:text`,
      kind: "text",
      text: truncateUtf8(trimmed, REPLY_LIMITS.MAX_AGGREGATE_TEXT_BYTES),
    });
  }

  return parseStoredReply({ version: 1, blocks });
}

export function collectContextualLocationsFromTurns(
  turns: readonly Pick<
    ChatTurn,
    "_id" | "conversationId" | "reply" | "uiSurface"
  >[],
): ContextualActionLocation[] {
  const locations: ContextualActionLocation[] = [];
  for (const turn of turns) {
    if (turn.reply && Array.isArray(turn.reply.blocks)) {
      for (const block of turn.reply.blocks) {
        if (
          block.kind === "ui" &&
          block.surface?.catalogId === UI_INTERACTIVE_V3_CATALOG_ID &&
          typeof block.surface.surfaceId === "string"
        ) {
          locations.push({
            conversationId: turn.conversationId,
            turnId: turn._id,
            surfaceId: block.surface.surfaceId,
          });
        }
      }
      continue;
    }
    if (
      turn.uiSurface?.catalogId === UI_INTERACTIVE_V3_CATALOG_ID &&
      typeof turn.uiSurface.surfaceId === "string"
    ) {
      locations.push({
        conversationId: turn.conversationId,
        turnId: turn._id,
        surfaceId: turn.uiSurface.surfaceId,
      });
    }
  }
  return locations;
}

export function presentReplyBlock(
  block: StoredReplyBlock,
  proposals: ReadonlyMap<string, ProposalView> = new Map<
    string,
    ProposalView
  >(),
  contextualResolutions?: ReadonlyMap<string, ContextualActionResolution>,
): PublicReplyBlock {
  if (block.kind === "text") {
    return {
      id: block.id,
      ...(block.revision !== undefined ? { revision: block.revision } : {}),
      kind: "text",
      text: block.text,
      ...(block.sourceMessageId
        ? { sourceMessageId: block.sourceMessageId }
        : {}),
    };
  }

  if (block.proposalId) {
    const proposal = proposals.get(block.proposalId);
    if (
      !proposal ||
      !isTaskProposalsEnabled() ||
      !isUiCompositionEnabled() ||
      block.surface.catalogId !== UI_COMPOSITION_CATALOG_ID
    ) {
      return {
        id: block.id,
        ...(block.revision !== undefined ? { revision: block.revision } : {}),
        kind: "text",
        text: block.surface.spec.fallbackText,
      };
    }

    try {
      const surface = uiSurfaceService.compileSurface(block.surface, proposal);
      return {
        id: block.id,
        ...(block.revision !== undefined ? { revision: block.revision } : {}),
        kind: "ui",
        surface,
        proposal,
      };
    } catch (error) {
      console.warn({
        event: "reply_block_surface_invalid",
        blockId: block.id,
        proposalId: block.proposalId,
        error:
          error instanceof Error ? error.message : "Invalid stored surface",
      });
      return {
        id: block.id,
        ...(block.revision !== undefined ? { revision: block.revision } : {}),
        kind: "text",
        text: block.surface.spec.fallbackText,
      };
    }
  }

  const isInteractive = block.surface.catalogId === UI_INTERACTIVE_CATALOG_ID;
  const isFormSurface =
    block.surface.catalogId === UI_INTERACTIVE_V2_CATALOG_ID;
  const isContextualSurface =
    block.surface.catalogId === UI_INTERACTIVE_V3_CATALOG_ID;
  if (
    !isUiCompositionEnabled() ||
    ((isInteractive || isFormSurface || isContextualSurface) &&
      !isUiInteractiveEnabled()) ||
    ((isFormSurface || isContextualSurface) && !isUiFormsEnabled())
  ) {
    return {
      id: block.id,
      ...(block.revision !== undefined ? { revision: block.revision } : {}),
      kind: "text",
      text: block.surface.spec.fallbackText,
    };
  }

  if (
    block.surface.catalogId === UI_INTERACTIVE_V3_CATALOG_ID &&
    !isUiContextualActionsEnabled()
  ) {
    const hasPersistedResolution =
      contextualResolutions !== undefined &&
      block.surface.actionBindings.some((binding) => {
        const res = contextualResolutions.get(binding.id);
        return res !== undefined && res.status !== "ready";
      });
    if (!hasPersistedResolution) {
      return {
        id: block.id,
        ...(block.revision !== undefined ? { revision: block.revision } : {}),
        kind: "text",
        text: block.surface.spec.fallbackText,
      };
    }
  }

  try {
    if (block.surface.catalogId === UI_INTERACTIVE_V3_CATALOG_ID) {
      const compiled = contextualUiService.compile(
        block.surface,
        contextualResolutions,
        { executionDisabled: !isUiContextualActionsEnabled() },
      );
      return {
        id: block.id,
        ...(block.revision !== undefined ? { revision: block.revision } : {}),
        kind: "ui",
        surface: compiled,
        actionBindings: toPublicContextualActionBindings(
          block.surface.actionBindings,
        ),
      };
    }
    if (block.surface.catalogId === UI_WORKSPACE_CATALOG_ID)
      return {
        id: block.id,
        ...(block.revision !== undefined ? { revision: block.revision } : {}),
        kind: "ui",
        surface: workspaceUiService.compile(block.surface),
      };
    if (block.surface.catalogId === UI_INTERACTIVE_V2_CATALOG_ID) {
      const compiled = formUiService.compile(block.surface);
      return {
        id: block.id,
        ...(block.revision !== undefined ? { revision: block.revision } : {}),
        kind: "ui",
        surface: compiled,
        actionBindings: block.surface.actionBindings,
      };
    }
    if (block.surface.catalogId === UI_INTERACTIVE_CATALOG_ID) {
      const surface = interactiveUiService.compile(block.surface);
      return {
        id: block.id,
        ...(block.revision !== undefined ? { revision: block.revision } : {}),
        kind: "ui",
        surface,
        actionBindings: block.surface.actionBindings,
      };
    }
    const surface = uiSurfaceService.compileSurface(block.surface);
    return {
      id: block.id,
      ...(block.revision !== undefined ? { revision: block.revision } : {}),
      kind: "ui",
      surface,
    };
  } catch (error) {
    console.warn({
      event: "reply_block_surface_invalid",
      blockId: block.id,
      error: error instanceof Error ? error.message : "Invalid stored surface",
    });
    return {
      id: block.id,
      ...(block.revision !== undefined ? { revision: block.revision } : {}),
      kind: "text",
      text: block.surface.spec.fallbackText,
    };
  }
}

export function projectReply(
  reply: StoredReply,
  proposals: ReadonlyMap<string, ProposalView>,
  contextualResolutions?: ReadonlyMap<string, ContextualActionResolution>,
): PublicReply {
  const validated = parseStoredReply(reply);
  const publicBlocks = validated.blocks.map((block) =>
    presentReplyBlock(block, proposals, contextualResolutions),
  );
  return parsePublicReply({ version: 1, blocks: publicBlocks });
}

export function findReplySurface(
  turn: Pick<ChatTurn, "reply" | "uiSurface">,
  surfaceId: string,
): StoredUiSurface | undefined {
  if (turn.reply !== undefined && turn.reply !== null) {
    let parsed: StoredReply;
    try {
      parsed = parseStoredReply(turn.reply);
    } catch {
      // Malformed canonical reply must never fall through to legacy uiSurface.
      return undefined;
    }
    for (const block of parsed.blocks) {
      if (block.kind === "ui" && block.surface.surfaceId === surfaceId) {
        return block.surface;
      }
    }
    return undefined;
  }

  if (turn.uiSurface && turn.uiSurface.surfaceId === surfaceId) {
    return turn.uiSurface;
  }
  return undefined;
}

export type ReplyTurnPresentation = {
  reply?: PublicReply;
  surface?: UiSurfaceEnvelope;
  actionBindings?: PublicAnyActionBinding[];
  proposal?: ProposalView;
  a2ui?: ProposalEnvelope["a2ui"];
  text: string;
  companionText?: string;
};

export function terminalReplyNotification(
  turn: Pick<
    ChatTurn,
    "_id" | "conversationId" | "requestId" | "mode" | "terminalReason"
  > & {
    status: "completed" | "failed" | "cancelled" | "timed_out" | "interrupted";
  },
  reply: PublicReply,
): {
  status: "completed" | "failed" | "cancelled" | "timed_out" | "interrupted";
  terminalReason?: string;
  result: PublicChatResult;
  resultRef: TerminalResultRef;
} {
  const summary = concatenateReplyFallbackText(reply, 2048);
  const safeReason = sanitizeTerminalReason(turn.terminalReason);
  return {
    status: turn.status,
    ...(safeReason ? { terminalReason: safeReason } : {}),
    result: {
      turnId: turn._id,
      conversationId: turn.conversationId,
      requestId: turn.requestId,
      status: turn.status,
      mode: turn.mode ?? "auto",
      data: summary,
      response: summary,
      ...(safeReason ? { terminalReason: safeReason } : {}),
    },
    resultRef: {
      turnId: turn._id,
      replyVersion: 1,
    },
  };
}

export const replyPresentationService = {
  forTurn(
    turn: Pick<
      ChatTurn,
      "_id" | "response" | "uiSurface" | "proposalId" | "messages" | "reply"
    >,
    proposalsById: ReadonlyMap<string, ProposalView>,
    contextualResolutions?: ReadonlyMap<string, ContextualActionResolution>,
  ): ReplyTurnPresentation {
    if (turn.reply !== undefined && turn.reply !== null) {
      try {
        const stored = parseStoredReply(turn.reply);
        const publicReply = projectReply(
          stored,
          proposalsById,
          contextualResolutions,
        );
        return {
          reply: publicReply,
          text: concatenateReplyFallbackText(publicReply),
        };
      } catch (error) {
        console.warn({
          event: "stored_reply_invalid",
          turnId: turn._id,
          error:
            error instanceof Error ? error.message : "Invalid stored reply",
        });
        return {
          text: truncateUtf8(
            turn.response || "",
            REPLY_LIMITS.MAX_AGGREGATE_TEXT_BYTES,
          ),
        };
      }
    }

    const legacyProposal = turn.proposalId
      ? proposalsById.get(turn.proposalId)
      : undefined;
    return uiPresentationService.forTurn(
      turn,
      legacyProposal,
      contextualResolutions,
    );
  },
};

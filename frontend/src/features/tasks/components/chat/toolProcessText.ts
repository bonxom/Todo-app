import type { TFunction } from "i18next";
import type { ToolProgress } from "@/shared/types/chatStream";
import type { ConversationMessage } from "@/shared/types/domain";

export type IncompleteTurnStatus =
  "failed" | "cancelled" | "timed_out" | "interrupted";

export function isIncompleteTurnStatus(
  status?: ConversationMessage["turnStatus"] | string | null,
): status is IncompleteTurnStatus {
  return (
    status === "failed" ||
    status === "cancelled" ||
    status === "timed_out" ||
    status === "interrupted"
  );
}

const SAFE_TERMINAL_REASON_KEYS = new Set([
  "deadline_exceeded",
  "process_shutdown",
  "process_restarted",
  "user_cancelled",
  "provider_timeout",
  "provider_error",
  "response_invalid",
  "empty_response",
  "stream_unsupported",
  "output_limit_exceeded",
  "context_length_exceeded",
  "config_missing",
  "unknown_error",
]);

export function resolveTerminalReasonText(
  status: IncompleteTurnStatus,
  terminalReason: string | undefined,
  t: TFunction<"agent">,
): string {
  const normalized =
    terminalReason && SAFE_TERMINAL_REASON_KEYS.has(terminalReason)
      ? terminalReason
      : status === "timed_out"
        ? "deadline_exceeded"
        : status === "interrupted"
          ? "process_shutdown"
          : status === "cancelled"
            ? "user_cancelled"
            : "unknown_error";
  return t(`turnOutcomeReason.${normalized}`, {
    defaultValue: t("turnOutcomeReason.unknown_error"),
  });
}

const KNOWN_TOOL_KEY_MAP: Record<string, string> = {
  orbit_list_tasks: "orbit_list_tasks",
  orbit_get_task: "orbit_get_task",
  orbit_create_task: "orbit_create_task",
  orbit_update_task: "orbit_update_task",
  orbit_delete_task: "orbit_delete_task",
  orbit_list_categories: "orbit_list_categories",
  orbit_list_projects: "orbit_list_projects",
  orbit_get_me: "orbit_get_me",
  orbit_web_search: "orbit_web_search",
  propose_tasks: "propose_tasks",
  present_ui: "present_ui",
  analyze_image: "analyze_image",
  read_attachment: "read_attachment",
  search_attachment: "search_attachment",
  load_skill: "skill",
  read_skill_document: "skill",
  list_skills: "skill",
  read_skill: "skill",
  grill_user: "grill_user",
  gmail_search_messages: "gmail_search_messages",
  gmail_get_message: "gmail_get_message",
  gmail_get_thread: "gmail_get_thread",
  outlook_search_messages: "outlook_search_messages",
  outlook_get_message: "outlook_get_message",
  outlook_get_thread: "outlook_get_thread",
  teams_list_chats: "teams_list_chats",
  teams_get_chat_messages: "teams_get_chat_messages",
  teams_list_channels: "teams_list_channels",
  teams_get_channel_messages: "teams_get_channel_messages",
};

export interface FormattedToolStep {
  primary: string;
  detail?: string;
}

export function formatToolProcessStep(
  tool: ToolProgress,
  t: TFunction<"agent">,
): FormattedToolStep {
  const toolKey = tool.toolName
    ? (KNOWN_TOOL_KEY_MAP[tool.toolName] ?? "default")
    : undefined;

  if (toolKey) {
    if (tool.status === "started") {
      return {
        primary: t(`toolSteps.${toolKey}.running`, {
          defaultValue: t("toolSteps.default.running"),
        }),
      };
    }
    if (tool.status === "succeeded") {
      return {
        primary: t(`toolSteps.${toolKey}.succeeded`, {
          defaultValue: t("toolSteps.default.succeeded"),
        }),
      };
    }
    if (tool.status === "failed") {
      return {
        primary: t(`toolSteps.${toolKey}.failed`, {
          defaultValue: t("toolSteps.default.failed"),
        }),
      };
    }
    return {
      primary: t("toolSteps.default.unknown"),
    };
  }

  return {
    primary: tool.label || t("processingTask"),
    ...(tool.summary ? { detail: tool.summary } : {}),
  };
}

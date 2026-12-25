import type { AgentInteraction } from "../types/IAgent.js";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import type { ProposalResolution } from "../../a2ui/index.js";
import { isExternalConnectorTool } from "../../integrations/index.js";

const COMPACTED_EXTERNAL_SUMMARY =
  "External content omitted from prior turn history; re-read if needed.";

function externalSourceForTool(tool: string): string {
  const prefixed = /^ext_([a-z0-9]+)__/.exec(tool);
  if (prefixed) return prefixed[1];
  const [source] = tool.split("_");
  return source || "external";
}

export function findProposalToolCall(messages: ChatCompletionMessageParam[]) {
  const proposalCalls = new Set(
    messages.flatMap((message) =>
      message.role === "assistant"
        ? (message.tool_calls ?? [])
            .filter(
              (call) =>
                call.type === "function" &&
                call.function.name === "propose_tasks",
            )
            .map((call) => call.id)
        : [],
    ),
  );
  const proposed = [...messages]
    .reverse()
    .find(
      (message) =>
        message.role === "tool" &&
        proposalCalls.has(message.tool_call_id) &&
        typeof message.content === "string" &&
        message.content.startsWith('{"status":"proposed",'),
    );
  return proposed?.role === "tool" ? proposed.tool_call_id : undefined;
}

export function resolveProposalTool(
  messages: ChatCompletionMessageParam[],
  { proposalId, status, createdTasks, toolCallId }: ProposalResolution,
): ChatCompletionMessageParam[] {
  return messages.map((message) =>
    message.role === "tool" && message.tool_call_id === toolCallId
      ? {
          ...message,
          content: JSON.stringify({ status, proposalId, createdTasks }),
        }
      : message,
  );
}

export function pendingCalls(messages: ChatCompletionMessageParam[]) {
  const answered = new Set(
    messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id),
  );
  return messages
    .flatMap((m) => (m.role === "assistant" ? (m.tool_calls ?? []) : []))
    .filter((c) => !answered.has(c.id));
}
export function completeMenuMessages(
  messages: ChatCompletionMessageParam[],
  interaction: AgentInteraction,
): ChatCompletionMessageParam[] {
  return [
    ...messages,
    ...pendingCalls(messages).map((call) => ({
      role: "tool" as const,
      tool_call_id: call.id,
      content: JSON.stringify(
        call.id === interaction.toolCallId
          ? {
              status: "question_displayed",
              executed: false,
              question: interaction.question,
              options: interaction.options,
              allowCustomAnswer: interaction.allowCustomAnswer,
            }
          : {
              status: "skipped",
              executed: false,
              reason: "This turn ended with a question for the user.",
            },
      ),
    })),
    { role: "assistant", content: interaction.question },
  ];
}

// Preserve complete turn boundaries and valid assistant/tool pairs. An interrupted
// tool call is explicitly uncertain; memory must never imply it can safely repeat.
export function prepareHistory(
  turns: Array<{
    messages: ChatCompletionMessageParam[];
    status?: string;
    response?: string;
  }>,
  preserveNewest = false,
) {
  const history: ChatCompletionMessageParam[] = [];
  let size = 0;
  for (const turn of turns) {
    // newest first
    if (turn.status === "awaiting_user") continue;
    const loaderCallIds = new Set<string>();
    const externalCallMeta = new Map<string, string>();
    for (const message of turn.messages) {
      if (message.role === "assistant" && message.tool_calls) {
        for (const call of message.tool_calls) {
          if (
            call.type === "function" &&
            (call.function.name === "load_skill" ||
              call.function.name === "read_skill_document" ||
              call.function.name === "read_skill")
          ) {
            loaderCallIds.add(call.id);
          }
          if (
            call.type === "function" &&
            isExternalConnectorTool(call.function.name)
          ) {
            externalCallMeta.set(call.id, call.function.name);
          }
        }
      }
    }
    const messages = turn.messages.map((message) => {
      if (message.role === "tool") {
        const externalTool = externalCallMeta.get(message.tool_call_id);
        if (externalTool) {
          return {
            ...message,
            content: JSON.stringify({
              compacted: true,
              source: externalSourceForTool(externalTool),
              tool: externalTool,
              summary: COMPACTED_EXTERNAL_SUMMARY,
            }),
          };
        }
      }
      if (
        message.role === "tool" &&
        loaderCallIds.has(message.tool_call_id) &&
        typeof message.content === "string"
      ) {
        try {
          const parsed = JSON.parse(message.content);
          if (
            parsed &&
            typeof parsed === "object" &&
            !parsed.isError &&
            parsed.executed !== false
          ) {
            if (parsed.skillId && parsed.document && parsed.version) {
              return {
                ...message,
                content: JSON.stringify({
                  skillId: parsed.skillId,
                  document: parsed.document,
                  version: parsed.version,
                  previouslyLoaded: true,
                  validForCurrentTurn: false,
                }),
              };
            }
            if (parsed.id && parsed.name && parsed.version) {
              return {
                ...message,
                content: JSON.stringify({
                  id: parsed.id,
                  name: parsed.name,
                  version: parsed.version,
                  previouslyLoaded: true,
                  validForCurrentTurn: false,
                }),
              };
            }
          }
        } catch {
          // not JSON, keep unchanged
        }
      }
      return message;
    });
    const results = new Set(
      messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id),
    );
    for (const message of turn.messages) {
      if (message.role === "assistant" && message.tool_calls) {
        for (const call of message.tool_calls) {
          if (!results.has(call.id))
            messages.push({
              role: "tool",
              tool_call_id: call.id,
              content:
                "Execution outcome unknown due to interruption. Read current data before acting; do not automatically repeat this write.",
            });
        }
      }
    }
    if (
      ["failed", "cancelled", "timed_out", "interrupted"].includes(
        turn.status ?? "",
      ) &&
      turn.response
    ) {
      messages.push({ role: "assistant", content: turn.response });
    }
    const length = JSON.stringify(messages).length;
    if (size + length > 60000 && !(preserveNewest && size === 0)) break;
    history.unshift(...messages);
    size += length;
  }
  return history;
}

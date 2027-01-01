import type { AgentInteraction } from "../types/IAgent.js";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import type { ProposalResolution } from "../../a2ui/index.js";
import { isExternalConnectorTool } from "../../integrations/index.js";
import type { FailureCode } from "../../attachments/index.js";
import { summarizeHistoryTurn } from "./historySummary.js";
import { compactHistoryTools } from "./historyToolReceipts.js";
import {
  estimateRequestTokens,
  estimateTextTokens,
  stage,
} from "./contextTokens.js";

const COMPACTED_EXTERNAL_SUMMARY =
  "External content omitted from prior turn history; re-read if needed.";
const COMPACTED_DOCUMENT_SUMMARY =
  "Document content omitted from prior turn history; re-read if needed.";

type DocumentToolName = "read_attachment" | "search_attachment";
type SafeCursor = { unit: number; offset: number };
type SafeDocumentArgs = {
  attachmentId?: string;
  start?: number;
  end?: number;
  cursor?: SafeCursor;
};

const DOCUMENT_FAILURE_CODES: Record<FailureCode, true> = {
  TOOL_NOT_ALLOWED: true,
  INVALID_TOOL_ARGUMENTS: true,
  ATTACHMENT_RANGE_INVALID: true,
  ATTACHMENT_NOT_FOUND: true,
  UNSUPPORTED_ATTACHMENT: true,
  ATTACHMENT_UNAVAILABLE: true,
  ATTACHMENT_PARSE_FAILED: true,
  PDF_PASSWORD_REQUIRED: true,
  NO_EXTRACTABLE_TEXT: true,
  ATTACHMENT_LIMIT_EXCEEDED: true,
  ATTACHMENT_BUDGET_EXHAUSTED: true,
  ATTACHMENT_TIMEOUT: true,
  TURN_BUDGET_EXHAUSTED: true,
};
const DOCUMENT_RECEIPT_STATUSES: Record<string, true> = {
  succeeded: true,
  failed: true,
};

function isDocumentTool(tool: string): tool is DocumentToolName {
  return tool === "read_attachment" || tool === "search_attachment";
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isDocumentUnit(value: unknown): value is "line" | "record" | "page" {
  return value === "line" || value === "record" || value === "page";
}

function compactCursor(
  value: unknown,
  search: boolean,
): SafeCursor | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const cursor = value as Record<string, unknown>;
  if (!isPositiveSafeInteger(cursor.unit)) return undefined;
  if (!isNonNegativeSafeInteger(cursor.offset)) return undefined;
  if (search && cursor.offset !== 0) return undefined;
  return { unit: cursor.unit, offset: cursor.offset };
}

function compactDocumentArgs(
  tool: DocumentToolName,
  raw: string,
): SafeDocumentArgs {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {};
  }
  const value = parsed as Record<string, unknown>;
  const args: SafeDocumentArgs = {};
  if (isUuid(value.attachmentId)) args.attachmentId = value.attachmentId;
  if (tool === "read_attachment") {
    if (isPositiveSafeInteger(value.start)) args.start = value.start;
    if (isPositiveSafeInteger(value.end)) args.end = value.end;
  }
  const cursor = compactCursor(value.cursor, tool === "search_attachment");
  if (cursor) args.cursor = cursor;
  return args;
}

function parseObject(content: unknown): Record<string, unknown> | undefined {
  if (typeof content !== "string") return undefined;
  try {
    const parsed: unknown = JSON.parse(content);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function compactDocumentReceipt(
  tool: DocumentToolName,
  args: SafeDocumentArgs,
  content: unknown,
) {
  const parsed = parseObject(content);
  const attachmentId =
    parsed && isUuid(parsed.attachmentId)
      ? parsed.attachmentId
      : args.attachmentId;
  const status: "succeeded" | "failed" =
    parsed?.compacted === true &&
    typeof parsed.status === "string" &&
    Object.hasOwn(DOCUMENT_RECEIPT_STATUSES, parsed.status)
      ? (parsed.status as "succeeded" | "failed")
      : parsed?.ok === true
        ? "succeeded"
        : "failed";
  const receipt: Record<string, unknown> = {
    compacted: true,
    tool,
  };
  if (attachmentId) receipt.attachmentId = attachmentId;
  receipt.status = status;
  if (parsed && isDocumentUnit(parsed.unit)) receipt.unit = parsed.unit;
  const start =
    parsed && isPositiveSafeInteger(parsed.start) ? parsed.start : args.start;
  if (start !== undefined) receipt.start = start;
  const end =
    parsed && isPositiveSafeInteger(parsed.end) ? parsed.end : args.end;
  if (end !== undefined) receipt.end = end;
  const cursor =
    compactCursor(parsed?.cursor, tool === "search_attachment") ?? args.cursor;
  if (cursor) receipt.cursor = cursor;
  if (
    status === "failed" &&
    parsed &&
    typeof parsed.code === "string" &&
    Object.hasOwn(DOCUMENT_FAILURE_CODES, parsed.code)
  ) {
    receipt.code = parsed.code;
  }
  receipt.summary = COMPACTED_DOCUMENT_SUMMARY;
  return receipt;
}

// Keep only allowlisted search/read identifiers and positions, then replace
// document tool results with safe receipts before history replay or cutoff.
export function compactDocumentMessages(
  messages: ChatCompletionMessageParam[],
): ChatCompletionMessageParam[] {
  const documentCalls = new Map<
    string,
    { name: DocumentToolName; args: SafeDocumentArgs }
  >();
  for (const message of messages) {
    if (message.role !== "assistant" || !message.tool_calls) continue;
    for (const call of message.tool_calls) {
      if (call.type !== "function" || !isDocumentTool(call.function.name)) {
        continue;
      }
      documentCalls.set(call.id, {
        name: call.function.name,
        args: compactDocumentArgs(call.function.name, call.function.arguments),
      });
    }
  }
  if (documentCalls.size === 0) return messages;
  return messages.map((message) => {
    if (message.role === "assistant" && message.tool_calls) {
      let changed = false;
      const tool_calls = message.tool_calls.map((call) => {
        if (call.type !== "function" || !isDocumentTool(call.function.name)) {
          return call;
        }
        const documentCall = documentCalls.get(call.id);
        if (!documentCall || documentCall.name !== call.function.name) {
          return call;
        }
        const argumentsJson = JSON.stringify(documentCall.args);
        if (argumentsJson === call.function.arguments) return call;
        changed = true;
        return {
          ...call,
          function: { ...call.function, arguments: argumentsJson },
        };
      });
      return changed ? { ...message, tool_calls } : message;
    }
    if (message.role === "tool") {
      const documentCall = documentCalls.get(message.tool_call_id);
      if (!documentCall) return message;
      const content = JSON.stringify(
        compactDocumentReceipt(
          documentCall.name,
          documentCall.args,
          message.content,
        ),
      );
      return content === message.content ? message : { ...message, content };
    }
    return message;
  });
}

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

export type HistoryMetrics = {
  inputTurns: number;
  includedTurns: number;
  summarizedTurns: number;
  droppedTurns: number;
  inputChars: number;
  outputChars: number;
  truncatedAssistantMessages: number;
  estimatedHistoryTokens: number;
  hasPersistedSummary: number;
};

const FAILURE_STATUSES: Record<string, true> = {
  failed: true,
  cancelled: true,
  timed_out: true,
  interrupted: true,
};
const UNKNOWN_OUTCOME =
  "Execution outcome unknown due to interruption. Read current data before acting; do not automatically repeat this write.";
const OMISSION_MARKER =
  "\n\n[... nội dung ở giữa đã được cắt bớt để tiết kiệm ngữ cảnh ...]\n\n";
const TRIM_HEAD_BYTES = 700;
const TRIM_TAIL_BYTES = 3_500;
const TRIM_TOKEN_THRESHOLD = 1_500;

export type HistoryTurn = {
  messages: ChatCompletionMessageParam[];
  status?: string;
  response?: string;
  userInput?: string;
  inputChars?: number;
};

export type PreparedTurn = {
  sequence: number;
  messages: ChatCompletionMessageParam[];
  preserved: boolean;
  estimatedTokens: number;
  status?: string;
  inputChars?: number;
};

function historyChars(messages: ChatCompletionMessageParam[]): number {
  try {
    return JSON.stringify(messages).length;
  } catch {
    return JSON.stringify([]).length;
  }
}

// Retain valid results immediately after their assistant batch in stored order,
// dropping orphan/duplicate results and recording uncertainty directly after a
// batch for calls without a stored result.
function pairToolMessages(
  messages: ChatCompletionMessageParam[],
): ChatCompletionMessageParam[] {
  const paired: ChatCompletionMessageParam[] = [];
  const seenCalls = new Set<string>();
  let pending: Set<string> | undefined;
  const flush = () => {
    if (!pending) return;
    for (const id of pending) {
      paired.push({
        role: "tool",
        tool_call_id: id,
        content: UNKNOWN_OUTCOME,
      });
    }
    pending = undefined;
  };
  for (const message of messages) {
    if (message.role === "tool") {
      if (typeof message.content !== "string") continue;
      const id = message.tool_call_id;
      if (typeof id !== "string" || !pending?.delete(id)) continue;
      paired.push(message);
      continue;
    }
    flush();
    if (message.role !== "assistant" || !message.tool_calls?.length) {
      paired.push(message);
      continue;
    }
    const calls = new Set<string>();
    const toolCalls = message.tool_calls.filter((call) => {
      if (typeof call.id !== "string" || call.id.length === 0) return false;
      if (calls.has(call.id) || seenCalls.has(call.id)) return false;
      calls.add(call.id);
      return true;
    });
    for (const id of calls) seenCalls.add(id);
    if (toolCalls.length === 0) {
      if (message.content !== undefined && message.content !== null) {
        paired.push({ role: "assistant", content: message.content });
      }
      continue;
    }
    paired.push(
      toolCalls.length === message.tool_calls.length
        ? message
        : { ...message, tool_calls: toolCalls },
    );
    pending = calls;
  }
  flush();
  return paired;
}

function nonEmptyText(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function hasVisibleText(content: unknown): boolean {
  if (nonEmptyText(content)) return true;
  return (
    Array.isArray(content) &&
    content.some(
      (part) =>
        part !== null &&
        typeof part === "object" &&
        (part as { type?: unknown }).type === "text" &&
        nonEmptyText((part as { text?: unknown }).text),
    )
  );
}

function hasMeaningfulText(
  messages: ChatCompletionMessageParam[],
  turn: HistoryTurn,
): boolean {
  if (nonEmptyText(turn.userInput) || nonEmptyText(turn.response)) return true;
  return messages.some((message) => {
    if (message.role === "user") return hasVisibleText(message.content);
    if (message.role !== "assistant" || message.tool_calls?.length) {
      return false;
    }
    return hasVisibleText(message.content);
  });
}

function hasHistoryToolTrace(messages: ChatCompletionMessageParam[]): boolean {
  return messages.some(
    (message) =>
      message.role === "tool" ||
      (message.role === "assistant" && (message.tool_calls?.length ?? 0) > 0),
  );
}

function omitAssistantReasoning(
  message: ChatCompletionMessageParam,
): ChatCompletionMessageParam {
  if (message.role !== "assistant" || !("reasoning_content" in message)) {
    return message;
  }
  const { reasoning_content: _reasoning, ...rest } = message;
  return rest;
}

function sanitizeHistoryTurn(turn: HistoryTurn): ChatCompletionMessageParam[] {
  const source = compactDocumentMessages(turn.messages).map(
    omitAssistantReasoning,
  );
  const loaderCallIds = new Set<string>();
  const externalCallMeta = new Map<string, string>();
  for (const message of source) {
    if (message.role !== "assistant" || !message.tool_calls) continue;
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
  const messages = source.map((message) => {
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
  const paired = pairToolMessages(messages);
  if (
    FAILURE_STATUSES[turn.status ?? ""] &&
    turn.response &&
    !paired.some(
      (message) =>
        message.role === "assistant" &&
        !message.tool_calls?.length &&
        message.content === turn.response,
    )
  ) {
    paired.push({ role: "assistant", content: turn.response });
  }
  return compactHistoryTools(paired);
}

export function trimAssistant(text: string): string {
  if (estimateTextTokens(text) <= TRIM_TOKEN_THRESHOLD) return text;
  const codePoints = Array.from(text);
  let head = "";
  let headBytes = 0;
  for (const character of codePoints) {
    const bytes = Buffer.byteLength(character, "utf8");
    if (headBytes + bytes > TRIM_HEAD_BYTES) break;
    head += character;
    headBytes += bytes;
  }
  let tail = "";
  let tailBytes = 0;
  for (let index = codePoints.length - 1; index >= 0; index--) {
    const character = codePoints[index];
    const bytes = Buffer.byteLength(character, "utf8");
    if (tailBytes + bytes > TRIM_TAIL_BYTES) break;
    tail = character + tail;
    tailBytes += bytes;
  }
  return head + OMISSION_MARKER + tail;
}

function trimAssistantMessagesWithCount(
  messages: ChatCompletionMessageParam[],
): { messages: ChatCompletionMessageParam[]; truncated: number } {
  let truncated = 0;
  const trimmed = messages.map((message) => {
    if (message.role !== "assistant") return message;
    if (typeof message.content === "string") {
      const next = trimAssistant(message.content);
      if (next === message.content) return message;
      truncated += 1;
      return { ...message, content: next };
    }
    if (!Array.isArray(message.content)) return message;
    let changed = false;
    const content = message.content.map((part) => {
      if (!part || typeof part !== "object") return part;
      if (!("type" in part) || part.type !== "text") return part;
      if (!("text" in part) || typeof part.text !== "string") return part;
      const next = trimAssistant(part.text);
      if (next === part.text) return part;
      changed = true;
      return { ...part, text: next };
    });
    if (!changed) return message;
    truncated += 1;
    return { ...message, content };
  });
  return { messages: trimmed, truncated };
}

export function trimAssistantMessages(
  messages: ChatCompletionMessageParam[],
): ChatCompletionMessageParam[] {
  return trimAssistantMessagesWithCount(messages).messages;
}

export function prepareContextTurn(
  turn: HistoryTurn & { sequence: number },
  preserved = false,
): PreparedTurn {
  const base = {
    sequence: turn.sequence,
    preserved,
    status: turn.status,
    inputChars:
      typeof turn.inputChars === "number"
        ? turn.inputChars
        : historyChars(turn.messages),
  };
  if (turn.status === "awaiting_user" && !preserved) {
    return { ...base, messages: [], estimatedTokens: 0 };
  }
  const messages = sanitizeHistoryTurn(turn);
  const meaningful = hasMeaningfulText(messages, turn);
  if (
    messages.length === 0 ||
    (!meaningful && !hasHistoryToolTrace(messages))
  ) {
    return { ...base, messages: [], estimatedTokens: 0 };
  }
  return {
    ...base,
    messages,
    estimatedTokens: estimateTextTokens(JSON.stringify(messages)),
  };
}

type PreparedHistoryEntry = {
  turn: HistoryTurn;
  messages: ChatCompletionMessageParam[];
  meaningful: boolean;
  keepable: boolean;
  eligible: boolean;
  preserved: boolean;
};

// Preserve complete turn boundaries and valid assistant/tool pairs. An interrupted
// tool call is explicitly uncertain; memory must never imply it can safely repeat.
export function prepareHistory(
  turns: HistoryTurn[],
  preserveNewest = false,
  onMetrics?: (metrics: HistoryMetrics) => void,
  options?: { input?: number },
): ChatCompletionMessageParam[] {
  let inputChars = 0;
  if (onMetrics) {
    for (const turn of turns) inputChars += historyChars(turn.messages);
  }
  let eligibleTurns = 0;
  const entries: PreparedHistoryEntry[] = turns.map((turn) => {
    if (turn.status === "awaiting_user") {
      return {
        turn,
        messages: [],
        meaningful: false,
        keepable: false,
        eligible: false,
        preserved: false,
      };
    }
    eligibleTurns += 1;
    const preserved = preserveNewest && eligibleTurns === 1;
    const prepared = prepareContextTurn(
      { ...turn, sequence: eligibleTurns },
      preserved,
    );
    const messages = prepared.messages;
    return {
      turn,
      messages,
      meaningful: hasMeaningfulText(messages, turn),
      keepable: messages.length > 0,
      eligible: true,
      preserved,
    };
  });
  const fullMessages = entries
    .filter((entry) => entry.keepable)
    .map((entry) => entry.messages)
    .reverse()
    .flat();
  const inputBudget =
    typeof options?.input === "number" && Number.isFinite(options.input)
      ? options.input
      : Number.POSITIVE_INFINITY;
  const currentStage = Number.isFinite(inputBudget)
    ? stage(estimateRequestTokens(fullMessages, []), inputBudget, 0.75)
    : "full";

  let history: ChatCompletionMessageParam[];
  let summarizedTurns = 0;
  let truncatedAssistantMessages = 0;
  let includedTurns: number;

  if (currentStage === "full") {
    const kept = entries.filter((entry) => entry.keepable);
    includedTurns = kept.length;
    history = kept
      .map((entry) => entry.messages)
      .reverse()
      .flat();
  } else if (currentStage === "trim") {
    const kept: ChatCompletionMessageParam[][] = [];
    for (const entry of entries) {
      if (!entry.eligible || !entry.keepable) continue;
      const recent = kept.length < 4;
      if (entry.preserved || recent) {
        kept.push(entry.messages);
        continue;
      }
      const trimmed = trimAssistantMessagesWithCount(entry.messages);
      truncatedAssistantMessages += trimmed.truncated;
      kept.push(trimmed.messages);
    }
    includedTurns = kept.length;
    history = kept.reverse().flat();
  } else {
    // Temporary extractive fallback under fold/emergency pressure. Persistent
    // structured memory is handled by the context controller.
    const kept: ChatCompletionMessageParam[][] = [];
    const combinedTokens = (candidate: ChatCompletionMessageParam[]) =>
      estimateRequestTokens([...kept.flat(), ...candidate], []);
    let firstMeaningfulKept = false;
    for (const entry of entries) {
      if (!entry.eligible || !entry.keepable) continue;
      const messages = entry.messages;
      const firstMeaningful = entry.meaningful && !firstMeaningfulKept;
      const fitsFull =
        messages.length > 0 && combinedTokens(messages) <= inputBudget;
      if (entry.preserved) {
        kept.push(messages);
        if (entry.meaningful) firstMeaningfulKept = true;
        continue;
      }
      if (!entry.meaningful) {
        if (fitsFull) kept.push(messages);
        continue;
      }
      if (fitsFull) {
        kept.push(messages);
        firstMeaningfulKept = true;
        continue;
      }
      const summary = summarizeHistoryTurn({
        messages,
        userInput: entry.turn.userInput,
        response: entry.turn.response,
        status: entry.turn.status,
      });
      const canSummarize = firstMeaningful
        ? summary.length > 0
        : summary.length === 2;
      if (!canSummarize) continue;
      kept.push(summary);
      summarizedTurns += 1;
      firstMeaningfulKept = true;
    }
    includedTurns = kept.length;
    history = kept.reverse().flat();
  }

  const serializedHistory = JSON.stringify(history);
  const metrics: HistoryMetrics = {
    inputTurns: turns.length,
    includedTurns,
    summarizedTurns,
    droppedTurns: Math.max(0, eligibleTurns - includedTurns),
    inputChars,
    outputChars: serializedHistory.length,
    truncatedAssistantMessages,
    estimatedHistoryTokens: estimateTextTokens(serializedHistory),
    hasPersistedSummary: 0,
  };
  if (onMetrics) onMetrics(metrics);
  return history;
}

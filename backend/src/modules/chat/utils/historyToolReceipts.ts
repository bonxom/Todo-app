import { isDeepStrictEqual } from "node:util";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";

const TASK_WRITE_TOOLS: Record<string, true> = {
  orbit_create_task: true,
  orbit_update_task: true,
  orbit_delete_task: true,
};
const WORKSPACE_TOOL = "orbit_apply_workspace";
const RESOURCE_WRITE_TOOLS: Record<string, { isDelete: boolean }> = {
  orbit_create_project: { isDelete: false },
  orbit_update_project: { isDelete: false },
  orbit_delete_project: { isDelete: true },
  orbit_create_category: { isDelete: false },
  orbit_update_category: { isDelete: false },
  orbit_delete_category: { isDelete: true },
};
const READ_TOOLS: Record<string, true> = {
  orbit_list_tasks: true,
  orbit_get_task: true,
  orbit_list_projects: true,
  orbit_list_categories: true,
  orbit_get_me: true,
};
const TASK_STATUSES = new Set([
  "pending",
  "in-progress",
  "completed",
  "given-up",
]);
const PROJECT_STATUSES = new Set(["active", "completed"]);
const WORKSPACE_ACTIONS: Record<string, true> = {
  "task.create": true,
  "task.update": true,
  "task.delete": true,
  "project.create": true,
  "project.update": true,
  "project.delete": true,
  "category.create": true,
  "category.update": true,
  "category.delete": true,
};
const FAILURE_CODES: Record<string, true> = {
  ACCESS_DENIED: true,
  ALREADY_COMPLETED: true,
  CANNOT_BE_COMPLETED: true,
  CANNOT_FINISH: true,
  CANNOT_GIVE_UP: true,
  CANNOT_START: true,
  CATEGORY_NOT_FOUND: true,
  CONFLICT: true,
  FORBIDDEN: true,
  IDEMPOTENCY_CONFLICT: true,
  INTERNAL_ERROR: true,
  INVALID_ARGUMENT: true,
  INVALID_REFERENCE: true,
  INVALID_TOOL_ARGUMENTS: true,
  NAME_EXISTED: true,
  NO_FIELDS_TO_UPDATE: true,
  NOT_FOUND: true,
  PROJECT_NOT_FOUND: true,
  STATUS_INVALID: true,
  TASK_VERSION_CONFLICT: true,
  TOOL_NOT_ALLOWED: true,
  UNCATEGORIZED_CATEGORY_IMMUTABLE: true,
  VERSION_CONFLICT: true,
  WRITE_FORBIDDEN: true,
};
const PROFILE_ROLES: Record<string, true> = { USER: true, ADMIN: true };
const RESOURCE_ID = /^[a-fA-F0-9]{24}$/;
const MAX_COMPARE_DEPTH = 64;
const INTERRUPTION_PREFIX = "Execution outcome unknown due to interruption";
const MAX_LIST_ITEMS = 20;
const MAX_LABEL_CHARS = 120;

type Parsed = Record<string, unknown>;
type PayloadInspection = {
  failed: boolean;
  invalid: boolean;
  codes: string[];
};

function isManagedTool(tool: string): boolean {
  return (
    Object.hasOwn(TASK_WRITE_TOOLS, tool) ||
    Object.hasOwn(RESOURCE_WRITE_TOOLS, tool) ||
    Object.hasOwn(READ_TOOLS, tool) ||
    tool === WORKSPACE_TOOL
  );
}

function record(value: unknown): Parsed | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Parsed)
    : undefined;
}

function parseObject(content: unknown): Parsed | undefined {
  if (typeof content !== "string") return undefined;
  try {
    return record(JSON.parse(content));
  } catch {
    return undefined;
  }
}

function text(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.length > 0
    ? value.slice(0, max)
    : undefined;
}

function resourceId(value: unknown): string | undefined {
  return typeof value === "string" && RESOURCE_ID.test(value)
    ? value
    : undefined;
}

function inspectPayload(parsed: Parsed): PayloadInspection {
  let failed = false;
  let invalid = false;
  const codes: string[] = [];
  const inspect = (current: Parsed): void => {
    const flag = (value: unknown, failureValue: boolean): void => {
      if (value === undefined) return;
      if (value === failureValue) failed = true;
      else if (typeof value !== "boolean") invalid = true;
    };
    flag(current.isError, true);
    flag(current.executed, false);
    flag(current.ok, false);
    if (
      current.error !== undefined &&
      current.error !== null &&
      current.error !== false &&
      current.error !== ""
    ) {
      failed = true;
    }
    for (const value of [current.code, record(current.error)?.code]) {
      if (typeof value === "string" && Object.hasOwn(FAILURE_CODES, value)) {
        codes.push(value);
      }
    }
  };
  inspect(parsed);
  const structured = record(parsed.structuredContent);
  if (structured) inspect(structured);
  // Normal MCP successes mirror structuredContent in content text; only
  // explicit MCP errors need their nested error text inspected.
  if (parsed.isError === true && Array.isArray(parsed.content)) {
    for (const item of parsed.content) {
      const content = record(item);
      if (content?.type !== "text") continue;
      const nested = parseObject(content.text);
      if (nested) inspect(nested);
    }
  }
  return { failed, invalid, codes };
}

function failureReceipt(tool: string, inspection: PayloadInspection): Parsed {
  const receipt: Parsed = { compacted: true, tool, status: "failed" };
  const code = inspection.codes[0];
  if (code) receipt.code = code;
  return receipt;
}

function unknownReceipt(tool: string): Parsed {
  return { compacted: true, tool, status: "unknown" };
}

function compactTask(parsed: Parsed): Parsed | undefined {
  const structured = record(parsed.structuredContent);
  const task = record(structured?.task);
  const taskId = resourceId(task?.id);
  const title = text(task?.title, MAX_LABEL_CHARS);
  const status = text(task?.status, MAX_LABEL_CHARS);
  if (!taskId || !title || !status || !TASK_STATUSES.has(status)) return;
  return { id: taskId, title, status };
}

function taskWriteReceipt(tool: string, parsed: Parsed): Parsed {
  const deleted = record(parsed.structuredContent)?.deleted;
  if (tool === "orbit_delete_task") {
    if (deleted !== true) return unknownReceipt(tool);
  } else {
    if (deleted === true || parsed.deleted === true) {
      return unknownReceipt(tool);
    }
    if (
      (deleted !== undefined && typeof deleted !== "boolean") ||
      (parsed.deleted !== undefined && typeof parsed.deleted !== "boolean")
    ) {
      return unknownReceipt(tool);
    }
  }
  const task = compactTask(parsed);
  if (!task) return unknownReceipt(tool);
  return {
    compacted: true,
    tool,
    status: "succeeded",
    structuredContent: {
      task,
      ...(tool === "orbit_delete_task" ? { deleted: true } : {}),
    },
  };
}

function resourceWriteReceipt(tool: string, parsed: Parsed): Parsed {
  const rule = RESOURCE_WRITE_TOOLS[tool];
  if (!rule) return unknownReceipt(tool);
  const structured = record(parsed.structuredContent);
  if (!structured) return unknownReceipt(tool);
  for (const value of [parsed, structured]) {
    if (value.status !== undefined && value.status !== "succeeded") {
      return unknownReceipt(tool);
    }
    if (value.outcome !== undefined && value.outcome !== "succeeded") {
      return unknownReceipt(tool);
    }
    if (value.executed !== undefined && value.executed !== true) {
      return unknownReceipt(tool);
    }
  }
  const resource = record(structured.resource);
  const id = resourceId(resource?.id);
  if (!id) return unknownReceipt(tool);
  const deleted = structured.deleted;
  const topDeleted = parsed.deleted;
  if (
    (deleted !== undefined && typeof deleted !== "boolean") ||
    (topDeleted !== undefined && typeof topDeleted !== "boolean") ||
    (deleted !== undefined &&
      topDeleted !== undefined &&
      deleted !== topDeleted)
  ) {
    return unknownReceipt(tool);
  }
  if (rule.isDelete) {
    if (deleted !== true) return unknownReceipt(tool);
  } else if (deleted === true || topDeleted === true) {
    return unknownReceipt(tool);
  }
  return {
    compacted: true,
    tool,
    status: "succeeded",
    structuredContent: {
      resource: { id },
      ...(rule.isDelete ? { deleted: true } : {}),
    },
  };
}

function compactResource(value: unknown): Parsed | undefined {
  const resource = record(value);
  const compactId = resourceId(resource?.id);
  if (!resource || !compactId) return;
  const compact: Parsed = { id: compactId };
  const title = text(resource.title, MAX_LABEL_CHARS);
  if (title) compact.title = title;
  const name = text(resource.name, MAX_LABEL_CHARS);
  if (name) compact.name = name;
  const status = text(resource.status, MAX_LABEL_CHARS);
  if (status && (TASK_STATUSES.has(status) || PROJECT_STATUSES.has(status))) {
    compact.status = status;
  }
  return compact;
}

function compactWorkspaceStep(value: unknown): Parsed | undefined {
  const step = record(value);
  if (!step) return;
  const inspection = inspectPayload(step);
  if (inspection.failed || inspection.invalid) return;
  const key = text(step.key, MAX_LABEL_CHARS);
  const action = text(step.action, MAX_LABEL_CHARS);
  if (!key || !action || !Object.hasOwn(WORKSPACE_ACTIONS, action)) return;
  const deleted = step.deleted;
  if (deleted !== undefined && typeof deleted !== "boolean") return;
  if (action.endsWith(".delete") !== (deleted === true)) return;
  const resource = compactResource(step.resource);
  if (!resource) return;
  return {
    key,
    action,
    resource,
    ...(deleted === true ? { deleted: true } : {}),
  };
}

function workspaceReceipt(tool: string, parsed: Parsed): Parsed {
  const structured = record(parsed.structuredContent);
  const outcome = structured?.outcome;
  if (
    !structured ||
    (outcome !== "succeeded" && outcome !== "partial") ||
    !Array.isArray(structured.results) ||
    structured.results.length > MAX_LIST_ITEMS ||
    (outcome === "succeeded" && structured.results.length === 0)
  ) {
    return unknownReceipt(tool);
  }
  const results: Parsed[] = [];
  for (const value of structured.results) {
    const step = compactWorkspaceStep(value);
    if (!step) return unknownReceipt(tool);
    results.push(step);
  }
  let failed: Parsed | undefined;
  if (outcome === "partial") {
    const source = record(structured.failed);
    const key = text(source?.key, MAX_LABEL_CHARS);
    if (!source || !key) return unknownReceipt(tool);
    failed = { key };
    const code = text(source.code, MAX_LABEL_CHARS);
    if (code && Object.hasOwn(FAILURE_CODES, code)) failed.code = code;
  } else if (structured.failed !== undefined) {
    return unknownReceipt(tool);
  }
  return {
    compacted: true,
    tool,
    status: outcome,
    structuredContent: {
      outcome,
      results,
      ...(failed ? { failed } : {}),
    },
  };
}

function compactRead(tool: string, parsed: Parsed): Parsed | undefined {
  const structured = record(parsed.structuredContent);
  if (!structured) return;
  if (tool === "orbit_get_me") {
    const userId = resourceId(structured.id);
    if (!userId) return;
    const profile: Parsed = { id: userId };
    if (
      typeof structured.role === "string" &&
      Object.hasOwn(PROFILE_ROLES, structured.role)
    ) {
      profile.role = structured.role;
    }
    return { profile };
  }
  if (tool === "orbit_get_task") {
    const task = record(structured.task);
    const taskId = resourceId(task?.id);
    if (!taskId) return;
    const compact: Parsed = { id: taskId };
    const status = text(task?.status, MAX_LABEL_CHARS);
    if (status && TASK_STATUSES.has(status)) compact.status = status;
    return { task: compact };
  }
  if (!Array.isArray(structured.data)) return;
  const statuses =
    tool === "orbit_list_tasks"
      ? TASK_STATUSES
      : tool === "orbit_list_projects"
        ? PROJECT_STATUSES
        : undefined;
  const items: Parsed[] = [];
  for (const value of structured.data.slice(0, MAX_LIST_ITEMS)) {
    const item = record(value);
    const itemId = resourceId(item?.id);
    if (!item || !itemId) return;
    const compact: Parsed = { id: itemId };
    if (statuses) {
      const status = text(item.status, MAX_LABEL_CHARS);
      if (!status || !statuses.has(status)) return;
      compact.status = status;
    }
    items.push(compact);
  }
  return { items };
}

function readReceipt(
  tool: string,
  parsed: Parsed,
  seenReads: Map<string, Array<{ callId: string; parsed: Parsed }>>,
  callId: string,
): Parsed {
  const compact = compactRead(tool, parsed);
  if (!compact) return unknownReceipt(tool);
  const entries = seenReads.get(tool) ?? [];
  const comparable = isComparableParsed(parsed);
  const duplicate = comparable
    ? entries.find((entry) => isDeepStrictEqual(entry.parsed, parsed))
    : undefined;
  if (duplicate) {
    return {
      compacted: true,
      tool,
      status: "succeeded",
      duplicateOf: duplicate.callId,
    };
  }
  if (comparable) {
    entries.push({ callId, parsed });
    seenReads.set(tool, entries);
  }
  return { compacted: true, tool, status: "succeeded", ...compact };
}

function isComparableParsed(value: unknown): boolean {
  const stack: Array<{ value: unknown; depth: number }> = [{ value, depth: 0 }];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.depth > MAX_COMPARE_DEPTH) return false;
    if (Array.isArray(current.value)) {
      for (const item of current.value) {
        if (item !== null && typeof item === "object") {
          stack.push({ value: item, depth: current.depth + 1 });
        }
      }
      continue;
    }
    const currentRecord = record(current.value);
    if (!currentRecord) continue;
    for (const key of Object.keys(currentRecord)) {
      const child = currentRecord[key];
      if (child !== null && typeof child === "object") {
        stack.push({ value: child, depth: current.depth + 1 });
      }
    }
  }
  return true;
}

function receiptFor(
  content: unknown,
  tool: string,
  seenReads: Map<string, Array<{ callId: string; parsed: Parsed }>>,
  callId: string,
): Parsed {
  const parsed = parseObject(content);
  if (!parsed) return unknownReceipt(tool);
  const inspection = inspectPayload(parsed);
  if (inspection.failed) return failureReceipt(tool, inspection);
  if (inspection.invalid) return unknownReceipt(tool);
  if (Object.hasOwn(READ_TOOLS, tool)) {
    return readReceipt(tool, parsed, seenReads, callId);
  }
  if (Object.hasOwn(TASK_WRITE_TOOLS, tool)) {
    return taskWriteReceipt(tool, parsed);
  }
  if (Object.hasOwn(RESOURCE_WRITE_TOOLS, tool)) {
    return resourceWriteReceipt(tool, parsed);
  }
  return workspaceReceipt(tool, parsed);
}

// Replace bulky tool results with bounded, allowlisted receipts without touching
// call arguments, ordering, or non-Orbit tool families.
export function compactHistoryTools(
  messages: ChatCompletionMessageParam[],
): ChatCompletionMessageParam[] {
  const toolNames = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== "assistant" || !message.tool_calls) continue;
    for (const call of message.tool_calls) {
      if (call.type === "function" && isManagedTool(call.function.name)) {
        toolNames.set(call.id, call.function.name);
      }
    }
  }
  if (toolNames.size === 0) return messages;
  const seenReads = new Map<
    string,
    Array<{ callId: string; parsed: Parsed }>
  >();
  return messages.map((message) => {
    if (message.role !== "tool") return message;
    const tool = toolNames.get(message.tool_call_id);
    if (!tool) return message;
    if (
      typeof message.content === "string" &&
      message.content.startsWith(INTERRUPTION_PREFIX)
    ) {
      return message;
    }
    const receipt = receiptFor(
      message.content,
      tool,
      seenReads,
      message.tool_call_id,
    );
    const content = JSON.stringify(receipt);
    return content === message.content ? message : { ...message, content };
  });
}

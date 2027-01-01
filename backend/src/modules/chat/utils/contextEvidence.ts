import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import type {
  ActionReceipt,
  EntityReference,
} from "../conversations/models/conversation.model.js";

const OBJECT_ID = /^[a-fA-F0-9]{24}$/;
const UNKNOWN_PREFIX = "Execution outcome unknown due to interruption";

const TASK_WRITE_TOOLS = new Set([
  "orbit_create_task",
  "orbit_update_task",
  "orbit_delete_task",
]);
const PROJECT_WRITE_TOOLS = new Set([
  "orbit_create_project",
  "orbit_update_project",
  "orbit_delete_project",
]);
const CATEGORY_WRITE_TOOLS = new Set([
  "orbit_create_category",
  "orbit_update_category",
  "orbit_delete_category",
]);
const WORKSPACE_TOOL = "orbit_apply_workspace";

type Parsed = Record<string, unknown>;

export type EvidenceExtraction = {
  confirmed: ActionReceipt[];
  uncertain: ActionReceipt[];
  references: EntityReference[];
};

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

function isActionTool(tool: string): boolean {
  return (
    TASK_WRITE_TOOLS.has(tool) ||
    PROJECT_WRITE_TOOLS.has(tool) ||
    CATEGORY_WRITE_TOOLS.has(tool) ||
    tool === WORKSPACE_TOOL
  );
}

function validId(
  kind: EntityReference["kind"],
  value: unknown,
): string | undefined {
  if (typeof value !== "string") return undefined;
  if (kind === "task" || kind === "project" || kind === "category") {
    return OBJECT_ID.test(value) ? value : undefined;
  }
  return undefined;
}

function reference(
  kind: EntityReference["kind"],
  value: unknown,
): EntityReference | undefined {
  const id = validId(kind, value);
  return id ? { kind, id } : undefined;
}

function actionKind(action: unknown): EntityReference["kind"] | undefined {
  if (typeof action !== "string") return undefined;
  if (action.startsWith("task.")) return "task";
  if (action.startsWith("project.")) return "project";
  if (action.startsWith("category.")) return "category";
  return undefined;
}

function taskEntity(parsed: Parsed): EntityReference | undefined {
  const structured = record(parsed.structuredContent);
  return (
    reference("task", record(structured?.task)?.id) ??
    reference("task", record(structured?.resource)?.id) ??
    reference("task", record(parsed.task)?.id)
  );
}

function entityResource(
  tool: string,
  parsed: Parsed,
): EntityReference | undefined {
  const structured = record(parsed.structuredContent);
  const resource = record(structured?.resource) ?? record(parsed.resource);
  const id = resource?.id;
  if (TASK_WRITE_TOOLS.has(tool))
    return reference("task", record(structured?.task)?.id ?? id);
  if (PROJECT_WRITE_TOOLS.has(tool)) return reference("project", id);
  if (CATEGORY_WRITE_TOOLS.has(tool)) return reference("category", id);
  return undefined;
}

function workspacePayload(
  parsed: Parsed,
):
  | { outcome: "succeeded" | "partial"; entities: EntityReference[] }
  | undefined {
  const structured = record(parsed.structuredContent);
  if (!structured) return undefined;
  const outcome = structured.outcome;
  if (outcome !== "succeeded" && outcome !== "partial") return undefined;
  if (!Array.isArray(structured.results)) return undefined;
  if (structured.results.length > 20) return undefined;
  const entities: EntityReference[] = [];
  for (const value of structured.results) {
    const step = record(value);
    const kind = actionKind(step?.action);
    const entity = kind
      ? reference(kind, record(step?.resource)?.id)
      : undefined;
    if (!entity) return undefined;
    entities.push(entity);
  }
  return { outcome, entities };
}

/**
 * Derive trusted action receipts strictly from sanitized tool-call/result pairs.
 * Model prose never contributes entities, outcomes or references.
 */
export function extractTurnEvidence(
  sequence: number,
  messages: ChatCompletionMessageParam[],
): EvidenceExtraction {
  const toolNames = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== "assistant" || !message.tool_calls) continue;
    for (const call of message.tool_calls) {
      if (call.type !== "function") continue;
      if (isActionTool(call.function.name)) {
        toolNames.set(call.id, call.function.name);
      }
    }
  }
  const confirmed: ActionReceipt[] = [];
  const uncertain: ActionReceipt[] = [];
  const references: EntityReference[] = [];
  if (toolNames.size === 0) return { confirmed, uncertain, references };

  for (const message of messages) {
    if (message.role !== "tool") continue;
    const tool = toolNames.get(message.tool_call_id);
    if (!tool) continue;
    const raw = message.content;
    if (typeof raw !== "string" || raw.startsWith(UNKNOWN_PREFIX)) {
      uncertain.push({ sourceSequence: sequence, tool, outcome: "unknown" });
      continue;
    }
    const parsed = parseObject(raw);
    if (!parsed) {
      uncertain.push({ sourceSequence: sequence, tool, outcome: "unknown" });
      continue;
    }
    const compacted = parsed.compacted === true && parsed.tool === tool;
    const structured = record(parsed.structuredContent);
    const explicitError =
      parsed.isError === true ||
      (parsed.error !== undefined &&
        parsed.error !== null &&
        parsed.error !== false &&
        parsed.error !== "" &&
        (typeof parsed.error !== "object" ||
          record(parsed.error)?.code !== undefined));
    if (!compacted) {
      uncertain.push({
        sourceSequence: sequence,
        tool,
        outcome: explicitError ? "failed" : "unknown",
      });
      continue;
    }

    const status = parsed.status;
    if (status === "succeeded") {
      if (tool === WORKSPACE_TOOL) {
        const workspace = workspacePayload(parsed);
        if (!workspace || workspace.outcome !== "succeeded") {
          uncertain.push({
            sourceSequence: sequence,
            tool,
            outcome: "unknown",
          });
          continue;
        }
        for (const entity of workspace.entities) {
          confirmed.push({
            sourceSequence: sequence,
            tool,
            outcome: "succeeded",
            entity,
          });
          references.push(entity);
        }
        continue;
      }
      const entity =
        entityResource(tool, parsed) ??
        (TASK_WRITE_TOOLS.has(tool) ? taskEntity(parsed) : undefined);
      if (entity) {
        confirmed.push({
          sourceSequence: sequence,
          tool,
          outcome: "succeeded",
          entity,
        });
        references.push(entity);
      } else {
        uncertain.push({
          sourceSequence: sequence,
          tool,
          outcome: "unknown",
        });
      }
      continue;
    }
    if (status === "partial") {
      uncertain.push({ sourceSequence: sequence, tool, outcome: "partial" });
      continue;
    }
    if (status === "failed") {
      uncertain.push({ sourceSequence: sequence, tool, outcome: "failed" });
      continue;
    }
    if (structured?.outcome === "partial") {
      uncertain.push({ sourceSequence: sequence, tool, outcome: "partial" });
      continue;
    }
    uncertain.push({ sourceSequence: sequence, tool, outcome: "unknown" });
  }
  return { confirmed, uncertain, references };
}

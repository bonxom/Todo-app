import { z } from "zod";
import {
  workspaceBatchSchema,
  workspaceCommandSchema,
  type WorkspaceCommand,
} from "../validations/workspaceValidation.js";

const writeTools: Record<string, WorkspaceCommand["action"]> = {
  orbit_create_task: "task.create",
  orbit_update_task: "task.update",
  orbit_delete_task: "task.delete",
  orbit_create_project: "project.create",
  orbit_update_project: "project.update",
  orbit_delete_project: "project.delete",
  orbit_create_category: "category.create",
  orbit_update_category: "category.update",
  orbit_delete_category: "category.delete",
};
export const isWorkspaceWriteTool = (name: string): boolean =>
  name === "orbit_apply_workspace" || Object.hasOwn(writeTools, name);

export function workspaceCommandsForTool(
  name: string,
  raw: Record<string, unknown>,
  key: string,
): WorkspaceCommand[] {
  if (name === "orbit_apply_workspace")
    return workspaceBatchSchema.parse(raw).commands;
  const action = writeTools[name];
  if (!action) throw new Error("Unsupported workspace write");
  const { idempotencyKey: _key, ...args } = raw;
  let command: unknown;
  if (name.startsWith("orbit_") && name.endsWith("_task")) {
    const { taskId, changes, expectedUpdatedAt, ...data } = args;
    if (action === "task.create") command = { key, action, data };
    else if (action === "task.update") {
      z.strictObject({
        taskId: z.string(),
        changes: z.unknown(),
        expectedUpdatedAt: z.string().optional(),
      }).parse(args);
      command = {
        key,
        action,
        id: taskId,
        changes,
        ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
      };
    } else {
      z.strictObject({ taskId: z.string() }).parse(args);
      command = { key, action, id: taskId };
    }
  } else command = { ...args, key, action };
  return [workspaceCommandSchema.parse(command)];
}

export const presentWorkspaceActionsTool = {
  type: "function" as const,
  function: {
    name: "present_workspace_actions",
    description:
      "Present a compact editable change preview or contextual action controls for verified task/project/category commands. Performs no mutation. Use only when action controls are useful; ordinary read/search results belong in natural text or Markdown tables. Never create a search/filter form or fixed result grid. An explicit Apply click executes these bound commands directly in either mode.",
    parameters: z.toJSONSchema(
      z.strictObject({
        title: z.string().trim().min(1).max(120).optional(),
        commands: z.array(workspaceCommandSchema).min(1).max(20),
      }),
    ) as Record<string, unknown>,
  },
};

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpContext } from "../../context.js";
import {
  workspaceBatchSchema,
  type WorkspaceBatch,
} from "../../../validations/workspaceValidation.js";
import { workspaceCommandService } from "../../../services/workspaceCommandService.js";
import { TaskCommandError } from "../../../services/taskCommandService.js";
import { write, writeAnnotations } from "../shared/write.js";

export const workspaceResultSchema = z.strictObject({
  outcome: z.enum(["succeeded", "partial"]),
  results: z.array(
    z.strictObject({
      key: z.string(),
      action: z.string(),
      resource: z.record(z.string(), z.unknown()).optional(),
      deleted: z.boolean().optional(),
    }),
  ),
  failed: z
    .strictObject({ key: z.string(), code: z.string(), message: z.string() })
    .optional(),
});
export function executeWorkspace(input: WorkspaceBatch, context: McpContext) {
  if (context.user.role !== "USER" || !context.scopes?.includes("tasks:write"))
    throw new TaskCommandError(
      "FORBIDDEN",
      "This session does not have tasks:write permission.",
    );
  return workspaceCommandService.execute(input, context);
}
export function registerApplyWorkspaceTool(
  server: McpServer,
  context: McpContext,
) {
  server.registerTool(
    "orbit_apply_workspace",
    {
      title: "Apply Orbit workspace changes",
      description:
        "Execute up to 20 ordered task/project/category changes. Use $earlierKey only in typed ID fields. Stops on the first failed step and returns committed results. Retry the exact same batch and idempotencyKey to resume; never use a new key after an uncertain result.",
      inputSchema: workspaceBatchSchema,
      outputSchema: workspaceResultSchema,
      annotations: writeAnnotations,
    },
    (input) =>
      write(context, "update", async () =>
        workspaceResultSchema.parse(await executeWorkspace(input, context)),
      ),
  );
}

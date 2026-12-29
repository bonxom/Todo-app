import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { isActivePersonalAccount, type McpContext } from "./context.js";
import {
  registerGetMeTool,
  registerListTasksTool,
  registerGetTaskTool,
  registerListProjectsTool,
  registerListCategoriesTool,
  registerCreateTaskTool,
  registerUpdateTaskTool,
  registerDeleteTaskTool,
  registerWebSearchTool,
  registerGetProjectTool,
  registerGetCategoryTool,
  registerProjectWriteTools,
  registerCategoryWriteTools,
  registerApplyWorkspaceTool,
} from "./tools/index.js";
import type { McpBudget } from "./budget.js";
export function registerOrbitTools(
  server: McpServer,
  context: McpContext,
  options?: { budget?: McpBudget },
): void {
  registerGetMeTool(server, context);
  registerListTasksTool(server, context);
  registerGetTaskTool(server, context);
  registerListProjectsTool(server, context);
  registerListCategoriesTool(server, context);
  registerGetProjectTool(server, context);
  registerGetCategoryTool(server, context);
  registerWebSearchTool(server, options);
  if (
    isActivePersonalAccount(context.user) &&
    context.scopes?.includes("tasks:write")
  ) {
    registerCreateTaskTool(server, context);
    registerUpdateTaskTool(server, context);
    registerDeleteTaskTool(server, context);
    registerProjectWriteTools(server, context);
    registerCategoryWriteTools(server, context);
    registerApplyWorkspaceTool(server, context);
  }
}

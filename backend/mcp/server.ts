import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpContext } from "./context.js";
import { registerOrbitTools } from "./tools.js";
import type { SkillRegistry } from "../src/modules/skills/index.js";
import { registerSkillResources } from "./resources/skills.js";
import type { AgentBudget } from "../src/modules/chat/index.js";

export function createOrbitMcpServer(
  context: McpContext,
  registry?: SkillRegistry,
  options?: { budget?: AgentBudget },
): McpServer {
  const server = new McpServer({ name: "orbit-mcp-server", version: "0.1.0" });
  registerOrbitTools(server, context, options);
  if (registry) registerSkillResources(server, registry);
  return server;
}

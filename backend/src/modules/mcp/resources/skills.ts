import { createHash } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SkillError, type SkillRegistry } from "../../skills/index.js";

/** Resources share registry content, never an agent session or its permissions. */
export function registerSkillResources(
  server: McpServer,
  registry: SkillRegistry,
): void {
  for (const document of registry.documents()) {
    server.registerResource(
      `${document.skillId}/${document.document}`,
      document.uri,
      {
        mimeType: "text/markdown",
        description: `${document.skillId}: ${document.document}`,
      },
      async () => ({
        contents: [
          {
            uri: document.uri,
            mimeType: "text/markdown",
            text: document.text,
            _meta: {
              "orbit/skillVersion": document.version,
              "orbit/contentHash": createHash("sha256")
                .update(document.text, "utf8")
                .digest("hex"),
            },
          },
        ],
      }),
    );
  }
}

/** Public MCP keeps only the explicitly approved legacy/system resource surface. */
export const PUBLIC_SKILL_RESOURCE_IDS = Object.freeze([
  "conversation",
  "orbit-workspace",
  "ui-composition",
]);

export function filterPublicSkillRegistry(
  registry: SkillRegistry,
): SkillRegistry {
  if (process.env.SYSTEM_SKILLS_CATALOG_ENABLED !== "true") return registry;
  const allowed = new Set<string>(PUBLIC_SKILL_RESOURCE_IDS);
  return {
    list: () => registry.list().filter((skill) => allowed.has(skill.id)),
    read: (skillId, document) => {
      if (!allowed.has(skillId)) {
        throw new SkillError(
          "SKILL_NOT_FOUND",
          `Unknown public skill resource: ${skillId}`,
        );
      }
      return registry.read(skillId, document);
    },
    documents: () =>
      registry.documents().filter((doc) => allowed.has(doc.skillId)),
  };
}

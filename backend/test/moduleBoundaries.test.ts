import { ESLint } from "eslint";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const backendRoot = path.resolve(import.meta.dirname, "..");

// eslint-plugin-boundaries resolves every import to a path on disk before
// classifying it; a target that does not exist on disk is silently skipped.
// The scratch files below give each synthetic import a real on-disk target.
// Files may already exist as real modules migrate in (Tasks 3-10): pre-existing
// files are never overwritten and never removed by afterAll.
const scratchFiles: Array<[string, string]> = [
  ["src/modules/users/index.ts", "export {};\n"],
  ["src/modules/tasks/index.ts", "export {};\n"],
  ["src/modules/tasks/task.repository.ts", "export {};\n"],
  ["src/modules/stats/stat.service.ts", "export {};\n"],
  ["src/modules/projects/project.service.ts", "export {};\n"],
  ["src/modules/chat/index.ts", "export {};\n"],
  ["src/modules/chat/chat.service.ts", "export {};\n"],
  ["src/modules/integrations/index.ts", "export {};\n"],
  ["src/modules/usage/index.ts", "export {};\n"],
];

const created: string[] = [];

beforeAll(() => {
  for (const [rel, content] of scratchFiles) {
    const abs = path.join(backendRoot, rel);
    if (fs.existsSync(abs)) continue;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    created.push(abs);
  }
});

afterAll(() => {
  for (const abs of created) {
    fs.rmSync(abs, { force: true });
    let dir = path.dirname(abs);
    while (dir.startsWith(path.join(backendRoot, "src", "modules"))) {
      try {
        fs.rmdirSync(dir);
      } catch {
        break;
      }
      dir = path.dirname(dir);
    }
  }
});

async function lintSnippet(code: string, relativePath: string) {
  const eslint = new ESLint({ cwd: backendRoot });
  const results = await eslint.lintText(code, {
    filePath: path.join(backendRoot, relativePath),
  });
  return results.flatMap((result) => result.messages);
}

describe("backend module boundaries (ESLint)", () => {
  it("keeps the usage ledger behind the shared write port", async () => {
    const messages = await lintSnippet(
      `import { usageWriter } from "../../modules/usage/index.js";\nexport const x = usageWriter;\n`,
      "src/shared/libs/badUsage.ts",
    );
    expect(messages.some((m) => m.ruleId === "boundaries/element-types")).toBe(
      true,
    );
  });
  it("blocks deep cross-module imports into internal files", async () => {
    const messages = await lintSnippet(
      `import { taskRepository } from "../tasks/task.repository.js";\nexport const x = taskRepository;\n`,
      "src/modules/stats/stat.service.ts",
    );
    expect(
      messages.some(
        (m) => m.ruleId === "boundaries/entry-point" && m.severity === 2,
      ),
    ).toBe(true);
  });

  it("allows cross-module imports through index.js in allowed DAG direction", async () => {
    const messages = await lintSnippet(
      `import { getUserSummary } from "../users/index.js";\nexport const x = getUserSummary;\n`,
      "src/modules/auth/auth.service.ts",
    );
    expect(
      messages.filter((m) => m.ruleId?.startsWith("boundaries/")),
    ).toHaveLength(0);
  });

  it("blocks shared/ from importing any module", async () => {
    const messages = await lintSnippet(
      `import { userRouter } from "../../modules/users/index.js";\nexport const x = userRouter;\n`,
      "src/shared/utils/badHelper.ts",
    );
    expect(
      messages.some(
        (m) => m.ruleId === "boundaries/element-types" && m.severity === 2,
      ),
    ).toBe(true);
  });

  it("blocks reverse DAG imports (projects -> tasks, a2ui -> chat)", async () => {
    const projToTask = await lintSnippet(
      `import { taskService } from "../tasks/index.js";\nexport const x = taskService;\n`,
      "src/modules/projects/project.service.ts",
    );
    expect(
      projToTask.some(
        (m) => m.ruleId === "boundaries/element-types" && m.severity === 2,
      ),
    ).toBe(true);

    const a2uiToChat = await lintSnippet(
      `import { chatRunService } from "../../chat/index.js";\nexport const x = chatRunService;\n`,
      "src/modules/a2ui/services/uiActionService.ts",
    );
    expect(
      a2uiToChat.some(
        (m) => m.ruleId === "boundaries/element-types" && m.severity === 2,
      ),
    ).toBe(true);
  });

  it("blocks integrations (L4) from deep-importing chat internal files", async () => {
    const messages = await lintSnippet(
      `import { chatService } from "../../chat/chat.service.js";\nexport const x = chatService;\n`,
      "src/modules/integrations/services/foo.ts",
    );
    expect(
      messages.some(
        (m) => m.ruleId === "boundaries/entry-point" && m.severity === 2,
      ),
    ).toBe(true);
  });

  it("allows chat -> integrations/index.js", async () => {
    const messages = await lintSnippet(
      `import { integrationsIndex } from "../integrations/index.js";\nexport const x = integrationsIndex;\n`,
      "src/modules/chat/agent/services/foo.ts",
    );
    expect(
      messages.filter((m) => m.ruleId?.startsWith("boundaries/")),
    ).toHaveLength(0);
  });

  it("blocks integrations (L4) from importing mcp", async () => {
    const messages = await lintSnippet(
      `import { mcpIndex } from "../../mcp/index.js";\nexport const x = mcpIndex;\n`,
      "src/modules/integrations/services/foo.ts",
    );
    expect(
      messages.some(
        (m) => m.ruleId === "boundaries/element-types" && m.severity === 2,
      ),
    ).toBe(true);
  });
});

import { ESLint } from "eslint";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const backendRoot = path.resolve(import.meta.dirname, "..");

// eslint-plugin-boundaries resolves every import to a path on disk before
// classifying it; a target that does not exist on disk is silently skipped.
// The scratch tree below gives each synthetic import a real on-disk target,
// then is removed after the suite.
const scratchFiles: Array<[string, string]> = [
  ["src/modules/users/index.ts", "export {};\n"],
  ["src/modules/tasks/index.ts", "export {};\n"],
  ["src/modules/tasks/task.repository.ts", "export {};\n"],
  ["src/modules/stats/stat.service.ts", "export {};\n"],
  ["src/modules/projects/project.service.ts", "export {};\n"],
  ["src/modules/chat/index.ts", "export {};\n"],
];

beforeAll(() => {
  for (const [rel, content] of scratchFiles) {
    fs.mkdirSync(path.join(backendRoot, path.dirname(rel)), {
      recursive: true,
    });
    fs.writeFileSync(path.join(backendRoot, rel), content);
  }
});

afterAll(() => {
  for (const [rel] of scratchFiles) {
    fs.rmSync(path.join(backendRoot, rel), { force: true });
  }
  fs.rmSync(path.join(backendRoot, "src/modules"), {
    recursive: true,
    force: true,
  });
});

async function lintSnippet(code: string, relativePath: string) {
  const eslint = new ESLint({ cwd: backendRoot });
  const results = await eslint.lintText(code, {
    filePath: path.join(backendRoot, relativePath),
  });
  return results.flatMap((result) => result.messages);
}

describe("backend module boundaries (ESLint)", () => {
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
});

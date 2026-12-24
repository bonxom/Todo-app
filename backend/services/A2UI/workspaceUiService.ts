import { randomUUID } from "node:crypto";
import type { IUserDocument } from "../../src/modules/users/index.js";
import type { UiSurfaceEnvelope } from "../../types/A2UI/IUiSurface.js";
import { toTaskDto } from "../../utils/taskDto.js";
import { toProjectDto } from "../../mcp/mapper/projectMapper.js";
import { toCategoryDto } from "../../mcp/mapper/categoryMapper.js";
import { categoryService } from "../../src/modules/categories/index.js";
import { projectService } from "../../src/modules/projects/index.js";
import { taskService } from "../taskService.js";
import { workspaceBatchSchema } from "../../validations/workspaceValidation.js";
import {
  storedWorkspaceSurfaceSchema,
  UI_WORKSPACE_CATALOG_ID,
  workspaceInputSchema,
  type StoredWorkspaceSurface,
} from "../../validations/A2UI/workspaceUiValidation.js";

export const workspaceUiService = {
  async prepare(
    raw: unknown,
    user: IUserDocument,
    surfaceId: string = randomUUID(),
  ): Promise<StoredWorkspaceSurface> {
    const input = workspaceInputSchema.parse(raw);
    const [projects, categories] = await Promise.all([
      projectService.getAll(user),
      categoryService.getAll(user),
    ]);
    const targets: Record<string, string> = {};
    let rows: Record<string, string | number | boolean | null>[] = [];
    if (input.resource === "tasks") {
      const page = await taskService.getAll(user, {
        pageNo: 1,
        pageSize: 10,
        ...input.query,
      });
      rows = page.data.map(toTaskDto);
    } else if (input.resource === "projects") {
      rows = projects
        .map(toProjectDto)
        .filter(
          (p) =>
            !input.query?.search ||
            p.name.toLowerCase().includes(input.query.search.toLowerCase()),
        )
        .slice(0, 50);
    } else if (input.resource === "categories") {
      rows = categories
        .map(toCategoryDto)
        .filter(
          (c) =>
            !input.query?.search ||
            c.name.toLowerCase().includes(input.query.search.toLowerCase()),
        )
        .slice(0, 50);
    } else if ("commands" in input) {
      // The command parser checks references/order. Preview preparation never mutates.
      workspaceBatchSchema.parse({
        idempotencyKey: `preview_${surfaceId}`,
        commands: input.commands,
      });
      const earlierTaskMutations = new Set<string>();
      for (const command of input.commands) {
        if ("id" in command && !command.id.startsWith("$")) {
          const target = command.action.startsWith("task.")
            ? await taskService.getReadableById(command.id, user)
            : command.action.startsWith("project.")
              ? await projectService.getById(command.id, user)
              : await categoryService.getById(command.id, user);
          targets[command.key] = String(
            "title" in target
              ? target.title
              : "name" in target
                ? target.name
                : command.id,
          );
          if (
            command.action === "task.update" &&
            !earlierTaskMutations.has(command.id.toLowerCase()) &&
            !command.expectedUpdatedAt &&
            "updatedAt" in target &&
            target.updatedAt
          ) {
            command.expectedUpdatedAt = new Date(
              target.updatedAt as Date,
            ).toISOString();
          }
          if (command.action.startsWith("task."))
            earlierTaskMutations.add(command.id.toLowerCase());
        }
        const values =
          "data" in command
            ? command.data
            : "changes" in command
              ? command.changes
              : {};
        if (
          "projectId" in values &&
          typeof values.projectId === "string" &&
          !values.projectId.startsWith("$")
        )
          await projectService.getById(values.projectId, user);
        if (
          "categoryId" in values &&
          typeof values.categoryId === "string" &&
          !values.categoryId.startsWith("$")
        )
          await categoryService.getById(values.categoryId, user);
      }
    }
    const title =
      input.title ??
      {
        tasks: "Tasks",
        projects: "Projects",
        categories: "Categories",
        changes: "Review changes",
      }[input.resource];
    return storedWorkspaceSurfaceSchema.parse({
      catalogId: UI_WORKSPACE_CATALOG_ID,
      surfaceId,
      spec: {
        fallbackText: title,
        components: [],
        displayData: {},
        ...("query" in input && input.query ? { query: input.query } : {}),
        workspace: {
          resource: input.resource,
          title,
          rows,
          projects: projects
            .slice(0, 1000)
            .map((p) => ({ id: String(p._id), name: String(p.name) })),
          categories: categories
            .slice(0, 1000)
            .map((c) => ({ id: String(c._id), name: c.name })),
          ...(input.resource === "changes"
            ? { commands: input.commands, targets }
            : {}),
          state: "ready",
        },
      },
    });
  },
  compile(raw: StoredWorkspaceSurface): UiSurfaceEnvelope {
    const stored = storedWorkspaceSurfaceSchema.parse(raw);
    return {
      text: stored.spec.fallbackText,
      a2ui: {
        protocolVersion: "v0.9",
        catalogId: UI_WORKSPACE_CATALOG_ID,
        surfaceId: stored.surfaceId,
        messages: [
          {
            version: "v0.9",
            createSurface: {
              surfaceId: stored.surfaceId,
              catalogId: UI_WORKSPACE_CATALOG_ID,
            },
          },
          {
            version: "v0.9",
            updateComponents: {
              surfaceId: stored.surfaceId,
              components: [
                { id: "root", component: "Column", children: [], gap: "sm" },
              ],
            },
          },
          {
            version: "v0.9",
            updateDataModel: {
              surfaceId: stored.surfaceId,
              path: "/",
              value: { workspace: stored.spec.workspace },
            },
          },
        ],
      },
    };
  },
};

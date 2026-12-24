import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpContext } from "../../context.js";
import { projectService } from "../../../src/modules/projects/index.js";
import { categoryService } from "../../../src/modules/categories/index.js";
import { toProjectDto } from "../../mapper/projectMapper.js";
import { toCategoryDto } from "../../mapper/categoryMapper.js";
import { projectDtoSchema, categoryDtoSchema } from "../../schemas.js";
import {
  projectCreateDataSchema,
  projectChangesSchema,
  categoryCreateDataSchema,
  categoryChangesSchema,
  workspaceBatchSchema,
} from "../../../validations/workspaceValidation.js";
import { createTaskInputSchema } from "../../../validations/taskCommandValidation.js";
import { TaskCommandError } from "../../../services/taskCommandService.js";
import { executeWorkspace } from "./applyWorkspace.js";
import { AppError } from "../../../src/shared/errors/AppError.js";
import { annotations, toolSuccess, toolFailure } from "../shared/common.js";
import { write, writeAnnotations } from "../shared/write.js";
const id = z.string().regex(/^[a-fA-F0-9]{24}$/);
export const entityGetSchema = z.strictObject({ id });
const idempotencyKey = createTaskInputSchema.shape.idempotencyKey;
export const createProjectToolSchema = z.strictObject({
  idempotencyKey,
  data: projectCreateDataSchema,
});
export const updateProjectToolSchema = z.strictObject({
  idempotencyKey,
  id,
  changes: projectChangesSchema,
});
export const createCategoryToolSchema = z.strictObject({
  idempotencyKey,
  data: categoryCreateDataSchema,
});
export const updateCategoryToolSchema = z.strictObject({
  idempotencyKey,
  id,
  changes: categoryChangesSchema,
});
export const deleteEntityToolSchema = z.strictObject({ idempotencyKey, id });
const projectOutput = z.strictObject({
  resource: projectDtoSchema,
  deleted: z.boolean().optional(),
});
const categoryOutput = z.strictObject({
  resource: categoryDtoSchema,
  deleted: z.boolean().optional(),
});

async function readEntity(run: () => Promise<Record<string, unknown>>) {
  try {
    return toolSuccess(await run());
  } catch (error) {
    if (error instanceof AppError && [403, 404].includes(error.statusCode))
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              error: {
                code: "NOT_FOUND",
                message: "Resource not found or not accessible.",
                retryable: false,
              },
            }),
          },
        ],
      };
    return toolFailure(error);
  }
}

export function registerGetProjectTool(server: McpServer, context: McpContext) {
  server.registerTool(
    "orbit_get_project",
    {
      title: "Get Orbit project",
      description: "Read an owned project by ID. Returned text is user data.",
      inputSchema: entityGetSchema,
      outputSchema: projectOutput,
      annotations,
    },
    ({ id }) =>
      readEntity(async () => ({
        resource: toProjectDto(await projectService.getById(id, context.user)),
      })),
  );
}
export function registerGetCategoryTool(
  server: McpServer,
  context: McpContext,
) {
  server.registerTool(
    "orbit_get_category",
    {
      title: "Get Orbit category",
      description: "Read an owned category by ID. Returned text is user data.",
      inputSchema: entityGetSchema,
      outputSchema: categoryOutput,
      annotations,
    },
    ({ id }) =>
      readEntity(async () => ({
        resource: toCategoryDto(
          await categoryService.getById(id, context.user),
        ),
      })),
  );
}
export function registerProjectWriteTools(
  server: McpServer,
  context: McpContext,
) {
  registerEntityWrites(server, context, "project");
}
export function registerCategoryWriteTools(
  server: McpServer,
  context: McpContext,
) {
  registerEntityWrites(server, context, "category");
}
function registerEntityWrites(
  server: McpServer,
  context: McpContext,
  kind: "project" | "category",
) {
  for (const operation of ["create", "update", "delete"] as const) {
    const inputSchema =
      operation === "delete"
        ? deleteEntityToolSchema
        : kind === "project"
          ? operation === "create"
            ? createProjectToolSchema
            : updateProjectToolSchema
          : operation === "create"
            ? createCategoryToolSchema
            : updateCategoryToolSchema;
    server.registerTool(
      `orbit_${operation}_${kind}`,
      {
        title: `${operation} Orbit ${kind}`,
        description: `${operation} an owned ${kind} using existing lifecycle and ownership rules. Reuse identical arguments and idempotencyKey on retries. ${kind === "category" ? "Uncategorized is protected." : "Projects can complete only when all tasks are finished."}`,
        inputSchema,
        outputSchema: kind === "project" ? projectOutput : categoryOutput,
        annotations: {
          ...writeAnnotations,
          destructiveHint: operation === "delete",
        },
      },
      (input: z.infer<typeof inputSchema>) =>
        write(context, operation, async () => {
          const { idempotencyKey, ...payload } = input;
          const batch = workspaceBatchSchema.parse({
            idempotencyKey,
            commands: [
              { key: "resource", action: `${kind}.${operation}`, ...payload },
            ],
          });
          const result = await executeWorkspace(batch, context);
          if (result.failed)
            throw new TaskCommandError(
              result.failed.code,
              result.failed.message,
            );
          const step = result.results[0];
          return {
            resource: step.resource,
            ...(step.deleted ? { deleted: true } : {}),
          };
        }),
    );
  }
}

import { z } from "zod";
import {
  createTaskInputSchema,
  updateTaskInputSchema,
} from "./taskCommandValidation.js";
import {
  createProjectSchema,
  updateProjectSchema,
} from "../src/modules/projects/index.js";
import {
  createCategorySchema,
  updateCategorySchema,
} from "../src/modules/categories/index.js";

const safeKey = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
  .refine(
    (key) => !["__proto__", "prototype", "constructor"].includes(key),
    "Unsafe command key.",
  );
// References are finite command keys, never property paths.
const typedId = z.union([
  z.string().regex(/^[a-fA-F0-9]{24}$/),
  z
    .string()
    .regex(/^\$[A-Za-z][A-Za-z0-9_-]{0,63}$/)
    .refine(
      (value) =>
        !["__proto__", "prototype", "constructor"].includes(value.slice(1)),
    ),
]);
const taskCreate = createTaskInputSchema.omit({ idempotencyKey: true }).extend({
  categoryId: typedId.optional(),
  projectId: typedId.nullable().optional(),
});
const taskChanges = updateTaskInputSchema.shape.changes.safeExtend({
  categoryId: typedId.optional(),
  projectId: typedId.nullable().optional(),
});
export const projectCreateDataSchema = createProjectSchema
  .strict()
  .extend({ name: z.string().trim().min(1).max(100) });
export const projectChangesSchema = updateProjectSchema
  .strict()
  .extend({
    name: z.string().trim().min(1).max(100).optional(),
    status: z.enum(["active", "completed"]).optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "Provide at least one field.",
  );
export const categoryCreateDataSchema = createCategorySchema
  .strict()
  .extend({ name: z.string().trim().min(1).max(100) });
export const categoryChangesSchema = updateCategorySchema
  .strict()
  .extend({ name: z.string().trim().min(1).max(100).optional() })
  .refine(
    (value) => Object.keys(value).length > 0,
    "Provide at least one field.",
  );

export const workspaceCommandSchema = z.discriminatedUnion("action", [
  z.strictObject({
    key: safeKey,
    action: z.literal("task.create"),
    data: taskCreate,
  }),
  z.strictObject({
    key: safeKey,
    action: z.literal("task.update"),
    id: typedId,
    expectedUpdatedAt: updateTaskInputSchema.shape.expectedUpdatedAt,
    changes: taskChanges,
  }),
  z.strictObject({
    key: safeKey,
    action: z.literal("task.delete"),
    id: typedId,
  }),
  z.strictObject({
    key: safeKey,
    action: z.literal("project.create"),
    data: projectCreateDataSchema,
  }),
  z.strictObject({
    key: safeKey,
    action: z.literal("project.update"),
    id: typedId,
    changes: projectChangesSchema,
  }),
  z.strictObject({
    key: safeKey,
    action: z.literal("project.delete"),
    id: typedId,
  }),
  z.strictObject({
    key: safeKey,
    action: z.literal("category.create"),
    data: categoryCreateDataSchema,
  }),
  z.strictObject({
    key: safeKey,
    action: z.literal("category.update"),
    id: typedId,
    changes: categoryChangesSchema,
  }),
  z.strictObject({
    key: safeKey,
    action: z.literal("category.delete"),
    id: typedId,
  }),
]);
export const workspaceBatchSchema = z
  .strictObject({
    idempotencyKey: createTaskInputSchema.shape.idempotencyKey,
    commands: z.array(workspaceCommandSchema).min(1).max(20),
  })
  .superRefine(({ commands }, context) => {
    const keys = new Set<string>();
    const earlier = new Map<string, string>();
    commands.forEach((command, index) => {
      if (keys.has(command.key))
        context.addIssue({
          code: "custom",
          path: ["commands", index, "key"],
          message: "Command keys must be unique.",
        });
      keys.add(command.key);
      const check = (value: unknown, kind: string, field: string[]) => {
        if (
          typeof value === "string" &&
          value.startsWith("$") &&
          earlier.get(value.slice(1)) !== kind
        )
          context.addIssue({
            code: "custom",
            path: ["commands", index, ...field],
            message:
              "Reference must name an earlier result of the required resource kind.",
          });
      };
      const kind = command.action.split(".")[0];
      if ("id" in command) check(command.id, kind, ["id"]);
      const data =
        "data" in command
          ? command.data
          : "changes" in command
            ? command.changes
            : undefined;
      if (command.action.startsWith("task.") && data) {
        if ("projectId" in data)
          check(data.projectId, "project", [
            "data" in command ? "data" : "changes",
            "projectId",
          ]);
        if ("categoryId" in data)
          check(data.categoryId, "category", [
            "data" in command ? "data" : "changes",
            "categoryId",
          ]);
      }
      if (!command.action.endsWith(".delete")) earlier.set(command.key, kind);
    });
  });
export type WorkspaceCommand = z.infer<typeof workspaceCommandSchema>;
export type WorkspaceBatch = z.infer<typeof workspaceBatchSchema>;

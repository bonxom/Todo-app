import { z } from "zod";
import type { UiSurfaceEnvelope } from "./uiSurface";

export const UI_WORKSPACE_CATALOG_ID = "urn:orbit:a2ui:workspace:v1" as const;
const id = z.string().regex(/^[a-fA-F0-9]{24}$/);
const reference = z.union([
  id,
  z.string().regex(/^\$[A-Za-z][A-Za-z0-9_-]{0,63}$/),
]);
const date = z.string().datetime({ offset: true });
const priority = z.enum(["Low", "Medium", "High"]);
const status = z.enum(["pending", "in-progress", "completed", "given-up"]);
const taskFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().max(1000).optional(),
  priority: priority.optional(),
  categoryId: reference.optional(),
  projectId: reference.nullable().optional(),
  startDate: date.nullable().optional(),
  dueDate: date.nullable().optional(),
};
const taskChanges = z
  .object({
    ...taskFields,
    status: z.enum(["in-progress", "completed", "given-up"]).optional(),
  })
  .partial()
  .strict();
const projectFields = {
  name: z.string().trim().min(1).max(100),
  description: z.string().max(500).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
};
const projectChanges = z
  .object({
    ...projectFields,
    status: z.enum(["active", "completed"]).optional(),
  })
  .partial()
  .strict();
const categoryFields = {
  name: z.string().trim().min(1).max(100),
  description: z.string().max(500).optional(),
};
const categoryChanges = z.object(categoryFields).partial().strict();
const key = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
  .refine((v) => !["__proto__", "constructor", "prototype"].includes(v));
export const workspaceCommandSchema = z.discriminatedUnion("action", [
  z
    .object({
      key,
      action: z.literal("task.create"),
      data: z.object(taskFields).strict(),
    })
    .strict(),
  z
    .object({
      key,
      action: z.literal("task.update"),
      id: reference,
      changes: taskChanges,
      expectedUpdatedAt: date.optional(),
    })
    .strict(),
  z.object({ key, action: z.literal("task.delete"), id: reference }).strict(),
  z
    .object({
      key,
      action: z.literal("project.create"),
      data: z.object(projectFields).strict(),
    })
    .strict(),
  z
    .object({
      key,
      action: z.literal("project.update"),
      id: reference,
      changes: projectChanges,
    })
    .strict(),
  z
    .object({ key, action: z.literal("project.delete"), id: reference })
    .strict(),
  z
    .object({
      key,
      action: z.literal("category.create"),
      data: z.object(categoryFields).strict(),
    })
    .strict(),
  z
    .object({
      key,
      action: z.literal("category.update"),
      id: reference,
      changes: categoryChanges,
    })
    .strict(),
  z
    .object({ key, action: z.literal("category.delete"), id: reference })
    .strict(),
]);
export const workspaceResultSchema = z
  .object({
    outcome: z.enum(["succeeded", "partial"]),
    results: z.array(
      z
        .object({
          key: z.string(),
          action: z.string(),
          resource: z.record(z.unknown()).optional(),
          deleted: z.boolean().optional(),
        })
        .strict(),
    ),
    failed: z
      .object({ key: z.string(), code: z.string(), message: z.string() })
      .strict()
      .optional(),
  })
  .strict();
const taskRow = z
  .object({
    id,
    title: z.string(),
    description: z.string().nullable().optional(),
    status,
    priority,
    startDate: date.nullable(),
    dueDate: date.nullable(),
    projectId: id.nullable(),
    categoryId: id.nullable(),
    updatedAt: date,
    createdAt: date.optional(),
    completedAt: date.nullable().optional(),
  })
  .strict();
const projectRow = z
  .object({
    id,
    name: z.string(),
    description: z.string(),
    color: z.string(),
    status: z.enum(["active", "completed"]),
    updatedAt: date.optional(),
  })
  .strict();
const categoryRow = z
  .object({
    id,
    name: z.string(),
    description: z.string().optional(),
    updatedAt: date.optional(),
  })
  .strict();
const common = {
  targets: z.record(key, z.string().min(1)).optional(),
  title: z.string().min(1),
  projects: z.array(z.object({ id, name: z.string() }).strict()),
  categories: z.array(z.object({ id, name: z.string() }).strict()),
  commands: z.array(workspaceCommandSchema).min(1).max(20).optional(),
  state: z.enum(["ready", "applied", "cancelled", "partial"]),
  result: workspaceResultSchema.optional(),
};
export const workspaceViewSchema = z
  .discriminatedUnion("resource", [
    z
      .object({
        ...common,
        resource: z.literal("tasks"),
        rows: z.array(taskRow).max(50),
      })
      .strict(),
    z
      .object({
        ...common,
        resource: z.literal("projects"),
        rows: z.array(projectRow).max(50),
      })
      .strict(),
    z
      .object({
        ...common,
        resource: z.literal("categories"),
        rows: z.array(categoryRow).max(50),
      })
      .strict(),
    z
      .object({
        ...common,
        resource: z.literal("changes"),
        commands: z.array(workspaceCommandSchema).min(1).max(20),
        rows: z.array(z.never()).max(0),
      })
      .strict(),
  ])
  .superRefine((view, context) => {
    const earlier = new Map<string, string>();
    const keys = new Set<string>();
    for (const [index, command] of (view.commands ?? []).entries()) {
      if (keys.has(command.key))
        context.addIssue({
          code: "custom",
          path: ["commands", index, "key"],
          message: "Duplicate command key",
        });
      keys.add(command.key);
      const check = (value: unknown, kind: string) => {
        if (
          typeof value === "string" &&
          value.startsWith("$") &&
          earlier.get(value.slice(1)) !== kind
        )
          context.addIssue({
            code: "custom",
            path: ["commands", index],
            message: "Invalid typed reference",
          });
      };
      const kind = command.action.split(".")[0];
      if ("id" in command) check(command.id, kind);
      const data =
        "data" in command
          ? command.data
          : "changes" in command
            ? command.changes
            : undefined;
      if (data && command.action.startsWith("task.")) {
        if ("projectId" in data) check(data.projectId, "project");
        if ("categoryId" in data) check(data.categoryId, "category");
      }
      if (!command.action.endsWith(".delete")) earlier.set(command.key, kind);
    }
  });
export type WorkspaceView = z.infer<typeof workspaceViewSchema>;
export type WorkspaceCommand = z.infer<typeof workspaceCommandSchema>;
export type WorkspaceResult = z.infer<typeof workspaceResultSchema>;
export type WorkspaceActionInput = {
  requestId: string;
  action:
    | "apply"
    | "cancel"
    | "update"
    | "delete"
    | "bulk-update"
    | "bulk-delete"
    | "refresh";
  ids?: string[];
  changes?: Record<string, string | null>;
  commands?: WorkspaceCommand[];
};
export const workspaceActionResultSchema = z
  .object({
    workspace: workspaceViewSchema,
    result: workspaceResultSchema.optional(),
  })
  .strict();
export function parseWorkspaceSurface(
  surface: UiSurfaceEnvelope,
): WorkspaceView | null {
  if (surface.a2ui.catalogId !== UI_WORKSPACE_CATALOG_ID) return null;
  const roots = surface.a2ui.messages.flatMap((message) => {
    const update = message.updateDataModel;
    if (!update || typeof update !== "object" || Array.isArray(update))
      return [];
    const data = update as Record<string, unknown>;
    if (
      data.surfaceId !== surface.a2ui.surfaceId ||
      (data.path !== undefined && data.path !== "/")
    )
      return [];
    const value = data.value;
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      !Object.hasOwn(value, "workspace")
    )
      return [];
    return [(value as Record<string, unknown>).workspace];
  });
  if (roots.length !== 1) return null;
  const result = workspaceViewSchema.safeParse(roots[0]);
  return result.success ? result.data : null;
}

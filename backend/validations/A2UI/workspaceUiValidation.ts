import { z } from "zod";
import { workspaceCommandSchema } from "../../src/modules/tasks/index.js";

export const UI_WORKSPACE_CATALOG_ID = "urn:orbit:a2ui:workspace:v1" as const;
const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/);
export const workspaceQuerySchema = z.strictObject({
  search: z.string().trim().max(200).optional(),
  status: z
    .enum(["pending", "in-progress", "completed", "given-up"])
    .optional(),
  projectId: objectId.optional(),
  categoryId: objectId.optional(),
  pageSize: z.number().int().min(1).max(50).optional(),
  pageNo: z.number().int().min(1).max(10000).optional(),
  dueDateFrom: z.iso.datetime({ offset: true }).optional(),
  dueDateTo: z.iso.datetime({ offset: true }).optional(),
});
export const workspaceInputSchema = z.union([
  z.strictObject({
    resource: z.enum(["tasks", "projects", "categories"]),
    title: z.string().trim().min(1).max(120).optional(),
    query: workspaceQuerySchema.optional(),
  }),
  z.strictObject({
    resource: z.literal("changes"),
    title: z.string().trim().min(1).max(120).optional(),
    commands: z.array(workspaceCommandSchema).min(1).max(20),
  }),
]);
const rowSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);
const referenceOptionSchema = z.strictObject({
  id: objectId,
  name: z.string().max(100),
});
export const workspaceViewSchema = z.strictObject({
  resource: z.enum(["tasks", "projects", "categories", "changes"]),
  title: z.string().min(1).max(120),
  rows: z.array(rowSchema).max(50),
  projects: z.array(referenceOptionSchema).max(1000),
  categories: z.array(referenceOptionSchema).max(1000),
  commands: z.array(workspaceCommandSchema).min(1).max(20).optional(),
  targets: z.record(z.string(), z.string()).optional(),
  state: z.enum(["ready", "applied", "cancelled", "partial"]),
  result: z.unknown().optional(),
});
export const storedWorkspaceSurfaceSchema = z
  .strictObject({
    catalogId: z.literal(UI_WORKSPACE_CATALOG_ID),
    surfaceId: z.uuid(),
    spec: z.strictObject({
      fallbackText: z.string().min(1).max(8000),
      components: z.tuple([]),
      displayData: z.strictObject({}),
      workspace: workspaceViewSchema,
      query: workspaceQuerySchema.optional(),
    }),
  })
  .refine(
    (value) => Buffer.byteLength(JSON.stringify(value), "utf8") <= 128 * 1024,
    "Workspace exceeds 128 KiB",
  );
export type WorkspaceView = z.infer<typeof workspaceViewSchema>;
export type StoredWorkspaceSurface = z.infer<
  typeof storedWorkspaceSurfaceSchema
>;
export const workspaceActionBodySchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("apply"),
    requestId: z.uuid(),
    commands: z.array(workspaceCommandSchema).min(1).max(20).optional(),
  }),
  z.strictObject({ action: z.literal("cancel"), requestId: z.uuid() }),
  z.strictObject({ action: z.literal("refresh"), requestId: z.uuid() }),
  z.strictObject({
    action: z.literal("update"),
    requestId: z.uuid(),
    ids: z.array(objectId).min(1).max(50),
    changes: rowSchema,
  }),
  z.strictObject({
    action: z.literal("bulk-update"),
    requestId: z.uuid(),
    ids: z.array(objectId).min(1).max(50),
    changes: rowSchema,
  }),
  z.strictObject({
    action: z.literal("delete"),
    requestId: z.uuid(),
    ids: z.array(objectId).min(1).max(50),
  }),
  z.strictObject({
    action: z.literal("bulk-delete"),
    requestId: z.uuid(),
    ids: z.array(objectId).min(1).max(50),
  }),
]);

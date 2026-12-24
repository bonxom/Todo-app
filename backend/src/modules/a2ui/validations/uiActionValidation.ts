import { z } from "zod";

export const uiActionParamsSchema = z.strictObject({
  conversationId: z.uuid(),
  turnId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Invalid turnId"),
  surfaceId: z.uuid(),
});

export const v1UiActionBodySchema = z.strictObject({
  requestId: z.uuid(),
  actionId: z.uuid(),
});

export const v2UiActionRawBodySchema = z.strictObject({
  requestId: z.uuid(),
  actionId: z.uuid(),
  values: z.record(
    z.string().min(1).max(64),
    z.union([z.string().max(500), z.number().finite()]),
  ),
  baseUpdatedAt: z.iso.datetime({ offset: true }).optional(),
});

export const v3UiActionRawBodySchema = z
  .strictObject({
    requestId: z.uuid(),
    actionId: z.uuid(),
    values: z.record(
      z.string().min(1).max(64),
      z.union([z.string().max(1000), z.null()]),
    ),
    baseUpdatedAt: z.iso.datetime({ offset: true }).optional(),
  })
  .refine(
    (value) => Buffer.byteLength(JSON.stringify(value), "utf8") <= 16 * 1024,
    "Action request payload exceeds 16 KiB limit",
  );

export const uiActionBodySchema = z.union([
  v1UiActionBodySchema,
  v2UiActionRawBodySchema,
  v3UiActionRawBodySchema,
]);

export type UiActionParams = z.infer<typeof uiActionParamsSchema>;
export type UiActionBody = z.infer<typeof uiActionBodySchema>;

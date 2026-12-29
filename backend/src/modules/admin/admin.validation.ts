import type { NextFunction, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "./admin.errors.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const limitSchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform((value) => Number(value))
  .refine((value) => Number.isInteger(value) && value >= 1 && value <= 100);

const dateSchema = z.iso.datetime();

const roleSchema = z.enum(["USER", "ADMIN"]);
const statusSchema = z.enum(["ACTIVE", "SUSPENDED"]);
const actionSchema = z.enum([
  "SUSPEND",
  "RESTORE",
  "REVOKE_SESSIONS",
  "PROMOTE",
  "DEMOTE",
]);
const reasonSchema = z.enum([
  "SUPPORT_REQUEST",
  "SECURITY",
  "POLICY",
  "STAFF_CHANGE",
  "CORRECTION",
]);

export const accountFiltersSchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    role: roleSchema.optional(),
    status: statusSchema.optional(),
    createdFrom: dateSchema.optional(),
    createdBefore: dateSchema.optional(),
    cursor: z.string().min(1).max(2048).optional(),
    limit: limitSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.createdFrom === undefined ||
      value.createdBefore === undefined ||
      Date.parse(value.createdFrom) < Date.parse(value.createdBefore),
    { message: "Invalid creation date range", path: ["createdBefore"] },
  );

export const auditFiltersSchema = z
  .object({
    actorId: z.string().regex(OBJECT_ID_PATTERN).optional(),
    targetId: z.string().regex(OBJECT_ID_PATTERN).optional(),
    action: actionSchema.optional(),
    from: dateSchema.optional(),
    before: dateSchema.optional(),
    cursor: z.string().min(1).max(2048).optional(),
    limit: limitSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.from === undefined ||
      value.before === undefined ||
      Date.parse(value.from) < Date.parse(value.before),
    { message: "Invalid audit date range", path: ["before"] },
  );

export const emptyQuerySchema = z.object({}).strict();

export const accountIdParamSchema = z
  .object({ id: z.string().regex(OBJECT_ID_PATTERN) })
  .strict();

export const actionInputSchema = z
  .object({
    action: actionSchema,
    reasonCode: reasonSchema,
    expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  })
  .strict();

export type AccountFiltersInput = z.infer<typeof accountFiltersSchema>;
export type AuditFiltersInput = z.infer<typeof auditFiltersSchema>;

interface AdminValidationSchemas {
  readonly body?: z.ZodType;
  readonly params?: z.ZodType;
  readonly query?: z.ZodType;
}

export const validateAdmin =
  (schemas: AdminValidationSchemas): RequestHandler =>
  (req: Request, _res: Response, next: NextFunction): void => {
    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body);
      if (!parsed.success) throw new AppError(ADMIN_ERROR.INVALID);
      req.validatedBody = parsed.data as Record<string, unknown>;
    }
    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) throw new AppError(ADMIN_ERROR.INVALID);
      req.validatedParams = parsed.data as Record<string, string>;
    }
    if (schemas.query) {
      const parsed = schemas.query.safeParse(req.query);
      if (!parsed.success) throw new AppError(ADMIN_ERROR.INVALID);
      req.validatedQuery = parsed.data as Record<string, unknown>;
    }
    next();
  };

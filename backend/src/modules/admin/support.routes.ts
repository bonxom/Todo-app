import express from "express";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { AppError } from "../../shared/errors/AppError.js";
import { SUPPORT_ERROR } from "../../shared/errors/definitions/supportErrors.js";
import { emptyQuerySchema, validateAdmin } from "./admin.validation.js";
import {
  authorizeDiagnostics,
  grantConsent,
  listOwnerConsents,
  listStaffConsents,
  readSupportDiagnostics,
  revokeConsent,
  supportDiagnosticsEnabled,
  type SupportActor,
} from "./supportGrants.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const actorOf = (req: Request): SupportActor => {
  const user = req.user;
  if (!user) throw new AppError(SUPPORT_ERROR.FORBIDDEN);
  return {
    actorId: String(user._id),
    sessionVersion: user.sessionVersion,
    requestId: req.requestId,
  };
};

const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError(SUPPORT_ERROR.INVALID);
  return parsed.data;
};

const emptySchema = z.object({}).strict();
const paramsSchema = z
  .object({ id: z.string().regex(OBJECT_ID_PATTERN) })
  .strict();
const grantBodySchema = z
  .object({
    staffEmail: z.string().trim().min(1).max(320),
    scope: z.literal("SYNC_DIAGNOSTICS"),
  })
  .strict();
const limitSchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform((value) => Number(value))
  .refine((value) => Number.isInteger(value) && value >= 1 && value <= 100);
const staffListQuerySchema = z
  .object({
    cursor: z.string().min(1).max(2048).optional(),
    limit: limitSchema.optional(),
  })
  .strict();

const requireDiagnosticsEnabled: RequestHandler = (_req, _res, next) => {
  if (!supportDiagnosticsEnabled()) {
    throw new AppError(SUPPORT_ERROR.DISABLED);
  }
  next();
};

const rethrowSupportError = (error: unknown): never => {
  if (error instanceof AppError) throw error;
  throw new AppError(SUPPORT_ERROR.UNAVAILABLE);
};

const listOwn = async (req: Request, res: Response): Promise<void> => {
  parse(emptySchema, req.query ?? {});
  try {
    const result = await listOwnerConsents(actorOf(req));
    res.json(result);
  } catch (error) {
    rethrowSupportError(error);
  }
};

const grant = async (req: Request, res: Response): Promise<void> => {
  parse(emptySchema, req.query ?? {});
  const body = parse(grantBodySchema, req.body);
  try {
    const result = await grantConsent(actorOf(req), body.staffEmail);
    res.status(201).json(result);
  } catch (error) {
    rethrowSupportError(error);
  }
};

const revoke = async (req: Request, res: Response): Promise<void> => {
  parse(emptySchema, req.query ?? {});
  const { id } = parse(paramsSchema, req.params);
  parse(emptySchema, req.body ?? {});
  try {
    const result = await revokeConsent(actorOf(req), id);
    res.json(result);
  } catch (error) {
    rethrowSupportError(error);
  }
};

const listStaff = async (req: Request, res: Response): Promise<void> => {
  const query = req.validatedQuery as unknown as {
    cursor?: string;
    limit?: number;
  };
  try {
    const result = await listStaffConsents(actorOf(req), {
      ...(query.cursor !== undefined && { cursor: query.cursor }),
      ...(query.limit !== undefined && { limit: query.limit }),
    });
    res.json(result);
  } catch (error) {
    rethrowSupportError(error);
  }
};

const readDiagnostics = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.validatedParams as unknown as { id: string };
  try {
    const consent = await authorizeDiagnostics(actorOf(req), id);
    const diagnostics = await readSupportDiagnostics(consent);
    res.json(diagnostics);
  } catch (error) {
    rethrowSupportError(error);
  }
};

const cacheNoStore = (
  _req: Request,
  res: Response,
  next: NextFunction,
): void => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
};

export const supportOwnerRouter = express.Router();

supportOwnerRouter.use(cacheNoStore);

supportOwnerRouter.get("/consents", listOwn);
supportOwnerRouter.post("/consents", requireDiagnosticsEnabled, grant);
supportOwnerRouter.post("/consents/:id/revoke", revoke);

export const supportStaffRouter = express.Router();

supportStaffRouter.use(cacheNoStore);

supportStaffRouter.get(
  "/consents",
  requireDiagnosticsEnabled,
  validateAdmin({ query: staffListQuerySchema }),
  listStaff,
);

supportStaffRouter.get(
  "/consents/:id/diagnostics",
  requireDiagnosticsEnabled,
  validateAdmin({ params: paramsSchema, query: emptyQuerySchema }),
  readDiagnostics,
);

// Re-exported so admin composition exposes consent authorization helpers.
export { canSupport } from "./supportGrants.js";

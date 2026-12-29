import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../../shared/errors/AppError.js";
import type { ErrorDefinition } from "../../shared/errors/ErrorDefinition.js";
import {
  getAdminEntitlements,
  setAccountPlan,
  type PlanReason,
} from "../entitlements/index.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import {
  accountIdParamSchema,
  emptyQuerySchema,
  validateAdmin,
} from "./admin.validation.js";
import { requirePlatformWritesEnabled } from "./requireWrites.js";

const ENTITLEMENTS_UNAVAILABLE: ErrorDefinition = {
  code: "ENTITLEMENTS_UNAVAILABLE",
  message: "Entitlements are temporarily unavailable",
  statusCode: 503,
};

const planBodySchema = z
  .object({
    plan: z.enum(["FREE", "PRO"]),
    expectedPlanRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    reasonCode: z.enum([
      "SUPPORT_REQUEST",
      "SECURITY",
      "POLICY",
      "STAFF_CHANGE",
      "CORRECTION",
    ]) satisfies z.ZodType<PlanReason>,
  })
  .strict();

type PlanBody = z.infer<typeof planBodySchema>;

const readEntitlements = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.validatedParams as { id: string };
  try {
    const detail = await getAdminEntitlements(id);
    if (!detail) throw new AppError(ADMIN_ERROR.NOT_FOUND);
    res.setHeader(
      "X-Admin-Writes-Enabled",
      process.env.ADMIN_WRITES_ENABLED === "true" ? "true" : "false",
    );
    res.setHeader("Access-Control-Expose-Headers", "X-Admin-Writes-Enabled");
    res.json(detail);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ENTITLEMENTS_UNAVAILABLE, { cause: error });
  }
};

const assignPlan = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.validatedParams as { id: string };
  const actor = req.user!;
  const input = req.validatedBody as unknown as PlanBody;
  try {
    const result = await setAccountPlan(
      {
        actorId: String(actor._id),
        sessionVersion: actor.sessionVersion,
        requestId: req.requestId,
      },
      id,
      input,
    );
    res.json(result);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ENTITLEMENTS_UNAVAILABLE, { cause: error });
  }
};

export const planRouter = express.Router();

planRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

planRouter.get(
  "/users/:id/entitlements",
  validateAdmin({ params: accountIdParamSchema, query: emptyQuerySchema }),
  readEntitlements,
);

planRouter.put(
  "/users/:id/plan",
  validateAdmin({ params: accountIdParamSchema, body: planBodySchema }),
  requirePlatformWritesEnabled,
  assignPlan,
);

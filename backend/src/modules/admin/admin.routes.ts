import express from "express";
import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import {
  accountDetail,
  accounts,
  applyAction,
  auditEvents,
  overview,
} from "./admin.controller.js";
import {
  accountFiltersSchema,
  accountIdParamSchema,
  actionInputSchema,
  auditFiltersSchema,
  emptyQuerySchema,
  validateAdmin,
} from "./admin.validation.js";

const requireWritesEnabled = (
  _req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  if (process.env.ADMIN_WRITES_ENABLED !== "true") {
    throw new AppError(ADMIN_ERROR.FORBIDDEN);
  }
  next();
};

export const adminRouter = express.Router();

adminRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

adminRouter.get(
  "/overview",
  validateAdmin({ query: emptyQuerySchema }),
  overview,
);

adminRouter.get(
  "/users",
  validateAdmin({ query: accountFiltersSchema }),
  accounts,
);

adminRouter.get(
  "/users/:id",
  validateAdmin({ params: accountIdParamSchema }),
  accountDetail,
);

adminRouter.post(
  "/users/:id/actions",
  validateAdmin({ params: accountIdParamSchema, body: actionInputSchema }),
  requireWritesEnabled,
  applyAction,
);

adminRouter.get(
  "/audit",
  validateAdmin({ query: auditFiltersSchema }),
  auditEvents,
);

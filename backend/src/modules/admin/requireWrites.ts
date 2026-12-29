import type { RequestHandler } from "express";
import type { ErrorDefinition } from "../../shared/errors/ErrorDefinition.js";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "./admin.errors.js";

const writeGuard =
  (disabled: ErrorDefinition): RequestHandler =>
  (_req, _res, next) => {
    if (process.env.ADMIN_WRITES_ENABLED !== "true") {
      throw new AppError(disabled);
    }
    next();
  };

export const requireWritesEnabled = writeGuard(ADMIN_ERROR.FORBIDDEN);
export const requirePlatformWritesEnabled = writeGuard(
  ADMIN_ERROR.WRITES_DISABLED,
);

import express from "express";
import type { Request, Response } from "express";
import { AppError } from "../../shared/errors/AppError.js";
import type { ErrorDefinition } from "../../shared/errors/ErrorDefinition.js";
import { getOwnerEntitlements } from "./policy.js";

const ENTITLEMENTS_UNAVAILABLE: ErrorDefinition = {
  code: "ENTITLEMENTS_UNAVAILABLE",
  message: "Entitlements are temporarily unavailable",
  statusCode: 503,
};

const readOwnerEntitlements = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const summary = await getOwnerEntitlements(String(req.user!._id));
    res.json(summary);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ENTITLEMENTS_UNAVAILABLE, { cause: error });
  }
};

export const entitlementsRouter = express.Router();

entitlementsRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

entitlementsRouter.get("/me", readOwnerEntitlements);

import express from "express";
import type { RequestHandler } from "express";
import { AppError } from "../../shared/errors/AppError.js";
import { LEGACY_ACCOUNT_ROUTE_RETIRED } from "./user.errors.js";

export interface UserRouterMiddleware {
  protect: RequestHandler;
  authorize: (...roles: string[]) => RequestHandler;
}

const retireLegacyAccountRoute: RequestHandler = (_req, _res, next) => {
  next(new AppError(LEGACY_ACCOUNT_ROUTE_RETIRED));
};

export function createUserRouter({
  protect,
  authorize,
}: UserRouterMiddleware): express.Router {
  const router = express.Router();
  const guards = [protect, authorize("ADMIN"), retireLegacyAccountRoute];
  router.post("/", ...guards);
  router.get("/", ...guards);
  router.get("/:id", ...guards);
  router.put("/:id", ...guards);
  router.delete("/:id", ...guards);
  return router;
}

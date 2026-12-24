import express from "express";
import type { RequestHandler } from "express";
import {
  createUser,
  getAllUsers,
  getUserById,
  updateUser,
  deleteUser,
} from "./user.controller.js";
import { validate } from "../../shared/middlewares/validate.js";
import { createUserSchema, updateUserSchema } from "./user.validation.js";
import { idParamSchema } from "../../shared/validations/commonValidation.js";

export interface UserRouterMiddleware {
  protect: RequestHandler;
  authorize: (...roles: string[]) => RequestHandler;
}

export function createUserRouter({
  protect,
  authorize,
}: UserRouterMiddleware): express.Router {
  const router = express.Router();
  router.post(
    "/",
    protect,
    authorize("ADMIN"),
    validate({ body: createUserSchema }),
    createUser,
  );
  router.get("/", protect, authorize("ADMIN"), getAllUsers);
  router.get(
    "/:id",
    protect,
    authorize("ADMIN"),
    validate({ params: idParamSchema }),
    getUserById,
  );
  router.put(
    "/:id",
    protect,
    authorize("ADMIN"),
    validate({ params: idParamSchema, body: updateUserSchema }),
    updateUser,
  );
  router.delete(
    "/:id",
    protect,
    authorize("ADMIN"),
    validate({ params: idParamSchema }),
    deleteUser,
  );
  return router;
}

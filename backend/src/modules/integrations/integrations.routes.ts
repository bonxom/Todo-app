import express from "express";
import { protect } from "../auth/index.js";
import { validate } from "../../shared/middlewares/validate.js";
import {
  listConnections,
  startConnect,
  handleCallback,
  updateServices,
  testConnection,
  disconnectConnection,
} from "./integrations.controller.js";
import {
  providerParamSchema,
  connectionIdParamSchema,
  connectBodySchema,
  servicesBodySchema,
} from "./integrations.validation.js";

const router = express.Router();

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.get("/", protect, listConnections);

router.post(
  "/:provider/connect",
  protect,
  validate({ params: providerParamSchema, body: connectBodySchema }),
  startConnect,
);

router.get(
  "/:provider/callback",
  validate({ params: providerParamSchema }),
  handleCallback,
);

router.patch(
  "/:connectionId/services",
  protect,
  validate({
    params: connectionIdParamSchema,
    body: servicesBodySchema,
  }),
  updateServices,
);

router.post(
  "/:connectionId/test",
  protect,
  validate({ params: connectionIdParamSchema }),
  testConnection,
);

router.delete(
  "/:connectionId",
  protect,
  validate({ params: connectionIdParamSchema }),
  disconnectConnection,
);

export default router;

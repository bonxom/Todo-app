import express from "express";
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
import { adminAnnouncementRouter } from "./announcement.routes.js";
import { controlsRouter } from "./controls.routes.js";
import { healthRouter } from "./health.routes.js";
import { quotaRouter } from "./quota.routes.js";
import { requireWritesEnabled } from "./requireWrites.js";
import { systemSkillsRouter } from "./systemSkills.routes.js";
import { usageRouter } from "./usage.routes.js";

export const adminRouter = express.Router();

adminRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

adminRouter.use("/usage", usageRouter);
adminRouter.use("/quota", quotaRouter);
adminRouter.use("/health", healthRouter);
adminRouter.use("/announcements", adminAnnouncementRouter);
adminRouter.use("/controls", controlsRouter);
adminRouter.use("/system-skills", systemSkillsRouter);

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

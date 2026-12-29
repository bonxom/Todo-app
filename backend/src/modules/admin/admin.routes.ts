import express from "express";
import type { Request, Response } from "express";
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
import { planRouter } from "./plan.routes.js";
import { quotaRouter } from "./quota.routes.js";
import { requireWritesEnabled } from "./requireWrites.js";
import { capabilityGate } from "./staffAccess.js";
import {
  readGrant,
  STAFF_CAPABILITIES,
  type StaffCapability,
} from "./staffGrants.js";
import { staffRouter } from "./staff.routes.js";
import { supportStaffRouter } from "./support.routes.js";
import { systemSkillsRouter } from "./systemSkills.routes.js";
import { usageRouter } from "./usage.routes.js";

export const adminRouter = express.Router();

adminRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

adminRouter.use(capabilityGate);

adminRouter.get(
  "/capabilities",
  validateAdmin({ query: emptyQuerySchema }),
  async (req: Request, res: Response): Promise<void> => {
    const grant = await readGrant(String(req.user!._id));
    const capabilities: StaffCapability[] = grant.recovery
      ? [...STAFF_CAPABILITIES]
      : [...grant.capabilities];
    res.json({ capabilities, recovery: grant.recovery });
  },
);

adminRouter.use("/staff", staffRouter);
adminRouter.use("/support", supportStaffRouter);
adminRouter.use("/usage", usageRouter);
adminRouter.use("/quota", quotaRouter);
adminRouter.use("/health", healthRouter);
adminRouter.use("/announcements", adminAnnouncementRouter);
adminRouter.use("/controls", controlsRouter);
adminRouter.use("/system-skills", systemSkillsRouter);
adminRouter.use(planRouter);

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

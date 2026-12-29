import express from "express";
import type { NextFunction, Request, Response } from "express";
import cors from "cors";
import morgan from "morgan";
import { createCorsOptions, validateServerEnv } from "./shared/config/env.js";
import { connectDB } from "./shared/config/db.js";
import { getSkillRegistry } from "./modules/skills/index.js";
import { attachmentRouter } from "./modules/attachments/index.js";
import { skillRouter } from "./modules/skills/index.js";
import { a2uiRouter } from "./modules/a2ui/index.js";
import { chatRouter } from "./modules/chat/index.js";
import { AppError } from "./shared/errors/AppError.js";
import { COMMON_ERROR } from "./shared/errors/commonErrors.js";
import {
  errorHandler,
  notFoundHandler,
  requestContext,
} from "./shared/errors/index.js";
import { categoryRouter } from "./modules/categories/index.js";
import { projectRouter } from "./modules/projects/index.js";
import { taskRouter } from "./modules/tasks/index.js";
import { statRouter } from "./modules/stats/index.js";
import { notificationRouter } from "./modules/notifications/index.js";
import { integrationsRouter } from "./modules/integrations/index.js";

import { createMcpRouter, readMcpConfig } from "./modules/mcp/index.js";
import { createUserRouter } from "./modules/users/index.js";
import { authRouter, protect, authorize } from "./modules/auth/index.js";
import { wireModules } from "./bootstrap.js";
import { scheduleUsageRecovery } from "./modules/usage/index.js";
import { adminRouter, supportOwnerRouter } from "./modules/admin/index.js";
import { entitlementsRouter } from "./modules/entitlements/index.js";
import { announcementRouter } from "./modules/platform/index.js";
import { startHealthMonitoring } from "./modules/monitoring/index.js";

const app = express();

app.use(requestContext);

let startupPromise: Promise<void> | undefined;

const ensureAppReady = async (): Promise<void> => {
  if (!startupPromise) {
    startupPromise = (async () => {
      validateServerEnv();
      wireModules();
      await connectDB();
      await getSkillRegistry();
      scheduleUsageRecovery();
      startHealthMonitoring("api");
    })().catch((error: unknown) => {
      startupPromise = undefined;
      throw error;
    });
  }

  return startupPromise;
};

const ADMIN_API_PREFIX = /^\/api\/admin(?:[/?]|$)/i;

app.use(["/api/admin", "/api/announcements"], (_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

app.use("/mcp", createMcpRouter(readMcpConfig(process.env), ensureAppReady));
app.use(cors({ ...createCorsOptions(), exposedHeaders: ["Retry-After"] }));
const logFormat = morgan((tokens, req, res) => {
  const status = tokens.status(req, res);
  const request = req as Request & { originalUrl?: string; baseUrl?: string };
  if (ADMIN_API_PREFIX.test(request.originalUrl ?? "")) {
    const routePath = request.route?.path ?? "";
    const baseUrl = request.baseUrl || "/api/admin";
    return `${tokens.method(req, res)} ${baseUrl}${routePath} ${status} ${request.requestId ?? ""}`;
  }
  return [
    tokens.method(req, res),
    tokens.url(req, res),
    status,
    tokens["response-time"](req, res),
    "-",
    tokens.res(req, res, "content-length"),
  ].join(" ");
});
app.use(logFormat);
app.use(express.json());

app.get("/healthz", async (_req: Request, res: Response) => {
  await ensureAppReady().catch((error: unknown) => {
    throw new AppError(COMMON_ERROR.SERVICE_UNAVAILABLE, { cause: error });
  });
  res.status(200).json({ ok: true });
});

app.use(async (_req: Request, _res: Response, next: NextFunction) => {
  await ensureAppReady().catch((error: unknown) => {
    throw new AppError(COMMON_ERROR.SERVICE_UNAVAILABLE, { cause: error });
  });
  next();
});

app.get("/", (_req: Request, res: Response) => {
  res.send("This is the Orbit backend");
});

app.use("/api/auth", authRouter);
app.use("/api/users", createUserRouter({ protect, authorize }));
app.use("/api/admin", protect, authorize("ADMIN"), adminRouter);
app.use("/api/support", protect, supportOwnerRouter);
app.use("/api/entitlements", protect, entitlementsRouter);
app.use("/api/categories", categoryRouter);
app.use("/api/projects", projectRouter);
app.use("/api/tasks", taskRouter);
const aiApiRouter = express.Router();
aiApiRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
aiApiRouter.use(attachmentRouter);
aiApiRouter.use(skillRouter);
aiApiRouter.use(chatRouter);
aiApiRouter.use(a2uiRouter);
app.use("/api/ai", aiApiRouter);
app.use("/api/stats", statRouter);
app.use("/api/notifications", notificationRouter);
app.use("/api/integrations", integrationsRouter);
app.use("/api/announcements", protect, announcementRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
export { ensureAppReady };

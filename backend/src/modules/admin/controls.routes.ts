import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import { validateAdmin } from "./admin.validation.js";
import { requirePlatformWritesEnabled } from "./requireWrites.js";
import {
  listControlEntries,
  writeControl,
  type ControlWriteInput,
} from "../platform/index.js";
import type { PlatformActor } from "../platform/index.js";

const CONTROL_KEY = z.enum([
  "suggestedReplies.enabled",
  "suggestedReplies.maxCount",
]);

const expectedRevisionSchema = z
  .number()
  .int()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER);

const activeGroupsSchema = z
  .array(z.number().int().min(0).max(19))
  .refine(
    (groups) => new Set(groups).size === groups.length,
    "Active groups must be unique",
  );

const rolloutSchema = z.union([
  z.object({ mode: z.literal("ALL") }).strict(),
  z
    .object({
      mode: z.literal("GROUP"),
      groupCount: z.number().int().min(2).max(20),
      activeGroups: activeGroupsSchema,
    })
    .strict(),
]);

const setBodySchema = z
  .object({
    action: z.literal("SET"),
    key: CONTROL_KEY,
    expectedRevision: expectedRevisionSchema,
    value: z.union([z.boolean(), z.number()]),
    rollout: rolloutSchema,
  })
  .strict();

const rollbackBodySchema = z
  .object({
    action: z.literal("ROLLBACK"),
    key: CONTROL_KEY,
    expectedRevision: expectedRevisionSchema,
    targetRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  })
  .strict();

const controlWriteSchema = z.discriminatedUnion("action", [
  setBodySchema,
  rollbackBodySchema,
]);

const readControls = async (_req: Request, res: Response): Promise<void> => {
  try {
    res.json({ items: await listControlEntries() });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ADMIN_ERROR.UNAVAILABLE, { cause: error });
  }
};

const applyControlWrite = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const actor = req.user!;
  const platformActor: PlatformActor = {
    actorId: String(actor._id),
    sessionVersion: actor.sessionVersion,
    requestId: req.requestId,
  };
  try {
    const result = await writeControl(
      platformActor,
      req.validatedBody as unknown as ControlWriteInput,
    );
    res.json(result);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ADMIN_ERROR.UNAVAILABLE, { cause: error });
  }
};

export const controlsRouter = express.Router();

controlsRouter.get("/", readControls);

controlsRouter.post(
  "/",
  requirePlatformWritesEnabled,
  validateAdmin({ body: controlWriteSchema }),
  applyControlWrite,
);

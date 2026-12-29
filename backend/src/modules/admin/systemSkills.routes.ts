import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import { validateAdmin } from "./admin.validation.js";
import { requirePlatformWritesEnabled } from "./requireWrites.js";
import {
  applySystemSkillAction,
  createSystemSkill,
  createSkillInputSchema,
  getSkillVersion,
  getSystemSkill,
  listSkillVersions,
  listSystemSkills,
  saveSkillDraftSchema,
  saveSystemSkillDraft,
  skillActionSchema,
  type CreateSkillInput,
  type SaveSkillDraftInput,
  type SkillActionInput,
} from "../skills/index.js";

const SKILL_ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const VERSION_PATTERN = /^[a-f0-9]{64}$/;

const skillIdParamSchema = z
  .object({ id: z.string().min(1).max(64).regex(SKILL_ID_PATTERN) })
  .strict();

const skillVersionParamSchema = z
  .object({
    id: z.string().min(1).max(64).regex(SKILL_ID_PATTERN),
    version: z.string().regex(VERSION_PATTERN),
  })
  .strict();

const emptyQuerySchema = z.object({}).strict();

const requireCatalogEnabled = (
  _req: Request,
  _res: Response,
  next: () => void,
): void => {
  if (process.env.SYSTEM_SKILLS_CATALOG_ENABLED !== "true") {
    throw new AppError({
      ...ADMIN_ERROR.NOT_FOUND,
      message: "System skills are unavailable",
    });
  }
  next();
};

const actorFrom = (
  req: Request,
): {
  actorId: string;
  sessionVersion: number;
  requestId: string;
} => {
  const user = req.user!;
  return {
    actorId: String(user._id),
    sessionVersion: user.sessionVersion,
    requestId: req.requestId,
  };
};

/**
 * Map lookup misses for catalog-backed routes to a private 404 without leaking
 * details. Domain failures keep their existing AppError envelope.
 */
const runCatalogAction = async (
  handler: () => Promise<unknown>,
): Promise<unknown> => {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ADMIN_ERROR.UNAVAILABLE, { cause: error });
  }
};

const readSkills = async (_req: Request, res: Response): Promise<void> => {
  res.json(await runCatalogAction(() => listSystemSkills()));
};

const readSkill = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.validatedParams as { id: string };
  res.json(await runCatalogAction(() => getSystemSkill(id)));
};

const createSkill = async (req: Request, res: Response): Promise<void> => {
  const input = req.validatedBody as unknown as CreateSkillInput;
  const result = await runCatalogAction(() =>
    createSystemSkill(actorFrom(req), input),
  );
  res.status(201).json(result);
};

const updateDraft = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.validatedParams as { id: string };
  const input = req.validatedBody as unknown as SaveSkillDraftInput;
  const result = await runCatalogAction(() =>
    saveSystemSkillDraft(actorFrom(req), id, input),
  );
  res.json(result);
};

const readVersions = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.validatedParams as { id: string };
  res.json(await runCatalogAction(() => listSkillVersions(id)));
};

const readVersion = async (req: Request, res: Response): Promise<void> => {
  const { id, version } = req.validatedParams as {
    id: string;
    version: string;
  };
  res.json(await runCatalogAction(() => getSkillVersion(id, version)));
};

const actSkill = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.validatedParams as { id: string };
  const input = req.validatedBody as unknown as SkillActionInput;
  const result = await runCatalogAction(() =>
    applySystemSkillAction(actorFrom(req), id, input),
  );
  res.json(result);
};

export const systemSkillsRouter = express.Router();

systemSkillsRouter.use(requireCatalogEnabled);

systemSkillsRouter.get(
  "/",
  validateAdmin({ query: emptyQuerySchema }),
  readSkills,
);

systemSkillsRouter.post(
  "/",
  requirePlatformWritesEnabled,
  validateAdmin({ body: createSkillInputSchema, query: emptyQuerySchema }),
  createSkill,
);

systemSkillsRouter.get(
  "/:id",
  validateAdmin({ params: skillIdParamSchema, query: emptyQuerySchema }),
  readSkill,
);

systemSkillsRouter.put(
  "/:id/draft",
  requirePlatformWritesEnabled,
  validateAdmin({
    params: skillIdParamSchema,
    body: saveSkillDraftSchema,
    query: emptyQuerySchema,
  }),
  updateDraft,
);

systemSkillsRouter.get(
  "/:id/versions",
  validateAdmin({ params: skillIdParamSchema, query: emptyQuerySchema }),
  readVersions,
);

systemSkillsRouter.get(
  "/:id/versions/:version",
  validateAdmin({
    params: skillVersionParamSchema,
    query: emptyQuerySchema,
  }),
  readVersion,
);

systemSkillsRouter.post(
  "/:id/actions",
  requirePlatformWritesEnabled,
  validateAdmin({
    params: skillIdParamSchema,
    body: skillActionSchema,
    query: emptyQuerySchema,
  }),
  actSkill,
);

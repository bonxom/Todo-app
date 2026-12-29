import express from "express";
import { z } from "zod";
import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../shared/errors/AppError.js";
import { COMMON_ERROR } from "../../shared/errors/commonErrors.js";
import {
  actOnAnnouncement,
  listAnnouncements,
  saveAnnouncement,
  type AnnouncementActionInput,
  type AnnouncementSaveInput,
} from "../platform/index.js";
import { validateAdmin } from "./admin.validation.js";
import { requirePlatformWritesEnabled } from "./requireWrites.js";

const hasControlChars = (value: string, allowNewlines = false): boolean => {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (allowNewlines && code === 10) continue;
    if (code < 32 || code === 127) return true;
  }
  return false;
};
const MARKUP = /[<>]/;

const titleSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine(
    (value) => !hasControlChars(value) && !MARKUP.test(value),
    "Invalid title",
  );

const bodySchema = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine(
    (value) => !hasControlChars(value, true) && !MARKUP.test(value),
    "Invalid body",
  );

const audienceSchema = z.enum(["ALL", "FREE", "PRO"]);
const utcDateSchema = z.iso.datetime();
const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/);
const revisionSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

const fields = {
  title: titleSchema,
  body: bodySchema,
  audience: audienceSchema,
  startsAt: utcDateSchema,
  endsAt: utcDateSchema,
};

const createSchema = z.object(fields).strict();
const replaceSchema = z
  .object({ id: objectIdSchema, expectedRevision: revisionSchema, ...fields })
  .strict();

const saveSchema = z.union([createSchema, replaceSchema]);

const actionSchema = z
  .object({
    action: z.enum(["PUBLISH", "WITHDRAW"]),
    expectedRevision: revisionSchema,
  })
  .strict();

const listQuerySchema = z
  .object({
    cursor: z.string().min(1).max(2048).optional(),
    limit: z
      .string()
      .regex(/^[1-9]\d*$/)
      .transform((value) => Number(value))
      .refine((value) => Number.isInteger(value) && value >= 1 && value <= 100)
      .optional(),
  })
  .strict();

const paramsSchema = z.object({ id: objectIdSchema }).strict();

const validatePeriod = (
  _req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  const body = _req.validatedBody as
    { startsAt?: string; endsAt?: string } | undefined;
  if (body?.startsAt !== undefined && body?.endsAt !== undefined) {
    if (Date.parse(body.startsAt) >= Date.parse(body.endsAt)) {
      throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
    }
  }
  next();
};

const actorFrom = (req: Request) => {
  const user = req.user;
  if (!user) throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
  return {
    actorId: String(user._id),
    sessionVersion: user.sessionVersion,
    requestId: req.requestId,
  };
};

export const adminAnnouncementRouter = express.Router();

adminAnnouncementRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

adminAnnouncementRouter.get(
  "/",
  validateAdmin({ query: listQuerySchema }),
  async (req: Request, res: Response): Promise<void> => {
    const query = req.validatedQuery as { cursor?: string; limit?: number };
    res.status(200).json(await listAnnouncements(query));
  },
);

adminAnnouncementRouter.post(
  "/",
  validateAdmin({ body: saveSchema }),
  validatePeriod,
  requirePlatformWritesEnabled,
  async (req: Request, res: Response): Promise<void> => {
    const input = req.validatedBody as unknown as AnnouncementSaveInput;
    const result = await saveAnnouncement(actorFrom(req), input);
    res.status(input.id === undefined ? 201 : 200).json(result);
  },
);

adminAnnouncementRouter.post(
  "/:id/actions",
  validateAdmin({ params: paramsSchema, body: actionSchema }),
  requirePlatformWritesEnabled,
  async (req: Request, res: Response): Promise<void> => {
    const id = req.validatedParams!.id;
    const input = req.validatedBody as unknown as AnnouncementActionInput;
    res.status(200).json(await actOnAnnouncement(actorFrom(req), id, input));
  },
);

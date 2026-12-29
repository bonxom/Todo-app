import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../../shared/errors/AppError.js";
import { getQuotaDetail, listQuota, setQuotaOverride } from "../usage/index.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import { validateAdmin } from "./admin.validation.js";
import { requireWritesEnabled } from "./requireWrites.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const limitSchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform((value) => Number(value))
  .refine((value) => Number.isInteger(value) && value >= 1 && value <= 100);

const quotaQuerySchema = z
  .object({
    ownerId: z.string().regex(OBJECT_ID_PATTERN).optional(),
    cursor: z.string().min(1).max(2048).optional(),
    limit: limitSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.ownerId !== undefined &&
      (value.cursor !== undefined || value.limit !== undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Paging is not available for owner detail",
        path: ["ownerId"],
      });
    }
  });

const quotaInputSchema = z
  .object({
    ownerId: z.string().regex(OBJECT_ID_PATTERN),
    dailyLimit: z.number().int().min(0).max(1_000_000).nullable(),
    expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    reasonCode: z.enum([
      "SUPPORT_REQUEST",
      "SECURITY",
      "POLICY",
      "STAFF_CHANGE",
      "CORRECTION",
    ]),
  })
  .strict();

type QuotaInput = Parameters<typeof setQuotaOverride>[0];

const readQuota = async (req: Request, res: Response): Promise<void> => {
  const query = req.validatedQuery as unknown as {
    ownerId?: string;
    cursor?: string;
    limit?: number;
  };
  const asOf = new Date();
  try {
    if (query.ownerId !== undefined) {
      res.json(await getQuotaDetail(query.ownerId, asOf));
      return;
    }
    res.json(
      await listQuota(
        {
          ...(query.cursor !== undefined && { cursor: query.cursor }),
          ...(query.limit !== undefined && { limit: query.limit }),
        },
        asOf,
      ),
    );
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ADMIN_ERROR.UNAVAILABLE, { cause: error });
  }
};

const writeQuota = async (req: Request, res: Response): Promise<void> => {
  const actor = req.user!;
  const input = req.validatedBody as unknown as QuotaInput;
  const result = await setQuotaOverride(input, {
    actorId: actor._id.toString(),
    sessionVersion: actor.sessionVersion,
    requestId: req.requestId,
  });
  res.json(result);
};

export const quotaRouter = express.Router();

quotaRouter.get("/", validateAdmin({ query: quotaQuerySchema }), readQuota);

quotaRouter.put(
  "/",
  validateAdmin({ body: quotaInputSchema }),
  requireWritesEnabled,
  writeQuota,
);

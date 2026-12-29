import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import { validateAdmin } from "./admin.validation.js";
import { queryUsage } from "../usage/index.js";

const DAY_MS = 86_400_000;
const MAX_SPAN_MS = 90 * DAY_MS;
const DEFAULT_LIMIT = 25;
const DEFAULT_GROUP_BY = "owner";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const MODEL_PATTERN = /^[a-z0-9_][a-z0-9._:/-]{0,63}$/;

const limitSchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform((value) => Number(value))
  .refine((value) => Number.isInteger(value) && value >= 1 && value <= 100);

const dateSchema = z.iso.datetime();

const usageQuerySchema = z
  .object({
    from: dateSchema.optional(),
    before: dateSchema.optional(),
    ownerId: z.string().regex(OBJECT_ID_PATTERN).optional(),
    feature: z.enum(["agent", "vision", "chat", "generate_tasks"]).optional(),
    model: z
      .string()
      .regex(MODEL_PATTERN)
      .refine((value) => !value.includes("://"))
      .optional(),
    groupBy: z.enum(["owner", "model", "feature"]).optional(),
    cursor: z.string().min(1).max(2048).optional(),
    limit: limitSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if ((value.from === undefined) !== (value.before === undefined)) {
      ctx.addIssue({
        code: "custom",
        message: "from and before must be provided together",
        path: ["before"],
      });
      return;
    }
    if (value.from === undefined || value.before === undefined) return;
    const from = Date.parse(value.from);
    const before = Date.parse(value.before);
    if (
      !Number.isFinite(from) ||
      !Number.isFinite(before) ||
      from >= before ||
      before - from > MAX_SPAN_MS
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Invalid usage date range",
        path: ["before"],
      });
    }
  });

interface UsageQueryInput {
  from?: string;
  before?: string;
  ownerId?: string;
  feature?: "agent" | "vision" | "chat" | "generate_tasks";
  model?: string;
  groupBy?: "owner" | "model" | "feature";
  cursor?: string;
  limit?: number;
}

const resolveWindow = (
  from: string | undefined,
  before: string | undefined,
  asOf: Date,
): { from: string; before: string } => {
  if (from === undefined || before === undefined) {
    const startOfDefaultWindow = Date.UTC(
      asOf.getUTCFullYear(),
      asOf.getUTCMonth(),
      asOf.getUTCDate() - 6,
    );
    return {
      from: new Date(startOfDefaultWindow).toISOString(),
      before: asOf.toISOString(),
    };
  }
  const fromTime = Date.parse(from);
  const beforeTime = Date.parse(before);
  if (
    !Number.isFinite(fromTime) ||
    !Number.isFinite(beforeTime) ||
    fromTime >= beforeTime ||
    beforeTime - fromTime > MAX_SPAN_MS
  ) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
  return {
    from: new Date(fromTime).toISOString(),
    before: new Date(beforeTime).toISOString(),
  };
};

const usageReport = async (req: Request, res: Response): Promise<void> => {
  const query = req.validatedQuery as unknown as UsageQueryInput;
  const asOf = new Date();
  const window = resolveWindow(query.from, query.before, asOf);
  const report = await queryUsage(
    {
      from: window.from,
      before: window.before,
      ...(query.ownerId !== undefined && { ownerId: query.ownerId }),
      ...(query.feature !== undefined && { feature: query.feature }),
      ...(query.model !== undefined && { model: query.model }),
      groupBy: query.groupBy ?? DEFAULT_GROUP_BY,
      limit: query.limit ?? DEFAULT_LIMIT,
      ...(query.cursor !== undefined && { cursor: query.cursor }),
    },
    asOf,
  );
  res.json(report);
};

export const usageRouter = express.Router();

usageRouter.get("/", validateAdmin({ query: usageQuerySchema }), usageReport);

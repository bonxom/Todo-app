import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import { emptyQuerySchema, validateAdmin } from "./admin.validation.js";
import { requirePlatformWritesEnabled } from "./requireWrites.js";
import { listStaffEvents, type StaffReason } from "./staffEvents.js";
import { STAFF_CAPABILITIES, type StaffCapability } from "./staffGrants.js";
import {
  getStaff,
  listStaff,
  setGrants,
  type StaffGrantsInput,
} from "./staff.service.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const limitSchema = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform((value) => Number(value))
  .refine((value) => Number.isInteger(value) && value >= 1 && value <= 100);

const paramsSchema = z
  .object({ id: z.string().regex(OBJECT_ID_PATTERN) })
  .strict();

const listQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
    cursor: z.string().min(1).max(2048).optional(),
    limit: limitSchema.optional(),
  })
  .strict();

const eventsQuerySchema = z
  .object({
    actorId: z
      .union([
        z.string().regex(OBJECT_ID_PATTERN),
        z.literal("system:migration"),
      ])
      .optional(),
    operation: z
      .enum(["RECOVERY_BOOTSTRAP", "GRANTS_SET", "GRANTS_CLEARED"])
      .optional(),
    from: z.iso.datetime().optional(),
    before: z.iso.datetime().optional(),
    cursor: z.string().min(1).max(2048).optional(),
    limit: limitSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.from === undefined ||
      value.before === undefined ||
      Date.parse(value.from) < Date.parse(value.before),
    { message: "Invalid staff event date range", path: ["before"] },
  );

const capabilitySchema = z.enum(
  STAFF_CAPABILITIES as unknown as [StaffCapability, ...StaffCapability[]],
);

const reasonSchema = z.enum([
  "SUPPORT_REQUEST",
  "SECURITY",
  "POLICY",
  "STAFF_CHANGE",
  "CORRECTION",
]) satisfies z.ZodType<StaffReason>;

const grantsBodySchema = z
  .object({
    capabilities: z
      .array(capabilitySchema)
      .refine(
        (capabilities) => new Set(capabilities).size === capabilities.length,
        "Capabilities must be unique",
      ),
    expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    reasonCode: reasonSchema,
  })
  .strict();

const readStaffList = async (req: Request, res: Response): Promise<void> => {
  const filters = req.validatedQuery as unknown as {
    q?: string;
    status?: "ACTIVE" | "SUSPENDED";
    cursor?: string;
    limit?: number;
  };
  const page = await listStaff(filters);
  res.setHeader(
    "X-Admin-Writes-Enabled",
    process.env.ADMIN_WRITES_ENABLED === "true" ? "true" : "false",
  );
  res.setHeader("Access-Control-Expose-Headers", "X-Admin-Writes-Enabled");
  res.json(page);
};

const readStaffDetail = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.validatedParams as { id: string };
  const detail = await getStaff(id);
  if (!detail) {
    throw new AppError(ADMIN_ERROR.NOT_FOUND);
  }
  res.json(detail);
};

const readStaffEvents = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.validatedParams as { id: string };
  const query = req.validatedQuery as {
    actorId?: string;
    operation?: "RECOVERY_BOOTSTRAP" | "GRANTS_SET" | "GRANTS_CLEARED";
    from?: string;
    before?: string;
    cursor?: string;
    limit?: number;
  };
  res.json(await listStaffEvents(id, query));
};

const replaceStaffGrants = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { id } = req.validatedParams as { id: string };
  const actor = req.user!;
  const input = req.validatedBody as unknown as StaffGrantsInput;
  const result = await setGrants(
    {
      actorId: String(actor._id),
      sessionVersion: actor.sessionVersion,
      requestId: req.requestId,
    },
    id,
    input,
  );
  res.json(result);
};

export const staffRouter = express.Router();

staffRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

staffRouter.get("/", validateAdmin({ query: listQuerySchema }), readStaffList);

staffRouter.get(
  "/:id/events",
  validateAdmin({ params: paramsSchema, query: eventsQuerySchema }),
  readStaffEvents,
);

staffRouter.get(
  "/:id",
  validateAdmin({ params: paramsSchema, query: emptyQuerySchema }),
  readStaffDetail,
);

staffRouter.post(
  "/:id/grants",
  validateAdmin({ params: paramsSchema, body: grantsBodySchema }),
  requirePlatformWritesEnabled,
  replaceStaffGrants,
);

import type { Request, Response } from "express";
import { AppError } from "../../shared/errors/AppError.js";
import { performAccessAction } from "./accessActions.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import {
  getDetail,
  getOverview,
  listAccounts,
  listAudit,
} from "./admin.service.js";
import type {
  AccountFilters,
  ActionInput,
  AuditFilters,
} from "./admin.types.js";

export const overview = async (_req: Request, res: Response): Promise<void> => {
  res.json(await getOverview());
};

export const accounts = async (req: Request, res: Response): Promise<void> => {
  res.json(await listAccounts(req.validatedQuery as unknown as AccountFilters));
};

export const accountDetail = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const detail = await getDetail(req.validatedParams!.id);
  if (!detail) {
    throw new AppError(ADMIN_ERROR.NOT_FOUND);
  }
  res.json(detail);
};

export const auditEvents = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(await listAudit(req.validatedQuery as unknown as AuditFilters));
};

export const applyAction = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const actor = req.user!;
  const result = await performAccessAction(
    actor._id.toString(),
    actor.sessionVersion,
    req.validatedParams!.id,
    req.validatedBody as unknown as ActionInput,
    req.requestId,
  );
  res.json(result);
};

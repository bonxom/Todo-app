import mongoose from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { AUTH_ERROR } from "../auth/index.js";
import {
  applyAccess,
  countActiveAdmins,
  lockAccess,
  readAccess,
} from "../users/index.js";
import AdminAudit from "./audit.model.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import type {
  ActionInput,
  ActionResult,
  Role,
  Snapshot,
  Status,
} from "./admin.types.js";

interface Transition {
  readonly role: Role;
  readonly status: Status;
  readonly restoredAt?: Date;
}

const resolveTransition = (
  action: ActionInput["action"],
  target: Snapshot,
): Transition | null => {
  switch (action) {
    case "SUSPEND":
      return target.status === "ACTIVE"
        ? { role: target.role, status: "SUSPENDED" }
        : null;
    case "RESTORE":
      return target.status === "SUSPENDED"
        ? { role: target.role, status: "ACTIVE", restoredAt: new Date() }
        : null;
    case "REVOKE_SESSIONS":
      return target.status === "ACTIVE"
        ? { role: target.role, status: target.status }
        : null;
    case "PROMOTE":
      return target.status === "ACTIVE" && target.role === "USER"
        ? { role: "ADMIN", status: target.status }
        : null;
    case "DEMOTE":
      return target.status === "ACTIVE" && target.role === "ADMIN"
        ? { role: "USER", status: target.status }
        : null;
    default:
      return null;
  }
};

export const performAccessAction = async (
  actorId: string,
  sessionVersion: number,
  targetId: string,
  input: ActionInput,
  requestId: string,
): Promise<ActionResult> => {
  if (process.env.ADMIN_WRITES_ENABLED !== "true") {
    throw new AppError(ADMIN_ERROR.FORBIDDEN);
  }
  if (actorId.toLowerCase() === targetId.toLowerCase()) {
    throw new AppError(ADMIN_ERROR.FORBIDDEN);
  }

  return mongoose.connection.transaction(async (session) => {
    await lockAccess(session);

    const actor = await readAccess(actorId, session);
    if (
      !actor ||
      actor.sessionVersion !== sessionVersion ||
      actor.status !== "ACTIVE" ||
      actor.role !== "ADMIN"
    ) {
      throw new AppError(AUTH_ERROR.SESSION_REVOKED);
    }

    const target = await readAccess(targetId, session);
    if (!target) {
      throw new AppError(ADMIN_ERROR.NOT_FOUND);
    }
    if (target.accessRevision !== input.expectedRevision) {
      throw new AppError(ADMIN_ERROR.CONFLICT);
    }

    const transition = resolveTransition(input.action, target);
    if (!transition) {
      throw new AppError(ADMIN_ERROR.CONFLICT);
    }

    if (
      target.role === "ADMIN" &&
      target.status === "ACTIVE" &&
      (transition.role !== "ADMIN" || transition.status !== "ACTIVE")
    ) {
      const activeAdmins = await countActiveAdmins(session);
      if (activeAdmins <= 1) {
        throw new AppError(ADMIN_ERROR.CONFLICT);
      }
    }

    const account = await applyAccess(
      targetId,
      input.expectedRevision,
      transition,
      session,
    );
    if (!account) {
      throw new AppError(ADMIN_ERROR.CONFLICT);
    }

    const event = await AdminAudit.create(
      [
        {
          occurredAt: new Date(),
          actorId: new mongoose.Types.ObjectId(actorId),
          targetId: new mongoose.Types.ObjectId(targetId),
          action: input.action,
          reasonCode: input.reasonCode,
          requestId,
          before: {
            role: target.role,
            status: target.status,
            accessRevision: target.accessRevision,
          },
          after: {
            role: account.role,
            status: account.status,
            accessRevision: account.accessRevision,
          },
        },
      ],
      { session },
    );
    const eventId = String(event[0]._id);

    return { account, eventId };
  });
};

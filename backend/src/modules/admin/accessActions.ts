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
import { appendStaffEvent } from "./staffEvents.js";
import {
  canAdmin,
  effectiveGrant,
  readGrant,
  recoveryAccountIds,
  saveGrant,
  type StaffGrant,
} from "./staffGrants.js";
import type {
  ActionInput,
  ActionResult,
  Role,
  Snapshot,
  Status,
} from "./admin.types.js";

const hasRemainingActiveRecovery = async (
  targetId: string,
  session: mongoose.ClientSession,
): Promise<boolean> => {
  const target = targetId.toLowerCase();
  const seen = new Set<string>();
  const ids = await recoveryAccountIds(session);
  for (const id of ids) {
    const key = id.toLowerCase();
    if (key === target || seen.has(key)) continue;
    seen.add(key);
    const account = await readAccess(id, session);
    if (account && account.role === "ADMIN" && account.status === "ACTIVE") {
      return true;
    }
  }
  return false;
};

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
    const actorGrant = await effectiveGrant(actorId, session);
    if (
      !canAdmin(
        {
          role: actor.role,
          status: actor.status,
          capabilities: actorGrant.capabilities,
          recovery: actorGrant.recovery,
        },
        "accounts.manage",
      )
    ) {
      throw new AppError(ADMIN_ERROR.FORBIDDEN);
    }

    const target = await readAccess(targetId, session);
    if (!target) {
      throw new AppError(ADMIN_ERROR.NOT_FOUND);
    }
    const targetGrant = await readGrant(targetId, session);
    if (targetGrant.recovery && !actorGrant.recovery) {
      throw new AppError(ADMIN_ERROR.FORBIDDEN);
    }
    if (target.role === "ADMIN") {
      const held = new Set(actorGrant.capabilities);
      if (
        !targetGrant.capabilities.every((capability) => held.has(capability))
      ) {
        throw new AppError(ADMIN_ERROR.FORBIDDEN);
      }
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
      targetGrant.recovery &&
      (input.action === "SUSPEND" || input.action === "DEMOTE")
    ) {
      if (!(await hasRemainingActiveRecovery(targetId, session))) {
        throw new AppError(ADMIN_ERROR.LAST_RECOVERY_ADMIN);
      }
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

    const clearGrant =
      input.action === "DEMOTE" ||
      (input.action === "PROMOTE" &&
        (targetGrant.recovery || targetGrant.capabilities.length > 0));
    if (clearGrant) {
      const afterGrant: StaffGrant = {
        capabilities: [],
        recovery: false,
        revision: targetGrant.revision + 1,
      };
      await saveGrant(targetId, afterGrant, session);
      await appendStaffEvent(
        {
          actorId,
          targetId,
          requestId,
          operation: "GRANTS_CLEARED",
          reasonCode: input.reasonCode,
          before: targetGrant,
          after: afterGrant,
        },
        session,
      );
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

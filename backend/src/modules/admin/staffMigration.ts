import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import {
  getAccount,
  lockAccess,
  migrateAdminAccess,
  readAccess,
} from "../users/index.js";
import {
  ensureStaffIndexes,
  readGrant,
  recoveryAccountIds,
  saveGrant,
  STAFF_CAPABILITIES,
  type StaffGrant,
} from "./staffGrants.js";
import { appendStaffEvent, ensureStaffEventIndexes } from "./staffEvents.js";

export interface StaffMigrationResult {
  applied: boolean;
  recoveryIds: string[];
  created: string[];
  updated: string[];
  unchanged: string[];
}

const validateTargets = async (recoveryIds: string[]): Promise<void> => {
  if (!Array.isArray(recoveryIds) || recoveryIds.length === 0) {
    throw new Error("At least one explicit recovery account is required");
  }
  const seen = new Set<string>();
  for (const id of recoveryIds) {
    if (typeof id !== "string" || !mongoose.isObjectIdOrHexString(id)) {
      throw new Error(`Invalid recovery account id: ${String(id)}`);
    }
    const normalized = new mongoose.Types.ObjectId(id).toHexString();
    if (seen.has(normalized)) {
      throw new Error(`Duplicate recovery account id: ${normalized}`);
    }
    seen.add(normalized);
  }
  for (const id of recoveryIds) {
    const account = await getAccount(id);
    if (!account) {
      throw new Error(`Unknown recovery account id: ${id}`);
    }
    if (account.role !== "ADMIN") {
      throw new Error(`Recovery account is not an ADMIN: ${id}`);
    }
    if (account.status !== "ACTIVE") {
      throw new Error(`Recovery account is not ACTIVE: ${id}`);
    }
  }
};

export async function migrateStaffAccess(options: {
  recoveryIds: string[];
  apply: boolean;
}): Promise<StaffMigrationResult> {
  const { apply } = options;
  const recoveryIds = options.recoveryIds;
  await validateTargets(recoveryIds);

  const result: StaffMigrationResult = {
    applied: apply,
    recoveryIds: [...recoveryIds],
    created: [],
    updated: [],
    unchanged: [],
  };

  if (!apply) {
    for (const id of recoveryIds) {
      const current = await readGrant(id);
      if (current.recovery) {
        result.unchanged.push(id);
      } else if (current.revision === 0 && current.capabilities.length === 0) {
        result.created.push(id);
      } else {
        result.updated.push(id);
      }
    }
    return result;
  }

  await migrateAdminAccess();
  await ensureStaffIndexes();
  await ensureStaffEventIndexes();

  const runId = randomUUID();

  await mongoose.connection.transaction(async (session) => {
    await lockAccess(session);

    for (const id of recoveryIds) {
      const account = await readAccess(id, session);
      if (!account || account.role !== "ADMIN" || account.status !== "ACTIVE") {
        throw new Error(`Recovery account is no longer an active ADMIN: ${id}`);
      }
    }

    for (const id of recoveryIds) {
      const current = await readGrant(id, session);
      if (current.recovery) {
        result.unchanged.push(id);
        continue;
      }

      const existed = current.revision > 0 || current.capabilities.length > 0;
      const after: StaffGrant = {
        capabilities: [...STAFF_CAPABILITIES],
        recovery: true,
        revision: existed ? current.revision + 1 : 0,
      };
      await saveGrant(id, after, session);
      await appendStaffEvent(
        {
          actorId: "system:migration",
          targetId: id,
          requestId: `migration:${runId}`,
          operation: "RECOVERY_BOOTSTRAP",
          reasonCode: null,
          before: current,
          after,
        },
        session,
      );
      if (existed) {
        result.updated.push(id);
      } else {
        result.created.push(id);
      }
    }

    const recoveryIdsInDb = await recoveryAccountIds(session);
    let activeRecovery = 0;
    for (const id of recoveryIdsInDb) {
      const account = await readAccess(id, session);
      if (account && account.role === "ADMIN" && account.status === "ACTIVE") {
        activeRecovery += 1;
      }
    }
    if (activeRecovery === 0) {
      throw new Error("Migration would leave no active recovery admin");
    }
  });

  return result;
}

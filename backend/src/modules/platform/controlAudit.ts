import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { AUTH_ERROR } from "../../shared/errors/definitions/authErrors.js";
import { COMMON_ERROR } from "../../shared/errors/commonErrors.js";
import { lockAccess, readAccess } from "../users/index.js";
import { assertStaffAccess } from "../../shared/libs/staffPort.js";
import {
  PLATFORM_COLLECTIONS,
  PLATFORM_GUARD_ID,
  PlatformEvent,
  PlatformGuard,
} from "./control.model.js";
import { ensureAnnouncementIndexes } from "./announcements.js";
import { ensureControlIndexes } from "./controlRevisions.js";

export type PlatformActor = {
  actorId: string;
  sessionVersion: number;
  requestId: string;
};

export type PlatformEventInput = {
  entityType: "ANNOUNCEMENT" | "CONTROL";
  entityId: string;
  operation: string;
  revision: number;
  previousRevision: number | null;
};

export class PlatformGuardUnavailableError extends Error {
  constructor() {
    super(COMMON_ERROR.DATABASE_ERROR.message);
    this.name = "PlatformGuardUnavailableError";
  }
}

export async function lockPlatformGuard(session: ClientSession): Promise<void> {
  const result = await PlatformGuard.updateOne(
    { _id: PLATFORM_GUARD_ID },
    { $inc: { lockVersion: 1 } },
    { session },
  );
  if (result.matchedCount === 0) {
    throw new PlatformGuardUnavailableError();
  }
}

export async function assertPlatformActor(
  actor: PlatformActor,
  session: ClientSession,
): Promise<void> {
  const current = await readAccess(actor.actorId, session);
  if (
    !current ||
    current.sessionVersion !== actor.sessionVersion ||
    current.status !== "ACTIVE" ||
    current.role !== "ADMIN"
  ) {
    throw new AppError(AUTH_ERROR.SESSION_REVOKED);
  }
}

export async function appendPlatformEvent(
  actor: PlatformActor,
  event: PlatformEventInput,
  session: ClientSession,
): Promise<string> {
  const occurredAt = new Date();
  const id = new mongoose.Types.ObjectId();
  await mongoose.connection.collection(PLATFORM_COLLECTIONS.events).insertOne(
    {
      _id: id,
      entityType: event.entityType,
      entityId: event.entityId,
      operation: event.operation,
      revision: event.revision,
      previousRevision: event.previousRevision,
      actorId: actor.actorId,
      requestId: actor.requestId,
      occurredAt,
    },
    { session },
  );
  return String(id);
}

export async function withPlatformWrite<T>(
  actor: PlatformActor,
  capability: string,
  work: (session: ClientSession) => Promise<T>,
): Promise<T> {
  return mongoose.connection.transaction(async (session) => {
    await lockAccess(session);
    await lockPlatformGuard(session);
    await assertPlatformActor(actor, session);
    await assertStaffAccess(actor.actorId, capability, session);
    return work(session);
  });
}

export async function migratePlatform(): Promise<void> {
  try {
    await PlatformGuard.createCollection();
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== 48
    ) {
      throw error;
    }
  }
  await mongoose.connection.transaction(async (session) => {
    await PlatformGuard.updateOne(
      { _id: PLATFORM_GUARD_ID },
      { $setOnInsert: { lockVersion: 0 } },
      { upsert: true, session },
    );
  });
  await PlatformEvent.createIndexes();
  await ensureAnnouncementIndexes();
  await ensureControlIndexes();
}

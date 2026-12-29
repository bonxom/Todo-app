import mongoose from "mongoose";
import {
  assertCurrentSession as assertStoredSession,
  userQueries,
} from "../users/index.js";
import type { IUserDocument } from "../users/index.js";
import { AppError } from "../../shared/errors/AppError.js";
import { getLegacySessionCutoff } from "../../shared/config/env.js";
import { AUTH_ERROR } from "./auth.errors.js";
import { SessionClaimSchema } from "./auth.types.js";

export interface SessionActor {
  id: string;
  sessionVersion: number;
}

export interface SessionClaim {
  kind: "present" | "missing" | "invalid";
  version?: number;
}

export const readSessionClaim = (payload: unknown): SessionClaim => {
  const parsed = SessionClaimSchema.safeParse(payload);
  if (!parsed.success) return { kind: "invalid" };
  return {
    kind: parsed.data.hasVersion ? "present" : "missing",
    version: parsed.data.sessionVersion,
  };
};

export const requireLegacySessionWindow = (): Date => {
  const cutoff = getLegacySessionCutoff();
  if (!cutoff || Date.now() >= cutoff.getTime()) {
    throw new AppError(AUTH_ERROR.SESSION_REVOKED);
  }
  return cutoff;
};

export const verifySessionUser = async (
  id: string,
  sessionVersion: number,
): Promise<IUserDocument> => {
  if (
    !mongoose.isObjectIdOrHexString(id) ||
    !Number.isSafeInteger(sessionVersion) ||
    sessionVersion < 0
  ) {
    throw new AppError(AUTH_ERROR.SESSION_REVOKED);
  }
  const user = await userQueries.findUserByIdForAuth(id);
  if (
    !user ||
    user.status !== "ACTIVE" ||
    user.sessionVersion !== sessionVersion
  ) {
    throw new AppError(AUTH_ERROR.SESSION_REVOKED);
  }
  return user;
};

export const assertCurrentSession = async (
  actor: SessionActor,
): Promise<void> => {
  await assertStoredSession(actor.id, actor.sessionVersion);
};

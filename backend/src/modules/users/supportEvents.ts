import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import {
  SUPPORT_EVENTS_COLLECTION,
  SupportEvent,
  type SupportEventDocument,
} from "./support.model.js";

export type SupportEventOperation =
  | "CONSENT_GRANTED"
  | "CONSENT_REVOKED"
  | "DIAGNOSTICS_READ"
  | "DIAGNOSTICS_DENIED";

export type SupportEventReason =
  | "ACTIVE"
  | "EXPIRED"
  | "REVOKED"
  | "STAFF_INELIGIBLE"
  | "OWNER_INACTIVE"
  | "FEATURE_DISABLED"
  | "STAFF_MISMATCH"
  | "TARGET_MISMATCH";

export type SupportEventOutcome = "ALLOWED" | "DENIED";

export interface SupportEventInput {
  actorId: string;
  ownerId: string | null;
  staffId: string | null;
  consentId: string | null;
  requestId: string;
  operation: SupportEventOperation;
  reason: SupportEventReason;
  outcome: SupportEventOutcome;
}

const OPERATIONS: Record<string, true> = {
  CONSENT_GRANTED: true,
  CONSENT_REVOKED: true,
  DIAGNOSTICS_READ: true,
  DIAGNOSTICS_DENIED: true,
};

const REASONS: Record<string, true> = {
  ACTIVE: true,
  EXPIRED: true,
  REVOKED: true,
  STAFF_INELIGIBLE: true,
  OWNER_INACTIVE: true,
  FEATURE_DISABLED: true,
  STAFF_MISMATCH: true,
  TARGET_MISMATCH: true,
};

const toObjectId = (value: string): mongoose.Types.ObjectId => {
  if (!mongoose.isObjectIdOrHexString(value)) {
    throw new Error("Invalid support event account id");
  }
  return new mongoose.Types.ObjectId(value);
};

const toNullableObjectId = (
  value: string | null,
): mongoose.Types.ObjectId | null => {
  if (value === null) return null;
  return toObjectId(value);
};

const invalid = (): Error => new Error("Invalid support event");

export const appendSupportEvent = async (
  event: SupportEventInput,
  session?: ClientSession,
): Promise<string> => {
  if (!event || typeof event !== "object") throw invalid();
  if (
    typeof event.actorId !== "string" ||
    !mongoose.isObjectIdOrHexString(event.actorId)
  ) {
    throw invalid();
  }
  if (
    typeof event.requestId !== "string" ||
    event.requestId.length === 0 ||
    event.requestId.length > 512
  ) {
    throw invalid();
  }
  if (
    typeof event.operation !== "string" ||
    !Object.hasOwn(OPERATIONS, event.operation) ||
    typeof event.reason !== "string" ||
    !Object.hasOwn(REASONS, event.reason) ||
    (event.outcome !== "ALLOWED" && event.outcome !== "DENIED")
  ) {
    throw invalid();
  }
  const actorId = toObjectId(event.actorId);
  const ownerId = toNullableObjectId(event.ownerId);
  const staffId = toNullableObjectId(event.staffId);
  const consentId = toNullableObjectId(event.consentId);
  const occurredAt = new Date();
  const id = new mongoose.Types.ObjectId();
  const document: SupportEventDocument = {
    _id: id,
    occurredAt,
    actorId,
    ownerId,
    staffId,
    consentId,
    requestId: event.requestId,
    operation: event.operation,
    reason: event.reason,
    outcome: event.outcome,
  };
  await mongoose.connection
    .collection<SupportEventDocument>(SUPPORT_EVENTS_COLLECTION)
    .insertOne(document, session ? { session } : {});
  return id.toHexString();
};

export const ensureSupportEventIndexes = async (): Promise<void> => {
  await SupportEvent.createIndexes();
};

import mongoose, { Schema } from "mongoose";

export const SUPPORT_SCOPE = "SYNC_DIAGNOSTICS" as const;
export type SupportScope = typeof SUPPORT_SCOPE;

export const SUPPORT_CONSENTS_COLLECTION = "support_consents";
export const SUPPORT_EVENTS_COLLECTION = "support_events";
export const SUPPORT_GUARD_COLLECTION = "support_guard";
export const SUPPORT_GUARD_ID = "support";

export const SUPPORT_CONSENT_TTL_MS = 900_000;
export const SUPPORT_RETENTION_SECONDS = 31_536_000;
export const SUPPORT_RETENTION_MS = SUPPORT_RETENTION_SECONDS * 1000;

export interface SupportConsentDocument {
  _id: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  staffId: mongoose.Types.ObjectId;
  staffEmail: string;
  scope: SupportScope;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revision: number;
}

export interface SupportGuardDocument {
  _id: string;
  lockVersion: number;
}

export interface SupportEventDocument {
  _id: mongoose.Types.ObjectId;
  occurredAt: Date;
  actorId: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId | null;
  staffId: mongoose.Types.ObjectId | null;
  consentId: mongoose.Types.ObjectId | null;
  requestId: string;
  operation: string;
  reason: string;
  outcome: "ALLOWED" | "DENIED";
}

const consentSchema = new Schema<SupportConsentDocument>(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true },
    staffId: { type: Schema.Types.ObjectId, required: true },
    staffEmail: { type: String, required: true },
    scope: { type: String, enum: [SUPPORT_SCOPE], required: true },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revision: { type: Number, min: 0, default: 0 },
  },
  {
    collection: SUPPORT_CONSENTS_COLLECTION,
    versionKey: false,
    timestamps: false,
    bufferCommands: false,
  },
);

consentSchema.index(
  { ownerId: 1, createdAt: -1 },
  { name: "support_consents_owner_newest" },
);
consentSchema.index(
  { staffId: 1, expiresAt: 1 },
  { name: "support_consents_staff_expiry" },
);
consentSchema.index(
  { expiresAt: 1 },
  {
    expireAfterSeconds: SUPPORT_RETENTION_SECONDS,
    name: "support_consents_ttl",
  },
);

const guardSchema = new Schema<SupportGuardDocument>(
  {
    _id: { type: String, required: true },
    lockVersion: { type: Number, default: 0 },
  },
  {
    collection: SUPPORT_GUARD_COLLECTION,
    versionKey: false,
    timestamps: false,
    bufferCommands: false,
  },
);

const eventSchema = new Schema<SupportEventDocument>(
  {
    occurredAt: { type: Date, required: true },
    actorId: { type: Schema.Types.ObjectId, required: true },
    ownerId: { type: Schema.Types.ObjectId, default: null },
    staffId: { type: Schema.Types.ObjectId, default: null },
    consentId: { type: Schema.Types.ObjectId, default: null },
    requestId: { type: String, required: true },
    operation: {
      type: String,
      enum: [
        "CONSENT_GRANTED",
        "CONSENT_REVOKED",
        "DIAGNOSTICS_READ",
        "DIAGNOSTICS_DENIED",
      ],
      required: true,
    },
    reason: {
      type: String,
      enum: [
        "ACTIVE",
        "EXPIRED",
        "REVOKED",
        "STAFF_INELIGIBLE",
        "OWNER_INACTIVE",
        "FEATURE_DISABLED",
        "STAFF_MISMATCH",
        "TARGET_MISMATCH",
      ],
      required: true,
    },
    outcome: { type: String, enum: ["ALLOWED", "DENIED"], required: true },
  },
  {
    collection: SUPPORT_EVENTS_COLLECTION,
    versionKey: false,
    timestamps: false,
    bufferCommands: false,
  },
);

eventSchema.index(
  { occurredAt: 1 },
  {
    expireAfterSeconds: SUPPORT_RETENTION_SECONDS,
    name: "support_events_ttl_365d",
  },
);

const existing = <T>(name: string): mongoose.Model<T> | undefined =>
  mongoose.models[name] as mongoose.Model<T> | undefined;

export const SupportConsent =
  existing<SupportConsentDocument>("SupportConsent") ??
  mongoose.model<SupportConsentDocument>("SupportConsent", consentSchema);

export const SupportGuard =
  existing<SupportGuardDocument>("SupportGuard") ??
  mongoose.model<SupportGuardDocument>("SupportGuard", guardSchema);

export const SupportEvent =
  existing<SupportEventDocument>("SupportEvent") ??
  mongoose.model<SupportEventDocument>("SupportEvent", eventSchema);

export default SupportConsent;

import mongoose, { Schema, model } from "mongoose";
import type { ClientSession, Types } from "mongoose";

const quotaGuardSchema = new Schema(
  {
    _id: { type: Schema.Types.ObjectId, required: true },
    serial: { type: Number, required: true, default: 0, min: 0 },
  },
  {
    collection: "ai_quota_guards",
    versionKey: false,
    strict: true,
    strictQuery: true,
    bufferCommands: false,
    timestamps: false,
  },
);

const quotaPolicySchema = new Schema(
  {
    _id: { type: Schema.Types.ObjectId, required: true },
    overrideLimit: { type: Number, default: null },
    revision: { type: Number, required: true, default: 0, min: 0 },
    updatedAt: { type: Date, required: true, default: Date.now },
  },
  {
    collection: "ai_quota_policies",
    versionKey: false,
    strict: true,
    strictQuery: true,
    bufferCommands: false,
    timestamps: false,
  },
);

const quotaDailySchema = new Schema(
  {
    _id: { type: String, required: true },
    ownerId: { type: Schema.Types.ObjectId, required: true },
    day: { type: String, required: true },
    used: { type: Number, required: true, default: 0, min: 0 },
    wouldDeny: { type: Number, required: true, default: 0, min: 0 },
    updatedAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  {
    collection: "ai_quota_daily",
    versionKey: false,
    strict: true,
    strictQuery: true,
    bufferCommands: false,
    timestamps: false,
  },
);

const quotaReservationSchema = new Schema(
  {
    _id: { type: String, required: true },
    ownerId: { type: Schema.Types.ObjectId, required: true },
    groupId: { type: String, required: true },
    day: { type: String, required: true },
    status: {
      type: String,
      required: true,
      enum: ["reserved", "consumed", "released", "denied"],
      default: "reserved",
    },
    createdAt: { type: Date, required: true, default: Date.now },
    updatedAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  {
    collection: "ai_quota_reservations",
    versionKey: false,
    strict: true,
    strictQuery: true,
    bufferCommands: false,
    timestamps: false,
  },
);

const quotaOverrideSchema = new Schema(
  {
    overrideLimit: { type: Number, default: null },
  },
  { _id: false, strict: true },
);

const quotaAuditSchema = new Schema(
  {
    _id: { type: String, required: true },
    occurredAt: { type: Date, required: true, default: Date.now },
    actorId: { type: Schema.Types.ObjectId, required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    requestId: { type: String, required: true },
    action: {
      type: String,
      required: true,
      enum: ["SET_OVERRIDE", "CLEAR_OVERRIDE"],
    },
    reasonCode: {
      type: String,
      required: true,
      enum: [
        "SUPPORT_REQUEST",
        "SECURITY",
        "POLICY",
        "STAFF_CHANGE",
        "CORRECTION",
      ],
    },
    revision: { type: Number, required: true, min: 0 },
    before: { type: quotaOverrideSchema, required: true },
    after: { type: quotaOverrideSchema, required: true },
  },
  {
    collection: "ai_quota_audit_events",
    versionKey: false,
    strict: true,
    strictQuery: true,
    bufferCommands: false,
    timestamps: false,
  },
);

quotaPolicySchema.index(
  { updatedAt: -1, _id: -1 },
  { name: "quota_policy_override_list" },
);
quotaDailySchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: "quota_daily_retention_90d" },
);
quotaReservationSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: "quota_reservation_retention_90d" },
);
quotaAuditSchema.index(
  { occurredAt: 1 },
  {
    expireAfterSeconds: 365 * 24 * 60 * 60,
    name: "quota_audit_retention_365d",
  },
);

export const QuotaGuard = model("AiQuotaGuard", quotaGuardSchema);
export const QuotaPolicy = model("AiQuotaPolicy", quotaPolicySchema);
export const QuotaDaily = model("AiQuotaDaily", quotaDailySchema);
export const QuotaReservation = model(
  "AiQuotaReservation",
  quotaReservationSchema,
);
export const QuotaAudit = model("AiQuotaAudit", quotaAuditSchema);

export async function ensureQuotaIndexes(): Promise<void> {
  await Promise.all([
    QuotaGuard.createIndexes(),
    QuotaPolicy.createIndexes(),
    QuotaDaily.createIndexes(),
    QuotaReservation.createIndexes(),
    QuotaAudit.createIndexes(),
  ]);
}

export async function cleanupQuotaForUser(
  ownerId: string | Types.ObjectId,
  session?: ClientSession,
): Promise<void> {
  const id =
    typeof ownerId === "string"
      ? new mongoose.Types.ObjectId(ownerId)
      : ownerId;
  const options = session ? { session } : {};
  // Quota audit metadata is retained for 365 days and is intentionally not deleted.
  await QuotaGuard.deleteOne({ _id: id }, options);
  await QuotaPolicy.deleteOne({ _id: id }, options);
  await QuotaDaily.deleteMany({ ownerId: id }, options);
  await QuotaReservation.deleteMany({ ownerId: id }, options);
}

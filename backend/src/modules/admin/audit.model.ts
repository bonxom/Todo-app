import mongoose, { Schema } from "mongoose";
import type { Action, Reason, Snapshot } from "./admin.types.js";

export interface IAdminAudit {
  occurredAt: Date;
  actorId: mongoose.Types.ObjectId;
  targetId: mongoose.Types.ObjectId;
  requestId: string;
  action: Action;
  reasonCode: Reason;
  before: Snapshot;
  after: Snapshot;
}

const snapshotSchema = new Schema<Snapshot>(
  {
    role: { type: String, enum: ["USER", "ADMIN"], required: true },
    status: { type: String, enum: ["ACTIVE", "SUSPENDED"], required: true },
    accessRevision: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const auditSchema = new Schema<IAdminAudit>(
  {
    occurredAt: { type: Date, required: true, default: Date.now },
    actorId: { type: Schema.Types.ObjectId, required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    requestId: { type: String, required: true },
    action: {
      type: String,
      enum: ["SUSPEND", "RESTORE", "REVOKE_SESSIONS", "PROMOTE", "DEMOTE"],
      required: true,
    },
    reasonCode: {
      type: String,
      enum: [
        "SUPPORT_REQUEST",
        "SECURITY",
        "POLICY",
        "STAFF_CHANGE",
        "CORRECTION",
      ],
      required: true,
    },
    before: { type: snapshotSchema, required: true },
    after: { type: snapshotSchema, required: true },
  },
  {
    collection: "admin_audit_events",
    versionKey: false,
    timestamps: false,
  },
);

auditSchema.index({ occurredAt: -1, _id: -1 }, { name: "audit_newest" });
auditSchema.index(
  { actorId: 1, occurredAt: -1, _id: -1 },
  { name: "audit_actor_time" },
);
auditSchema.index(
  { targetId: 1, occurredAt: -1, _id: -1 },
  { name: "audit_target_time" },
);
auditSchema.index(
  { action: 1, occurredAt: -1, _id: -1 },
  { name: "audit_action_time" },
);
auditSchema.index(
  { occurredAt: 1 },
  { expireAfterSeconds: 365 * 24 * 60 * 60, name: "audit_retention_365d" },
);

const AdminAudit = mongoose.model<IAdminAudit>("AdminAudit", auditSchema);
export default AdminAudit;

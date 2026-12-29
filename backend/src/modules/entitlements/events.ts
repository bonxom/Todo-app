import mongoose, { Schema } from "mongoose";
import type { ClientSession } from "mongoose";

export type PlanReason =
  "SUPPORT_REQUEST" | "SECURITY" | "POLICY" | "STAFF_CHANGE" | "CORRECTION";

export type PlanEvent = {
  id: string;
  occurredAt: string;
  actorId: string;
  targetId: string;
  action: "SET_PLAN";
  reasonCode: PlanReason;
  requestId: string;
  before: { plan: "FREE" | "PRO"; planRevision: number };
  after: { plan: "FREE" | "PRO"; planRevision: number };
};

export interface PlanEventInput {
  occurredAt: Date;
  actorId: string;
  targetId: string;
  requestId: string;
  reasonCode: PlanReason;
  before: { plan: "FREE" | "PRO"; planRevision: number };
  after: { plan: "FREE" | "PRO"; planRevision: number };
}

export const PLAN_REASONS: readonly PlanReason[] = [
  "SUPPORT_REQUEST",
  "SECURITY",
  "POLICY",
  "STAFF_CHANGE",
  "CORRECTION",
];

const PLAN_EVENT_RETENTION_SECONDS = 365 * 24 * 60 * 60;
const RECENT_PLAN_EVENT_LIMIT = 10;
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const planSnapshotSchema = new Schema(
  {
    plan: { type: String, enum: ["FREE", "PRO"], required: true },
    planRevision: { type: Number, required: true, min: 0 },
  },
  { _id: false, strict: true },
);

const planEventSchema = new Schema(
  {
    occurredAt: { type: Date, required: true, default: Date.now },
    actorId: { type: Schema.Types.ObjectId, required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    requestId: { type: String, required: true },
    action: {
      type: String,
      required: true,
      enum: ["SET_PLAN"],
      default: "SET_PLAN",
    },
    reasonCode: { type: String, required: true, enum: PLAN_REASONS },
    before: { type: planSnapshotSchema, required: true },
    after: { type: planSnapshotSchema, required: true },
  },
  {
    collection: "account_entitlement_events",
    versionKey: false,
    strict: true,
    strictQuery: true,
    bufferCommands: false,
    timestamps: false,
  },
);

planEventSchema.index(
  { targetId: 1, occurredAt: -1, _id: -1 },
  { name: "plan_events_target_time" },
);
planEventSchema.index(
  { occurredAt: 1 },
  {
    expireAfterSeconds: PLAN_EVENT_RETENTION_SECONDS,
    name: "plan_events_retention_365d",
  },
);

const PlanEventModel =
  (mongoose.models.PlanEvent as mongoose.Model<Record<string, unknown>>) ??
  mongoose.model("PlanEvent", planEventSchema);

export async function appendPlanEvent(
  input: PlanEventInput,
  session: ClientSession,
): Promise<string> {
  const id = new mongoose.Types.ObjectId();
  await PlanEventModel.create(
    [
      {
        _id: id,
        occurredAt: input.occurredAt,
        actorId: new mongoose.Types.ObjectId(input.actorId),
        targetId: new mongoose.Types.ObjectId(input.targetId),
        requestId: input.requestId,
        action: "SET_PLAN",
        reasonCode: input.reasonCode,
        before: input.before,
        after: input.after,
      },
    ],
    { session },
  );
  return id.toHexString();
}

interface RawPlanEvent {
  _id: mongoose.Types.ObjectId | string;
  occurredAt: Date;
  actorId: mongoose.Types.ObjectId | string;
  targetId: mongoose.Types.ObjectId | string;
  requestId: string;
  action: "SET_PLAN";
  reasonCode: PlanReason;
  before: { plan: "FREE" | "PRO"; planRevision: number };
  after: { plan: "FREE" | "PRO"; planRevision: number };
}

const toPlanEvent = (row: RawPlanEvent): PlanEvent => ({
  id: String(row._id),
  occurredAt:
    row.occurredAt instanceof Date
      ? row.occurredAt.toISOString()
      : new Date(row.occurredAt).toISOString(),
  actorId: String(row.actorId),
  targetId: String(row.targetId),
  action: "SET_PLAN",
  reasonCode: row.reasonCode,
  requestId: row.requestId,
  before: {
    plan: row.before.plan,
    planRevision: row.before.planRevision,
  },
  after: {
    plan: row.after.plan,
    planRevision: row.after.planRevision,
  },
});

export async function listPlanEvents(
  targetId: string,
  limit: number = RECENT_PLAN_EVENT_LIMIT,
): Promise<PlanEvent[]> {
  if (!OBJECT_ID_PATTERN.test(targetId)) return [];
  const bounded = Math.min(Math.max(Math.trunc(limit), 1), 100);
  const rows = (await PlanEventModel.find({
    targetId: new mongoose.Types.ObjectId(targetId),
  })
    .sort({ occurredAt: -1, _id: -1 })
    .limit(bounded)
    .lean()) as unknown as RawPlanEvent[];
  return rows.map(toPlanEvent);
}

export async function ensurePlanEventIndexes(): Promise<void> {
  await PlanEventModel.createIndexes();
}

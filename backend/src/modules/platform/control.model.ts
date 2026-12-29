import mongoose, { Schema } from "mongoose";
import type { ControlKey, Rollout } from "./controlRegistry.js";

export const PLATFORM_GUARD_ID = "platform";
export const PLATFORM_COLLECTIONS = {
  announcements: "platform_announcements",
  announcementRevisions: "platform_announcement_revisions",
  controlHeads: "platform_control_heads",
  controlRevisions: "platform_control_revisions",
  events: "platform_events",
  guard: "platform_guard",
} as const;

export interface PlatformGuardDocument {
  _id: string;
  lockVersion: number;
}

export interface ControlRevisionDocument {
  _id: string;
  key: ControlKey;
  revision: number;
  value: boolean | number;
  rollout: Rollout;
  createdAt: Date;
  actorId: string;
  previousRevision: number | null;
}

export interface ControlHeadDocument {
  _id: ControlKey;
  revision: number;
  value: boolean | number;
  rollout: Rollout;
  updatedAt: Date;
  updatedBy: string;
}

export interface PlatformEventDocument {
  _id: mongoose.Types.ObjectId;
  entityType: "ANNOUNCEMENT" | "CONTROL";
  entityId: string;
  operation: string;
  revision: number;
  previousRevision: number | null;
  actorId: string;
  requestId: string;
  occurredAt: Date;
}

const rolloutSchema = new Schema<Rollout>(
  {
    mode: { type: String, enum: ["ALL", "GROUP"], required: true },
    groupCount: { type: Number },
    activeGroups: { type: [Number], default: undefined },
  },
  { _id: false, strict: true },
);

const guardSchema = new Schema<PlatformGuardDocument>(
  {
    _id: { type: String, required: true },
    lockVersion: { type: Number, default: 0 },
  },
  {
    collection: PLATFORM_COLLECTIONS.guard,
    versionKey: false,
    timestamps: false,
    bufferCommands: false,
  },
);

const controlRevisionSchema = new Schema<ControlRevisionDocument>(
  {
    _id: { type: String, required: true },
    key: { type: String, required: true },
    revision: { type: Number, required: true, min: 1 },
    value: { type: Schema.Types.Mixed, required: true },
    rollout: { type: rolloutSchema, required: true },
    createdAt: { type: Date, required: true },
    actorId: { type: String, required: true },
    previousRevision: { type: Number, default: null },
  },
  {
    collection: PLATFORM_COLLECTIONS.controlRevisions,
    versionKey: false,
    timestamps: false,
    bufferCommands: false,
  },
);

controlRevisionSchema.index(
  { key: 1, revision: -1 },
  { name: "control_revisions_key_revision" },
);

const controlHeadSchema = new Schema<ControlHeadDocument>(
  {
    _id: { type: String, required: true },
    revision: { type: Number, required: true, min: 1 },
    value: { type: Schema.Types.Mixed, required: true },
    rollout: { type: rolloutSchema, required: true },
    updatedAt: { type: Date, required: true },
    updatedBy: { type: String, required: true },
  },
  {
    collection: PLATFORM_COLLECTIONS.controlHeads,
    versionKey: false,
    timestamps: false,
    bufferCommands: false,
  },
);

const eventSchema = new Schema<PlatformEventDocument>(
  {
    entityType: {
      type: String,
      enum: ["ANNOUNCEMENT", "CONTROL"],
      required: true,
    },
    entityId: { type: String, required: true },
    operation: { type: String, required: true },
    revision: { type: Number, required: true, min: 1 },
    previousRevision: { type: Number, default: null },
    actorId: { type: String, required: true },
    requestId: { type: String, required: true },
    occurredAt: { type: Date, required: true, default: Date.now },
  },
  {
    collection: PLATFORM_COLLECTIONS.events,
    versionKey: false,
    timestamps: false,
    bufferCommands: false,
  },
);

eventSchema.index(
  { occurredAt: 1 },
  { expireAfterSeconds: 365 * 24 * 60 * 60, name: "platform_event_ttl_365d" },
);
eventSchema.index(
  { entityType: 1, entityId: 1, revision: 1 },
  { name: "platform_event_entity_revision" },
);

const existing = <T>(name: string): mongoose.Model<T> | undefined =>
  mongoose.models[name] as mongoose.Model<T> | undefined;

export const PlatformGuard =
  existing<PlatformGuardDocument>("PlatformGuard") ??
  mongoose.model<PlatformGuardDocument>("PlatformGuard", guardSchema);

export const ControlRevision =
  existing<ControlRevisionDocument>("PlatformControlRevision") ??
  mongoose.model<ControlRevisionDocument>(
    "PlatformControlRevision",
    controlRevisionSchema,
  );

export const ControlHead =
  existing<ControlHeadDocument>("PlatformControlHead") ??
  mongoose.model<ControlHeadDocument>("PlatformControlHead", controlHeadSchema);

export const PlatformEvent =
  existing<PlatformEventDocument>("PlatformEvent") ??
  mongoose.model<PlatformEventDocument>("PlatformEvent", eventSchema);
export async function ensureControlIndexes(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("database_unavailable");
  for (const name of [
    PLATFORM_COLLECTIONS.guard,
    PLATFORM_COLLECTIONS.controlHeads,
    PLATFORM_COLLECTIONS.controlRevisions,
    PLATFORM_COLLECTIONS.events,
    PLATFORM_COLLECTIONS.announcements,
    PLATFORM_COLLECTIONS.announcementRevisions,
  ]) {
    try {
      await db.createCollection(name);
    } catch (error) {
      if (
        !(error instanceof Error) ||
        (error as { code?: number }).code !== 48
      ) {
        throw error;
      }
    }
  }
  await PlatformGuard.updateOne(
    { _id: PLATFORM_GUARD_ID },
    { $setOnInsert: { lockVersion: 0 } },
    { upsert: true },
  );
  await Promise.all([
    ControlRevision.createIndexes(),
    ControlHead.createIndexes(),
    PlatformEvent.createIndexes(),
  ]);
}

import mongoose, { Schema } from "mongoose";
import type { Types } from "mongoose";

export type AnnouncementStatus = "DRAFT" | "PUBLISHED" | "WITHDRAWN";
export type AnnouncementAudience = "ALL" | "FREE" | "PRO";

export interface StoredAnnouncement {
  _id: Types.ObjectId;
  revision: number;
  status: AnnouncementStatus;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  startsAt: Date;
  endsAt: Date;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
  withdrawnAt: Date | null;
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
}

export interface StoredAnnouncementRevision {
  _id: Types.ObjectId;
  announcementId: Types.ObjectId;
  revision: number;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  startsAt: Date;
  endsAt: Date;
  createdAt: Date;
  createdBy: Types.ObjectId;
}

const announcementSchema = new Schema<StoredAnnouncement>(
  {
    revision: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ["DRAFT", "PUBLISHED", "WITHDRAWN"],
      required: true,
    },
    title: { type: String, required: true },
    body: { type: String, required: true },
    audience: {
      type: String,
      enum: ["ALL", "FREE", "PRO"],
      required: true,
    },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
    publishedAt: { type: Date, default: null },
    withdrawnAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    updatedBy: { type: Schema.Types.ObjectId, required: true },
  },
  {
    collection: "platform_announcements",
    versionKey: false,
    timestamps: false,
  },
);

announcementSchema.index(
  { status: 1, publishedAt: -1, _id: -1 },
  { name: "platform_announcements_published" },
);
announcementSchema.index(
  { createdAt: -1, _id: -1 },
  { name: "platform_announcements_newest" },
);

const revisionSchema = new Schema<StoredAnnouncementRevision>(
  {
    announcementId: { type: Schema.Types.ObjectId, required: true },
    revision: { type: Number, required: true, min: 1 },
    title: { type: String, required: true },
    body: { type: String, required: true },
    audience: {
      type: String,
      enum: ["ALL", "FREE", "PRO"],
      required: true,
    },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    createdAt: { type: Date, required: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
  },
  {
    collection: "platform_announcement_revisions",
    versionKey: false,
    timestamps: false,
  },
);

revisionSchema.index(
  { announcementId: 1, revision: 1 },
  { name: "platform_announcement_revision_unique", unique: true },
);

export const AnnouncementModel =
  mongoose.models.PlatformAnnouncement ??
  mongoose.model<StoredAnnouncement>(
    "PlatformAnnouncement",
    announcementSchema,
  );

export const AnnouncementRevisionModel =
  mongoose.models.PlatformAnnouncementRevision ??
  mongoose.model<StoredAnnouncementRevision>(
    "PlatformAnnouncementRevision",
    revisionSchema,
  );

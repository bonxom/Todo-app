import express from "express";
import mongoose from "mongoose";
import type { Request, Response } from "express";
import { AppError } from "../../shared/errors/AppError.js";
import { AUTH_ERROR } from "../../shared/errors/definitions/authErrors.js";
import { decodeCursor, encodeCursor } from "../users/index.js";
import {
  AnnouncementModel,
  AnnouncementRevisionModel,
} from "./announcement.model.js";
import type {
  AnnouncementAudience,
  AnnouncementStatus,
  StoredAnnouncement,
  StoredAnnouncementRevision,
} from "./announcement.model.js";
import {
  appendPlatformEvent,
  withPlatformWrite,
  type PlatformActor,
} from "./controlAudit.js";

export type AccountPlan = "FREE" | "PRO";
export type PlanResolver = (ownerId: string) => Promise<AccountPlan>;

export type Announcement = {
  id: string;
  revision: number;
  status: AnnouncementStatus;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  startsAt: string;
  endsAt: string;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  withdrawnAt: string | null;
};

export type PublicAnnouncement = {
  id: string;
  revision: number;
  title: string;
  body: string;
  startsAt: string;
  endsAt: string;
  publishedAt: string | null;
};

export type AnnouncementSaveInput = {
  id?: string;
  expectedRevision?: number;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  startsAt: string;
  endsAt: string;
};

export type AnnouncementActionInput = {
  action: "PUBLISH" | "WITHDRAW";
  expectedRevision: number;
};

export type AnnouncementPage = {
  items: Announcement[];
  nextCursor: string | null;
};

const PLATFORM_ERROR = {
  INVALID: {
    code: "PLATFORM_0001",
    message: "Invalid announcement request",
    statusCode: 400,
  },
  NOT_FOUND: {
    code: "PLATFORM_0003",
    message: "Announcement not found",
    statusCode: 404,
  },
  CONFLICT: {
    code: "PLATFORM_0004",
    message: "Announcement state conflict",
    statusCode: 409,
  },
  UNAVAILABLE: {
    code: "PLATFORM_0005",
    message: "Platform service unavailable",
    statusCode: 503,
  },
} as const;

const DEFAULT_LIMIT = 25;
const PERSONAL_LIMIT = 20;
const ANNOUNCEMENT_CURSOR_RESOURCE = "announcements";
const ANNOUNCEMENT_COLLECTION = "platform_announcements";
const ANNOUNCEMENT_REVISION_COLLECTION = "platform_announcement_revisions";

let planResolver: PlanResolver = async () => "FREE";

export const configurePlanResolver = (resolver: PlanResolver): void => {
  planResolver = resolver;
};

const announcements = () =>
  mongoose.connection.collection<StoredAnnouncement>(ANNOUNCEMENT_COLLECTION);

const announcementRevisions = () =>
  mongoose.connection.collection<StoredAnnouncementRevision>(
    ANNOUNCEMENT_REVISION_COLLECTION,
  );

const toIso = (value: Date | string): string => {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString();
};

const toNullableIso = (
  value: Date | string | null | undefined,
): string | null => {
  if (value === null || value === undefined) return null;
  return toIso(value);
};

const toAnnouncement = (row: StoredAnnouncement): Announcement => ({
  id: String(row._id),
  revision: row.revision,
  status: row.status,
  title: row.title,
  body: row.body,
  audience: row.audience,
  startsAt: toIso(row.startsAt),
  endsAt: toIso(row.endsAt),
  createdAt: toIso(row.createdAt),
  updatedAt: toIso(row.updatedAt),
  publishedAt: toNullableIso(row.publishedAt),
  withdrawnAt: toNullableIso(row.withdrawnAt),
});

const toPublicAnnouncement = (row: StoredAnnouncement): PublicAnnouncement => ({
  id: String(row._id),
  revision: row.revision,
  title: row.title,
  body: row.body,
  startsAt: toIso(row.startsAt),
  endsAt: toIso(row.endsAt),
  publishedAt: toNullableIso(row.publishedAt),
});

type VisibilityInput = {
  status: AnnouncementStatus | string;
  audience: AnnouncementAudience | string;
  startsAt: Date | string;
  endsAt: Date | string;
};

export const visibleTo = (
  announcement: VisibilityInput,
  account: { id: string; plan: AccountPlan },
  now: Date,
): boolean => {
  if (announcement.status !== "PUBLISHED") return false;
  const startsAt = new Date(announcement.startsAt).getTime();
  const endsAt = new Date(announcement.endsAt).getTime();
  const at = now.getTime();
  if (!(startsAt <= at && at < endsAt)) return false;
  if (announcement.audience === "ALL") return true;
  return announcement.audience === account.plan;
};

const WRITES_DISABLED = {
  code: "ADMIN_WRITES_DISABLED",
  message: "Admin changes are disabled.",
  statusCode: 503,
} as const;

const requireWrites = (): void => {
  if (process.env.ADMIN_WRITES_ENABLED !== "true") {
    throw new AppError(WRITES_DISABLED);
  }
};

const parseDate = (value: string): Date => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(PLATFORM_ERROR.INVALID);
  }
  return parsed;
};

const assertPeriod = (startsAt: Date, endsAt: Date): void => {
  if (!(startsAt.getTime() < endsAt.getTime())) {
    throw new AppError(PLATFORM_ERROR.INVALID);
  }
};

export const ensureAnnouncementIndexes = async (): Promise<void> => {
  const db = mongoose.connection.db;
  if (!db) throw new Error("database_unavailable");
  for (const name of [
    ANNOUNCEMENT_COLLECTION,
    ANNOUNCEMENT_REVISION_COLLECTION,
  ]) {
    try {
      await db.createCollection(name);
    } catch (error: unknown) {
      const isExistingNamespace =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === 48;
      if (!isExistingNamespace) {
        throw error;
      }
    }
  }
  await Promise.all([
    AnnouncementModel.createIndexes(),
    AnnouncementRevisionModel.createIndexes(),
  ]);
};

export const listVisibleAnnouncements = async (
  ownerId: string,
): Promise<{ items: PublicAnnouncement[]; asOf: string }> => {
  const now = new Date();
  let allowedAudiences: AnnouncementAudience[] = ["ALL"];
  try {
    const plan = await planResolver(ownerId);
    allowedAudiences = plan === "PRO" ? ["ALL", "PRO"] : ["ALL", "FREE"];
  } catch {
    console.error({
      event: "announcement_plan_resolution_failed",
      code: "plan_unavailable",
    });
  }
  const rows = (await announcements()
    .find({
      status: "PUBLISHED",
      startsAt: { $lte: now },
      endsAt: { $gt: now },
      audience: { $in: allowedAudiences },
    })
    .sort({ publishedAt: -1, _id: -1 })
    .limit(PERSONAL_LIMIT)
    .toArray()) as unknown as StoredAnnouncement[];
  return {
    items: rows.map(toPublicAnnouncement),
    asOf: now.toISOString(),
  };
};

export const listAnnouncements = async (filters: {
  cursor?: string;
  limit?: number;
}): Promise<AnnouncementPage> => {
  const limit = filters.limit ?? DEFAULT_LIMIT;
  const cursor = decodeCursor(ANNOUNCEMENT_CURSOR_RESOURCE, {}, filters.cursor);
  const conditions: Record<string, unknown>[] = [];
  if (cursor) {
    const cursorId = new mongoose.Types.ObjectId(cursor.id);
    conditions.push({
      $or: [
        { createdAt: { $lt: cursor.at } },
        { createdAt: cursor.at, _id: { $lt: cursorId } },
      ],
    });
  }
  const query: Record<string, unknown> =
    conditions.length === 0
      ? {}
      : conditions.length === 1
        ? conditions[0]
        : { $and: conditions };
  const rows = (await announcements()
    .find(query)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .toArray()) as unknown as StoredAnnouncement[];
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor(
          ANNOUNCEMENT_CURSOR_RESOURCE,
          {},
          last.createdAt,
          String(last._id),
        )
      : null;
  return { items: pageRows.map(toAnnouncement), nextCursor };
};

const saveRevisionSnapshot = async (
  session: mongoose.ClientSession,
  announcementId: mongoose.Types.ObjectId,
  revision: number,
  fields: {
    title: string;
    body: string;
    audience: AnnouncementAudience;
    startsAt: Date;
    endsAt: Date;
  },
  createdAt: Date,
  createdBy: mongoose.Types.ObjectId,
): Promise<void> => {
  await announcementRevisions().insertOne(
    {
      _id: new mongoose.Types.ObjectId(),
      announcementId,
      revision,
      title: fields.title,
      body: fields.body,
      audience: fields.audience,
      startsAt: fields.startsAt,
      endsAt: fields.endsAt,
      createdAt,
      createdBy,
    },
    { session },
  );
};

export const saveAnnouncement = async (
  actor: PlatformActor,
  input: AnnouncementSaveInput,
): Promise<{ announcement: Announcement; eventId: string }> => {
  requireWrites();
  const startsAt = parseDate(input.startsAt);
  const endsAt = parseDate(input.endsAt);
  assertPeriod(startsAt, endsAt);
  const fields = {
    title: input.title,
    body: input.body,
    audience: input.audience,
    startsAt,
    endsAt,
  };

  return withPlatformWrite(actor, "announcements.manage", async (session) => {
    const by = new mongoose.Types.ObjectId(actor.actorId);
    const now = new Date();
    if (input.id === undefined) {
      const id = new mongoose.Types.ObjectId();
      const doc: StoredAnnouncement = {
        _id: id,
        revision: 1,
        status: "DRAFT",
        ...fields,
        createdAt: now,
        updatedAt: now,
        publishedAt: null,
        withdrawnAt: null,
        createdBy: by,
        updatedBy: by,
      };
      await announcements().insertOne(doc, { session });
      await saveRevisionSnapshot(session, id, 1, fields, now, by);
      const eventId = await appendPlatformEvent(
        actor,
        {
          entityType: "ANNOUNCEMENT",
          entityId: String(id),
          operation: "CREATE",
          revision: 1,
          previousRevision: null,
        },
        session,
      );
      return { announcement: toAnnouncement(doc), eventId };
    }

    if (!mongoose.isObjectIdOrHexString(input.id)) {
      throw new AppError(PLATFORM_ERROR.INVALID);
    }
    if (
      typeof input.expectedRevision !== "number" ||
      !Number.isInteger(input.expectedRevision) ||
      input.expectedRevision < 0
    ) {
      throw new AppError(PLATFORM_ERROR.INVALID);
    }
    const id = new mongoose.Types.ObjectId(input.id);
    const existing = (await announcements().findOne(
      { _id: id },
      { session },
    )) as unknown as StoredAnnouncement | null;
    if (!existing) throw new AppError(PLATFORM_ERROR.NOT_FOUND);
    if (existing.revision !== input.expectedRevision) {
      throw new AppError(PLATFORM_ERROR.CONFLICT);
    }
    if (existing.status !== "DRAFT") {
      throw new AppError(PLATFORM_ERROR.CONFLICT);
    }
    const revision = existing.revision + 1;
    const updated: StoredAnnouncement = {
      ...existing,
      ...fields,
      revision,
      updatedAt: now,
      updatedBy: by,
    };
    const result = await announcements().updateOne(
      { _id: id, revision: existing.revision, status: "DRAFT" },
      {
        $set: {
          ...fields,
          revision,
          updatedAt: now,
          updatedBy: by,
        },
      },
      { session },
    );
    if (result.matchedCount !== 1) {
      throw new AppError(PLATFORM_ERROR.CONFLICT);
    }
    await saveRevisionSnapshot(session, id, revision, fields, now, by);
    const eventId = await appendPlatformEvent(
      actor,
      {
        entityType: "ANNOUNCEMENT",
        entityId: String(id),
        operation: "UPDATE_DRAFT",
        revision,
        previousRevision: existing.revision,
      },
      session,
    );
    return { announcement: toAnnouncement(updated), eventId };
  });
};

export const actOnAnnouncement = async (
  actor: PlatformActor,
  id: string,
  input: AnnouncementActionInput,
): Promise<{ announcement: Announcement; eventId: string }> => {
  requireWrites();
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new AppError(PLATFORM_ERROR.INVALID);
  }
  return withPlatformWrite(actor, "announcements.manage", async (session) => {
    const objectId = new mongoose.Types.ObjectId(id);
    const by = new mongoose.Types.ObjectId(actor.actorId);
    const existing = (await announcements().findOne(
      { _id: objectId },
      { session },
    )) as unknown as StoredAnnouncement | null;
    if (!existing) throw new AppError(PLATFORM_ERROR.NOT_FOUND);
    if (existing.revision !== input.expectedRevision) {
      throw new AppError(PLATFORM_ERROR.CONFLICT);
    }

    const now = new Date();
    const revision = existing.revision + 1;
    let next: StoredAnnouncement;
    let operation: string;
    if (input.action === "PUBLISH") {
      if (existing.status !== "DRAFT") {
        throw new AppError(PLATFORM_ERROR.CONFLICT);
      }
      if (existing.endsAt.getTime() <= now.getTime()) {
        throw new AppError(PLATFORM_ERROR.CONFLICT);
      }
      next = {
        ...existing,
        status: "PUBLISHED",
        revision,
        publishedAt: now,
        updatedAt: now,
        updatedBy: by,
      };
      operation = "PUBLISH";
    } else if (input.action === "WITHDRAW") {
      if (existing.status !== "PUBLISHED") {
        throw new AppError(PLATFORM_ERROR.CONFLICT);
      }
      next = {
        ...existing,
        status: "WITHDRAWN",
        revision,
        withdrawnAt: now,
        updatedAt: now,
        updatedBy: by,
      };
      operation = "WITHDRAW";
    } else {
      throw new AppError(PLATFORM_ERROR.INVALID);
    }

    const result = await announcements().updateOne(
      {
        _id: objectId,
        revision: existing.revision,
        status: existing.status,
      },
      {
        $set: {
          status: next.status,
          revision,
          updatedAt: now,
          updatedBy: by,
          publishedAt: next.publishedAt,
          withdrawnAt: next.withdrawnAt,
        },
      },
      { session },
    );
    if (result.matchedCount !== 1) {
      throw new AppError(PLATFORM_ERROR.CONFLICT);
    }
    await saveRevisionSnapshot(
      session,
      objectId,
      revision,
      {
        title: next.title,
        body: next.body,
        audience: next.audience,
        startsAt: next.startsAt,
        endsAt: next.endsAt,
      },
      now,
      by,
    );
    const eventId = await appendPlatformEvent(
      actor,
      {
        entityType: "ANNOUNCEMENT",
        entityId: String(objectId),
        operation,
        revision,
        previousRevision: existing.revision,
      },
      session,
    );
    return { announcement: toAnnouncement(next), eventId };
  });
};

export const announcementRouter = express.Router();

announcementRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});

announcementRouter.get("/", async (req: Request, res: Response) => {
  if (!req.user) {
    throw new AppError(AUTH_ERROR.UNAUTHORIZED);
  }
  const result = await listVisibleAnnouncements(String(req.user._id));
  res.status(200).json(result);
});

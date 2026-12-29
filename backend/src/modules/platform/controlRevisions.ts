import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { COMMON_ERROR } from "../../shared/errors/commonErrors.js";
import type { ErrorDefinition } from "../../shared/errors/ErrorDefinition.js";
import type { PlatformActor } from "./controlAudit.js";
import { appendPlatformEvent, withPlatformWrite } from "./controlAudit.js";
import {
  PLATFORM_COLLECTIONS,
  type ControlHeadDocument,
  type ControlRevisionDocument,
} from "./control.model.js";
import {
  controlDefinition,
  controlRegistry,
  isControlKey,
  normalizeRollout,
  parseControl,
  parseControlValue,
  rolloutIncludes,
  type ControlKey,
  type ControlValue,
  type ParsedControl,
  type Rollout,
} from "./controlRegistry.js";

const CACHE_TTL_MS = 5_000;
const REVISION_HISTORY_LIMIT = 20;

const PLATFORM_ERROR = {
  NOT_FOUND: {
    code: "PLATFORM_0003",
    message: "Control revision not found",
    statusCode: 404,
  },
  CONFLICT: {
    code: "PLATFORM_0004",
    message: "Control revision conflict",
    statusCode: 409,
  },
  UNAVAILABLE: {
    code: "PLATFORM_0005",
    message: "Platform service unavailable",
    statusCode: 503,
  },
} as const satisfies Record<string, ErrorDefinition>;

export type ResolvedReplyPolicy = {
  enabled: boolean;
  maxCount: number;
  revision: number;
};

export type ControlRevisionView = {
  key: ControlKey;
  revision: number;
  value: ControlValue;
  rollout: Rollout;
  createdAt: string;
  actorId: string;
  previousRevision: number | null;
};

export type ControlEntryView = {
  key: ControlKey;
  valueType: "BOOLEAN" | "INTEGER";
  allowedValues: ControlValue[];
  unconfiguredDefault: ControlValue;
  safeFallback: ControlValue;
  revision: number;
  value: ControlValue;
  rollout: Rollout;
  source: "DEFAULT" | "DB";
  updatedAt: string | null;
  updatedBy: string | null;
  revisions: ControlRevisionView[];
};

export type ControlWriteInput =
  | {
      action: "SET";
      key: string;
      expectedRevision: number;
      value: unknown;
      rollout: unknown;
    }
  | {
      action: "ROLLBACK";
      key: string;
      expectedRevision: number;
      targetRevision: number;
    };

interface RawHeadRow {
  _id: string;
  revision: number;
  value: unknown;
  rollout: unknown;
  updatedAt: Date;
  updatedBy: string;
}

interface RawRevisionRow {
  _id: string;
  key: string;
  revision: number;
  value: unknown;
  rollout: unknown;
  createdAt: Date;
  actorId: string;
  previousRevision: number | null;
}

interface HeadCacheEntry {
  expiresAt: number;
  head: RawHeadRow | null;
}

const defaultHeadCache = new Map<string, HeadCacheEntry>();

export function invalidateControlCache(key?: ControlKey): void {
  if (key) defaultHeadCache.delete(key);
  else defaultHeadCache.clear();
}

function applyRollout(
  key: ControlKey,
  rollout: Rollout,
  ownerId: string,
): boolean {
  return rolloutIncludes(rollout, key, ownerId);
}

async function readControlHead(
  key: ControlKey,
  cache: Map<string, HeadCacheEntry>,
): Promise<RawHeadRow | null> {
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.head;
  const db = mongoose.connection.db;
  if (!db) throw new Error("database_unavailable");
  const collection = db.collection<RawHeadRow>(
    PLATFORM_COLLECTIONS.controlHeads,
  );
  const row = await collection.findOne({ _id: key });
  const normalized: RawHeadRow | null = row
    ? {
        _id: String(row._id),
        revision: row.revision,
        value: row.value,
        rollout: row.rollout,
        updatedAt: row.updatedAt,
        updatedBy: row.updatedBy,
      }
    : null;
  if (normalized) {
    cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, head: normalized });
  } else {
    cache.delete(key);
  }
  return normalized;
}

function parseStoredHead(
  key: ControlKey,
  head: RawHeadRow,
): { value: ControlValue; rollout: Rollout; revision: number } {
  if (
    !Number.isInteger(head.revision) ||
    head.revision < 1 ||
    (typeof head.updatedAt !== "string" && !(head.updatedAt instanceof Date))
  ) {
    throw new Error("corrupt_control_head");
  }
  const parsed = parseControl(key, {
    value: head.value,
    rollout: head.rollout,
  });
  return {
    value: parsed.value,
    rollout: parsed.rollout,
    revision: head.revision,
  };
}

function createResolver(
  cache: Map<string, HeadCacheEntry>,
): (ownerId: string) => Promise<ResolvedReplyPolicy> {
  return async (ownerId: string): Promise<ResolvedReplyPolicy> => {
    try {
      const enabledKey = "suggestedReplies.enabled" as const;
      const maxCountKey = "suggestedReplies.maxCount" as const;
      const [enabledHead, maxCountHead] = await Promise.all([
        readControlHead(enabledKey, cache),
        readControlHead(maxCountKey, cache),
      ]);
      const enabledDefinition = controlDefinition(enabledKey);
      const maxCountDefinition = controlDefinition(maxCountKey);
      let enabledValue = Boolean(enabledDefinition.unconfiguredDefault());
      let maxCountValue = Number(maxCountDefinition.unconfiguredDefault());
      let enabledRevision = 0;
      let maxCountRevision = 0;
      if (enabledHead) {
        const parsed = parseStoredHead(enabledKey, enabledHead);
        enabledRevision = parsed.revision;
        enabledValue =
          applyRollout(enabledKey, parsed.rollout, ownerId) &&
          parsed.value === true;
      }
      if (maxCountHead) {
        const parsed = parseStoredHead(maxCountKey, maxCountHead);
        maxCountRevision = parsed.revision;
        maxCountValue = Number(parsed.value);
      }
      return {
        enabled: enabledValue,
        maxCount: maxCountValue,
        revision: Math.max(enabledRevision, maxCountRevision),
      };
    } catch {
      console.error({
        event: "reply_control_resolution_failed",
        code: "unavailable",
      });
      return { enabled: false, maxCount: 4, revision: 0 };
    }
  };
}

export function createSuggestedRepliesResolver(): (
  ownerId: string,
) => Promise<ResolvedReplyPolicy> {
  return createResolver(new Map<string, HeadCacheEntry>());
}

const defaultSuggestedRepliesResolver = createResolver(defaultHeadCache);

export function resolveSuggestedReplies(
  ownerId: string,
): Promise<ResolvedReplyPolicy> {
  return defaultSuggestedRepliesResolver(ownerId);
}

export { ensureControlIndexes } from "./control.model.js";

function toRevisionView(row: RawRevisionRow): ControlRevisionView {
  const key = row.key as ControlKey;
  return {
    key,
    revision: row.revision,
    value: parseControlValue(key, row.value),
    rollout: parseControl(key, {
      value: row.value,
      rollout: row.rollout,
    }).rollout,
    createdAt: new Date(row.createdAt).toISOString(),
    actorId: row.actorId,
    previousRevision: row.previousRevision,
  };
}

interface RevisionQuery {
  sort(sort: { revision: -1 }): {
    limit(limit: number): { toArray(): Promise<RawRevisionRow[]> };
  };
}

interface RevisionCollection {
  find(
    filter: Record<string, unknown>,
    options?: { session?: ClientSession },
  ): RevisionQuery;
}

async function readRevisions(
  collection: RevisionCollection,
  key: ControlKey,
  session?: ClientSession,
): Promise<RawRevisionRow[]> {
  return collection
    .find({ key }, session ? { session } : {})
    .sort({ revision: -1 })
    .limit(REVISION_HISTORY_LIMIT)
    .toArray();
}

async function readControlEntry(key: ControlKey): Promise<ControlEntryView> {
  const db = mongoose.connection.db;
  if (!db) throw new AppError(PLATFORM_ERROR.UNAVAILABLE);
  const definition = controlDefinition(key);
  try {
    const heads = mongoose.connection.collection<RawHeadRow>(
      PLATFORM_COLLECTIONS.controlHeads,
    );
    const revisions = mongoose.connection.collection<RawRevisionRow>(
      PLATFORM_COLLECTIONS.controlRevisions,
    );
    const head = await heads.findOne({ _id: key });
    const rows = await readRevisions(revisions, key);
    const revisionViews = rows.map(toRevisionView);
    if (!head) {
      const unconfiguredDefault = definition.unconfiguredDefault();
      return {
        key,
        valueType: definition.valueType,
        allowedValues: [...definition.allowedValues],
        unconfiguredDefault,
        safeFallback: definition.safeFallback,
        revision: 0,
        value: unconfiguredDefault,
        rollout: { mode: "ALL" },
        source: "DEFAULT",
        updatedAt: null,
        updatedBy: null,
        revisions: revisionViews,
      };
    }
    const parsed = parseStoredHead(key, head);
    return {
      key,
      valueType: definition.valueType,
      allowedValues: [...definition.allowedValues],
      unconfiguredDefault: definition.unconfiguredDefault(),
      safeFallback: definition.safeFallback,
      revision: parsed.revision,
      value: parsed.value,
      rollout: parsed.rollout,
      source: "DB",
      updatedAt: new Date(head.updatedAt).toISOString(),
      updatedBy: head.updatedBy,
      revisions: revisionViews,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(PLATFORM_ERROR.UNAVAILABLE, { cause: error });
  }
}

export async function listControlEntries(): Promise<ControlEntryView[]> {
  const entries: ControlEntryView[] = [];
  for (const definition of controlRegistry()) {
    entries.push(await readControlEntry(definition.key));
  }
  return entries;
}

export async function writeControl(
  actor: PlatformActor,
  input: ControlWriteInput,
): Promise<{ control: ControlEntryView; eventId: string }> {
  if (!isControlKey(input.key)) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
  }
  const key = input.key;
  let change:
    ParsedControl | Extract<ControlWriteInput, { action: "ROLLBACK" }>;
  if (input.action === "SET") {
    try {
      change = parseControl(key, {
        value: input.value,
        rollout: input.rollout,
      });
    } catch {
      throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
    }
  } else {
    if (!Number.isInteger(input.targetRevision) || input.targetRevision < 1) {
      throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
    }
    change = input;
  }

  const event = await withPlatformWrite(
    actor,
    "controls.manage",
    async (session) => {
      const db = mongoose.connection.db;
      if (!db) throw new AppError(PLATFORM_ERROR.UNAVAILABLE);
      const heads = mongoose.connection.collection<RawHeadRow>(
        PLATFORM_COLLECTIONS.controlHeads,
      );
      const revisions = mongoose.connection.collection<RawRevisionRow>(
        PLATFORM_COLLECTIONS.controlRevisions,
      );
      const current = await heads.findOne({ _id: key }, { session });
      const currentRevision = current?.revision ?? 0;
      if (input.expectedRevision !== currentRevision) {
        throw new AppError(PLATFORM_ERROR.CONFLICT);
      }
      let value: ControlValue;
      let rollout: Rollout;
      if (!("action" in change)) {
        value = change.value;
        rollout = change.rollout;
      } else {
        const target = await revisions.findOne(
          { key, revision: change.targetRevision },
          { session },
        );
        if (!target) throw new AppError(PLATFORM_ERROR.NOT_FOUND);
        const parsed = parseControl(key, {
          value: target.value,
          rollout: target.rollout,
        });
        value = parsed.value;
        rollout = parsed.rollout;
      }
      const nextRevision = currentRevision + 1;
      const now = new Date();
      const revisionRow: ControlRevisionDocument = {
        _id: `${key}:${nextRevision}`,
        key,
        revision: nextRevision,
        value,
        rollout,
        createdAt: now,
        actorId: actor.actorId,
        previousRevision: currentRevision === 0 ? null : currentRevision,
      };
      await revisions.insertOne(revisionRow, { session });
      const head: ControlHeadDocument = {
        _id: key,
        revision: nextRevision,
        value,
        rollout,
        updatedAt: now,
        updatedBy: actor.actorId,
      };
      await heads.updateOne(
        { _id: key },
        {
          $set: {
            revision: head.revision,
            value: head.value,
            rollout: normalizeRollout(head.rollout),
            updatedAt: head.updatedAt,
            updatedBy: head.updatedBy,
          },
        },
        { upsert: true, session },
      );
      const eventId = await appendPlatformEvent(
        actor,
        {
          entityType: "CONTROL",
          entityId: key,
          operation: input.action,
          revision: nextRevision,
          previousRevision: currentRevision === 0 ? null : currentRevision,
        },
        session,
      );
      return eventId;
    },
  );

  invalidateControlCache(key);
  const control = await readControlEntry(key);
  return { control, eventId: event };
}

import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "./admin.errors.js";

export const STAFF_CAPABILITIES = [
  "overview.read",
  "accounts.read",
  "accounts.manage",
  "audit.read",
  "usage.read",
  "quotas.read",
  "quotas.manage",
  "health.read",
  "announcements.read",
  "announcements.manage",
  "controls.read",
  "controls.manage",
  "skills.read",
  "skills.manage",
  "staff.read",
  "staff.manage",
  "accounts.readPlans",
  "accounts.managePlans",
  "support.read",
] as const;

export type StaffCapability = (typeof STAFF_CAPABILITIES)[number];

export type StaffGrant = {
  capabilities: StaffCapability[];
  recovery: boolean;
  revision: number;
};

type GrantActor = {
  role: string;
  status: string;
  capabilities: readonly string[];
  recovery: boolean;
};

const STAFF_ACCESS_COLLECTION = "admin_staff_access";
const CAPABILITY_INDEX = new Map<string, number>(
  STAFF_CAPABILITIES.map((capability, index) => [capability, index]),
);

interface StoredStaffAccess {
  accountId?: unknown;
  recovery?: unknown;
  capabilities?: unknown;
  revision?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

const isStaffCapability = (value: unknown): value is StaffCapability =>
  typeof value === "string" && CAPABILITY_INDEX.has(value);

const emptyGrant = (): StaffGrant => ({
  capabilities: [],
  recovery: false,
  revision: 0,
});

const cloneGrant = (grant: StaffGrant): StaffGrant => ({
  capabilities: [...grant.capabilities],
  recovery: grant.recovery,
  revision: grant.revision,
});

const failClosedGrant = (revision: number | null): StaffGrant => ({
  capabilities: [],
  recovery: false,
  revision: revision ?? 0,
});

const parseStoredGrant = (doc: StoredStaffAccess): StaffGrant => {
  const revision =
    typeof doc.revision === "number" &&
    Number.isInteger(doc.revision) &&
    doc.revision >= 0
      ? doc.revision
      : null;
  const closed = failClosedGrant(revision);

  if (
    typeof doc.recovery !== "boolean" ||
    revision === null ||
    !Array.isArray(doc.capabilities)
  ) {
    return closed;
  }

  const seen = new Set<StaffCapability>();
  for (const candidate of doc.capabilities) {
    if (!isStaffCapability(candidate) || seen.has(candidate)) return closed;
    seen.add(candidate);
  }
  const capabilities = [...seen].sort(
    (left, right) =>
      (CAPABILITY_INDEX.get(left) as number) -
      (CAPABILITY_INDEX.get(right) as number),
  );

  return {
    capabilities,
    recovery: doc.recovery,
    revision,
  };
};

const normalizeGrantForSave = (grant: StaffGrant): StaffGrant => {
  if (
    !grant ||
    typeof grant.recovery !== "boolean" ||
    !Number.isInteger(grant.revision) ||
    grant.revision < 0 ||
    !Array.isArray(grant.capabilities)
  ) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
  const unique = new Set<StaffCapability>();
  for (const candidate of grant.capabilities) {
    if (!isStaffCapability(candidate) || unique.has(candidate)) {
      throw new AppError(ADMIN_ERROR.INVALID);
    }
    unique.add(candidate);
  }
  const capabilities = [...unique].sort(
    (left, right) =>
      (CAPABILITY_INDEX.get(left) as number) -
      (CAPABILITY_INDEX.get(right) as number),
  );
  return {
    capabilities,
    recovery: grant.recovery,
    revision: grant.revision,
  };
};

const collection = () =>
  mongoose.connection.collection<StoredStaffAccess>(STAFF_ACCESS_COLLECTION);

export function canAdmin(actor: GrantActor, capability: string): boolean {
  if (actor.role !== "ADMIN" || actor.status !== "ACTIVE") return false;
  if (!isStaffCapability(capability)) return false;
  if (!Array.isArray(actor.capabilities)) return false;
  return actor.recovery || actor.capabilities.includes(capability);
}

export async function readGrant(
  accountId: string,
  session?: ClientSession,
): Promise<StaffGrant> {
  if (!mongoose.isObjectIdOrHexString(accountId)) return emptyGrant();
  const doc = await collection().findOne(
    { accountId: new mongoose.Types.ObjectId(accountId) },
    session ? { session } : {},
  );
  if (!doc) return emptyGrant();
  return parseStoredGrant(doc);
}

export async function readGrants(
  accountIds: string[],
  session?: ClientSession,
): Promise<Map<string, StaffGrant>> {
  const result = new Map<string, StaffGrant>();
  const requestedByHex = new Map<string, string[]>();

  for (const rawId of accountIds) {
    if (result.has(rawId)) continue;
    if (!mongoose.isObjectIdOrHexString(rawId)) {
      result.set(rawId, emptyGrant());
      continue;
    }
    const hex = new mongoose.Types.ObjectId(rawId).toHexString();
    const aliases = requestedByHex.get(hex) ?? [];
    aliases.push(rawId);
    requestedByHex.set(hex, aliases);
    result.set(rawId, emptyGrant());
  }

  if (requestedByHex.size === 0) return result;

  const objectIds = [...requestedByHex.keys()].map(
    (hex) => new mongoose.Types.ObjectId(hex),
  );
  const docs = await collection()
    .find({ accountId: { $in: objectIds } }, session ? { session } : {})
    .toArray();

  for (const doc of docs) {
    if (!(doc.accountId instanceof mongoose.Types.ObjectId)) continue;
    const aliases = requestedByHex.get(doc.accountId.toHexString());
    if (!aliases) continue;
    const parsed = parseStoredGrant(doc);
    for (const rawId of aliases) {
      result.set(rawId, cloneGrant(parsed));
    }
  }
  return result;
}

export async function effectiveGrant(
  accountId: string,
  session?: ClientSession,
): Promise<StaffGrant> {
  const stored = await readGrant(accountId, session);
  if (!stored.recovery) return stored;
  return {
    capabilities: [...STAFF_CAPABILITIES],
    recovery: true,
    revision: stored.revision,
  };
}

export async function assertStaffCapability(
  accountId: string,
  capability: string,
  session?: ClientSession,
): Promise<void> {
  const grant = await effectiveGrant(accountId, session);
  const allowed = canAdmin(
    {
      role: "ADMIN",
      status: "ACTIVE",
      capabilities: grant.capabilities,
      recovery: grant.recovery,
    },
    capability,
  );
  if (!allowed) throw new AppError(ADMIN_ERROR.FORBIDDEN);
}

export async function saveGrant(
  accountId: string,
  grant: StaffGrant,
  session: ClientSession,
): Promise<void> {
  if (!mongoose.isObjectIdOrHexString(accountId)) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
  const normalized = normalizeGrantForSave(grant);
  const accountObjectId = new mongoose.Types.ObjectId(accountId);
  const now = new Date();
  await collection().updateOne(
    { accountId: accountObjectId },
    {
      $set: {
        accountId: accountObjectId,
        recovery: normalized.recovery,
        capabilities: normalized.capabilities,
        revision: normalized.revision,
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true, session },
  );
}

export async function recoveryAccountIds(
  session: ClientSession,
): Promise<string[]> {
  const docs = await collection()
    .find({ recovery: true }, { session })
    .toArray();
  const ids: string[] = [];
  for (const doc of docs) {
    if (!(doc.accountId instanceof mongoose.Types.ObjectId)) continue;
    const grant = parseStoredGrant(doc);
    if (grant.recovery) ids.push(doc.accountId.toHexString());
  }
  return ids.sort();
}

export async function ensureStaffIndexes(): Promise<void> {
  await collection().createIndex(
    { accountId: 1 },
    { unique: true, name: "admin_staff_access_account_unique" },
  );
}

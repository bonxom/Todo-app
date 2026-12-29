import mongoose from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { AUTH_ERROR } from "../auth/index.js";
import {
  getAccount,
  listAccounts,
  lockAccess,
  readAccess,
} from "../users/index.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import {
  appendStaffEvent,
  listStaffEvents,
  type StaffEvent,
  type StaffReason,
} from "./staffEvents.js";
import {
  canAdmin,
  readGrant,
  readGrants,
  saveGrant,
  STAFF_CAPABILITIES,
  type StaffCapability,
  type StaffGrant,
} from "./staffGrants.js";

export type StaffSummary = {
  id: string;
  name: string;
  email: string;
  role: "ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  recovery: boolean;
  capabilities: StaffCapability[];
  revision: number;
};

export type StaffPage = {
  items: StaffSummary[];
  nextCursor: string | null;
};

export type StaffDetail = {
  staff: StaffSummary;
  recentEvents: StaffEvent[];
};

export type StaffGrantsInput = {
  capabilities: StaffCapability[];
  expectedRevision: number;
  reasonCode: StaffReason;
};

export type StaffGrantsResult = {
  staff: StaffSummary;
  eventId: string;
};

export type StaffFilters = {
  q?: string;
  status?: "ACTIVE" | "SUSPENDED";
  cursor?: string;
  limit?: number;
};

export type StaffActor = {
  actorId: string;
  sessionVersion: number;
  requestId: string;
};

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const RECENT_EVENT_LIMIT = 5;
const CAPABILITY_ORDER = new Map<string, number>(
  STAFF_CAPABILITIES.map((capability, index) => [capability, index]),
);
const REASONS: ReadonlySet<string> = new Set<StaffReason>([
  "SUPPORT_REQUEST",
  "SECURITY",
  "POLICY",
  "STAFF_CHANGE",
  "CORRECTION",
]);

const sortCapabilities = (
  capabilities: readonly StaffCapability[],
): StaffCapability[] =>
  [...capabilities].sort(
    (left, right) =>
      (CAPABILITY_ORDER.get(left) as number) -
      (CAPABILITY_ORDER.get(right) as number),
  );

const toSummary = (
  account: {
    id: string;
    name: string;
    email: string;
    status: "ACTIVE" | "SUSPENDED";
  },
  grant: StaffGrant,
): StaffSummary => ({
  id: account.id,
  name: account.name,
  email: account.email,
  role: "ADMIN",
  status: account.status,
  recovery: grant.recovery,
  capabilities: sortCapabilities(grant.capabilities),
  revision: grant.revision,
});

const validateRequestedCapabilities = (value: unknown): StaffCapability[] => {
  if (!Array.isArray(value)) throw new AppError(ADMIN_ERROR.INVALID);
  const seen = new Set<string>();
  for (const candidate of value) {
    if (
      typeof candidate !== "string" ||
      !CAPABILITY_ORDER.has(candidate) ||
      seen.has(candidate)
    ) {
      throw new AppError(ADMIN_ERROR.INVALID);
    }
    seen.add(candidate);
  }
  return sortCapabilities(value as StaffCapability[]);
};

const validateInput = (
  input: StaffGrantsInput,
): { capabilities: StaffCapability[]; reasonCode: StaffReason } => {
  if (!input || typeof input !== "object") {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
  const capabilities = validateRequestedCapabilities(input.capabilities);
  if (
    !Number.isInteger(input.expectedRevision) ||
    input.expectedRevision < 0 ||
    typeof input.reasonCode !== "string" ||
    !REASONS.has(input.reasonCode)
  ) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
  return { capabilities, reasonCode: input.reasonCode };
};

const validateLimit = (limit: number | undefined): number | undefined => {
  if (limit === undefined) return undefined;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
  return limit;
};

export const listStaff = async (filters: StaffFilters): Promise<StaffPage> => {
  const limit = validateLimit(filters.limit) ?? DEFAULT_LIMIT;
  const page = await listAccounts({
    q: filters.q,
    role: "ADMIN",
    status: filters.status,
    cursor: filters.cursor,
    limit,
  });
  const grants = await readGrants(page.items.map((item) => item.id));
  const items = page.items.map((account) =>
    toSummary(
      account,
      grants.get(account.id) ?? {
        capabilities: [],
        recovery: false,
        revision: 0,
      },
    ),
  );
  return { items, nextCursor: page.nextCursor };
};

export const getStaff = async (id: string): Promise<StaffDetail | null> => {
  const account = await getAccount(id);
  if (!account || account.role !== "ADMIN") return null;
  const [grant, events] = await Promise.all([
    readGrant(account.id),
    listStaffEvents(account.id, { limit: RECENT_EVENT_LIMIT }),
  ]);
  return {
    staff: toSummary(account, grant),
    recentEvents: events.items,
  };
};

export const setGrants = async (
  actor: StaffActor,
  id: string,
  input: StaffGrantsInput,
): Promise<StaffGrantsResult> => {
  if (process.env.ADMIN_WRITES_ENABLED !== "true") {
    throw new AppError(ADMIN_ERROR.FORBIDDEN);
  }
  const { capabilities: requested, reasonCode } = validateInput(input);
  if (
    typeof actor.actorId === "string" &&
    typeof id === "string" &&
    actor.actorId.toLowerCase() === id.toLowerCase()
  ) {
    throw new AppError(ADMIN_ERROR.FORBIDDEN);
  }

  return mongoose.connection.transaction(async (session) => {
    await lockAccess(session);

    const actorAccount = await readAccess(actor.actorId, session);
    if (
      !actorAccount ||
      actorAccount.sessionVersion !== actor.sessionVersion ||
      actorAccount.status !== "ACTIVE" ||
      actorAccount.role !== "ADMIN"
    ) {
      throw new AppError(AUTH_ERROR.SESSION_REVOKED);
    }

    const actorGrant = await readGrant(actorAccount.id, session);
    const actorEffective: StaffCapability[] = actorGrant.recovery
      ? [...STAFF_CAPABILITIES]
      : sortCapabilities(actorGrant.capabilities);
    if (
      !canAdmin(
        {
          role: actorAccount.role,
          status: actorAccount.status,
          capabilities: actorEffective,
          recovery: actorGrant.recovery,
        },
        "staff.manage",
      )
    ) {
      throw new AppError(ADMIN_ERROR.FORBIDDEN);
    }

    const target = await readAccess(id, session);
    if (!target || target.role !== "ADMIN") {
      throw new AppError(ADMIN_ERROR.NOT_FOUND);
    }
    const current = await readGrant(target.id, session);

    if (current.recovery) {
      throw new AppError(ADMIN_ERROR.FORBIDDEN);
    }
    const effectiveSet = new Set<string>(actorEffective);
    if (
      current.capabilities.some((capability) => !effectiveSet.has(capability))
    ) {
      throw new AppError(ADMIN_ERROR.FORBIDDEN);
    }
    if (requested.some((capability) => !effectiveSet.has(capability))) {
      throw new AppError(ADMIN_ERROR.FORBIDDEN);
    }
    if (!actorGrant.recovery) {
      if (
        current.capabilities.includes("staff.manage") ||
        requested.includes("staff.manage")
      ) {
        throw new AppError(ADMIN_ERROR.FORBIDDEN);
      }
    }
    if (current.revision !== input.expectedRevision) {
      throw new AppError(ADMIN_ERROR.CONFLICT);
    }

    const after: StaffGrant = {
      capabilities: requested,
      recovery: current.recovery,
      revision: current.revision + 1,
    };
    await saveGrant(target.id, after, session);
    const eventId = await appendStaffEvent(
      {
        actorId: actorAccount.id,
        targetId: target.id,
        requestId: actor.requestId,
        operation: "GRANTS_SET",
        reasonCode,
        before: current,
        after,
      },
      session,
    );

    return {
      staff: toSummary(target, after),
      eventId,
    };
  });
};

import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { AUTH_ERROR } from "../../shared/errors/definitions/authErrors.js";
import { SUPPORT_ERROR } from "../../shared/errors/definitions/supportErrors.js";
import { assertStaffAccess } from "../../shared/libs/staffPort.js";
import { lockAccess, readAccess } from "./accountAccess.js";
import { decodeCursor, encodeCursor } from "./accountReads.js";
import { normalizeAccountKey } from "./accountKeys.js";
import { ACCOUNT_ACCESS_GUARD_UNAVAILABLE } from "./user.errors.js";
import { SUPPORT_CONSENT_TTL_MS, SUPPORT_SCOPE } from "./support.model.js";
import {
  appendSupportEvent,
  ensureSupportEventIndexes,
  type SupportEventReason,
} from "./supportEvents.js";
import {
  createSupportCollections,
  deleteSupportConsentsForOwner,
  ensureSupportIndexes,
  findActiveSupportConsents,
  findSupportConsentById,
  initializeSupportGuard,
  insertSupportConsent,
  listOwnerConsentRows,
  listStaffConsentPage,
  lockSupportGuard,
  markConsentRevoked,
  SupportGuardUnavailableError,
  type SupportConsentRow,
} from "./supportConsentStore.js";

export type SupportScope = "SYNC_DIAGNOSTICS";
export type ConsentState = "ACTIVE" | "EXPIRED" | "REVOKED";

export type ConsentSummary = {
  id: string;
  ownerId: string;
  staffId: string;
  staffEmail: string;
  scope: SupportScope;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  state: ConsentState;
};

export type SupportActor = {
  actorId: string;
  sessionVersion: number;
  requestId: string;
};

export type SupportGrant = {
  staffId: string;
  ownerId: string;
  scope: string;
  revokedAt: Date | null;
  createdAt: Date;
  expiresAt: Date;
};

export type SupportConsentFilters = {
  cursor?: string;
  limit?: number;
};

const OWNER_CONSENT_LIMIT = 20;
const DEFAULT_STAFF_LIMIT = 25;
const MAX_STAFF_LIMIT = 100;
const STAFF_CURSOR_RESOURCE = "support-consents";
const TRANSACTION_RETRY_LIMIT = 8;

export function canSupport(
  grant: SupportGrant,
  staffId: string,
  targetId: string,
  now: Date,
): boolean {
  if (!grant || typeof grant !== "object") return false;
  if (grant.scope !== SUPPORT_SCOPE) return false;
  if (grant.revokedAt !== null) return false;
  if (grant.staffId !== staffId || grant.ownerId !== targetId) return false;
  if (
    !(grant.createdAt instanceof Date) ||
    !(grant.expiresAt instanceof Date) ||
    !(now instanceof Date)
  ) {
    return false;
  }
  const createdAt = grant.createdAt.getTime();
  const expiresAt = grant.expiresAt.getTime();
  const instant = now.getTime();
  if (
    Number.isNaN(createdAt) ||
    Number.isNaN(expiresAt) ||
    Number.isNaN(instant)
  ) {
    return false;
  }
  return instant >= createdAt && instant < expiresAt;
}

const parseObjectId = (value: unknown): mongoose.Types.ObjectId | null => {
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (typeof value === "string" && mongoose.isObjectIdOrHexString(value)) {
    return new mongoose.Types.ObjectId(value);
  }
  return null;
};

const requireActor = (actor: SupportActor): mongoose.Types.ObjectId => {
  const id =
    actor && typeof actor === "object" ? parseObjectId(actor.actorId) : null;
  if (!id) throw new AppError(AUTH_ERROR.SESSION_REVOKED);
  return id;
};

const stateOf = (row: SupportConsentRow, asOf: Date): ConsentState => {
  if (row.revokedAt !== null) return "REVOKED";
  return asOf.getTime() >= row.expiresAt.getTime() ? "EXPIRED" : "ACTIVE";
};

const toSummary = (
  row: SupportConsentRow,
  asOf: Date = new Date(),
): ConsentSummary => ({
  id: row._id.toHexString(),
  ownerId: row.ownerId.toHexString(),
  staffId: row.staffId.toHexString(),
  staffEmail: row.staffEmail,
  scope: row.scope as SupportScope,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
  state: stateOf(row, asOf),
});

const assertDiagnosticsEnabled = (): void => {
  if (process.env.SUPPORT_DIAGNOSTICS_ENABLED !== "true") {
    throw new AppError(SUPPORT_ERROR.DISABLED);
  }
};

const isTransientTransactionError = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) return false;
  if ("errorLabels" in error && Array.isArray(error.errorLabels)) {
    if (error.errorLabels.includes("TransientTransactionError")) return true;
  }
  if ("code" in error && (error.code === 112 || error.code === 251)) {
    return true;
  }
  return false;
};

const isGuardUnavailable = (error: unknown): boolean => {
  if (error instanceof SupportGuardUnavailableError) return true;
  if (
    error instanceof AppError &&
    error.code === ACCOUNT_ACCESS_GUARD_UNAVAILABLE.code
  ) {
    return true;
  }
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 20
  );
};

async function runSupportTransaction<T>(
  work: (session: ClientSession) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await mongoose.connection.transaction(work);
    } catch (error) {
      if (
        attempt >= TRANSACTION_RETRY_LIMIT ||
        !isTransientTransactionError(error)
      ) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 5 * attempt));
    }
  }
}

interface RawAccountRow {
  _id: unknown;
  email?: unknown;
  emailKey?: unknown;
}

const lookupAccountByEmail = async (
  normalizedEmail: string,
  session: ClientSession,
): Promise<{
  id: mongoose.Types.ObjectId;
  emailKey: string;
} | null> => {
  const users = mongoose.connection.collection<RawAccountRow>("users");
  const projection = { email: 1, emailKey: 1 };
  let row = await users.findOne(
    { emailKey: normalizedEmail },
    { session, projection },
  );
  if (!row) {
    const escaped = normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    row = await users.findOne(
      { email: { $regex: `^${escaped}$`, $options: "i" } },
      { session, projection },
    );
  }
  if (!row) return null;
  const id = parseObjectId(row._id);
  if (!id) return null;
  const emailKey =
    typeof row.email === "string"
      ? normalizeAccountKey(row.email)
      : normalizedEmail;
  return { id, emailKey };
};

const isStaffCapabilityForbidden = (error: unknown): boolean =>
  error instanceof AppError && error.statusCode === 403;

export async function listOwnerConsents(
  actor: SupportActor,
): Promise<{ items: ConsentSummary[] }> {
  const actorId = requireActor(actor);
  const now = new Date();
  const rows = await listOwnerConsentRows(actorId, now, OWNER_CONSENT_LIMIT);
  return { items: rows.map((row) => toSummary(row, now)) };
}

type GrantOutcome = { error: AppError } | { consent: ConsentSummary };

export async function grantConsent(
  actor: SupportActor,
  staffEmail: string,
): Promise<{ consent: ConsentSummary }> {
  assertDiagnosticsEnabled();
  if (
    typeof staffEmail !== "string" ||
    staffEmail.trim().length === 0 ||
    staffEmail.trim().length > 320
  ) {
    throw new AppError(SUPPORT_ERROR.INVALID);
  }
  const ownerId = requireActor(actor);
  const normalizedEmail = normalizeAccountKey(staffEmail);
  if (normalizedEmail.length === 0) {
    throw new AppError(SUPPORT_ERROR.INVALID);
  }

  let outcome: GrantOutcome;
  try {
    outcome = await runSupportTransaction(async (session) => {
      await lockAccess(session);
      await lockSupportGuard(session);
      const ownerAccount = await readAccess(ownerId.toHexString(), session);
      if (
        !ownerAccount ||
        ownerAccount.sessionVersion !== actor.sessionVersion ||
        ownerAccount.status !== "ACTIVE"
      ) {
        await appendSupportEvent(
          {
            actorId: ownerId.toHexString(),
            ownerId: ownerId.toHexString(),
            staffId: null,
            consentId: null,
            requestId: actor.requestId,
            operation: "DIAGNOSTICS_DENIED",
            reason: !ownerAccount
              ? "TARGET_MISMATCH"
              : ownerAccount.status !== "ACTIVE"
                ? "OWNER_INACTIVE"
                : "STAFF_INELIGIBLE",
            outcome: "DENIED",
          },
          session,
        );
        return { error: new AppError(AUTH_ERROR.SESSION_REVOKED) };
      }

      const staffAccount = await lookupAccountByEmail(normalizedEmail, session);
      let eligible = false;
      if (staffAccount) {
        const staff = await readAccess(staffAccount.id.toHexString(), session);
        if (staff && staff.role === "ADMIN" && staff.status === "ACTIVE") {
          try {
            await assertStaffAccess(
              staffAccount.id.toHexString(),
              "support.read",
              session,
            );
            eligible = true;
          } catch (error) {
            if (!isStaffCapabilityForbidden(error)) throw error;
          }
        }
      }

      if (!eligible || !staffAccount) {
        await appendSupportEvent(
          {
            actorId: ownerId.toHexString(),
            ownerId: ownerId.toHexString(),
            staffId: staffAccount ? staffAccount.id.toHexString() : null,
            consentId: null,
            requestId: actor.requestId,
            operation: "DIAGNOSTICS_DENIED",
            reason: "STAFF_INELIGIBLE",
            outcome: "DENIED",
          },
          session,
        );
        return { error: new AppError(SUPPORT_ERROR.STAFF_UNAVAILABLE) };
      }

      if (staffAccount.id.toHexString() === ownerId.toHexString()) {
        await appendSupportEvent(
          {
            actorId: ownerId.toHexString(),
            ownerId: ownerId.toHexString(),
            staffId: staffAccount.id.toHexString(),
            consentId: null,
            requestId: actor.requestId,
            operation: "DIAGNOSTICS_DENIED",
            reason: "TARGET_MISMATCH",
            outcome: "DENIED",
          },
          session,
        );
        return { error: new AppError(SUPPORT_ERROR.SELF_CONSENT) };
      }

      const now = new Date();
      const previous = await findActiveSupportConsents(
        ownerId,
        staffAccount.id,
        SUPPORT_SCOPE,
        now,
        session,
      );
      for (const row of previous) {
        const revoked = await markConsentRevoked(row._id, now, session);
        if (revoked.changed) {
          await appendSupportEvent(
            {
              actorId: ownerId.toHexString(),
              ownerId: ownerId.toHexString(),
              staffId: staffAccount.id.toHexString(),
              consentId: row._id.toHexString(),
              requestId: actor.requestId,
              operation: "CONSENT_REVOKED",
              reason: "ACTIVE",
              outcome: "ALLOWED",
            },
            session,
          );
        }
      }

      const created: SupportConsentRow = {
        _id: new mongoose.Types.ObjectId(),
        ownerId,
        staffId: staffAccount.id,
        staffEmail: staffAccount.emailKey,
        scope: SUPPORT_SCOPE,
        createdAt: now,
        expiresAt: new Date(now.getTime() + SUPPORT_CONSENT_TTL_MS),
        revokedAt: null,
        revision: 0,
      };
      await insertSupportConsent(created, session);
      await appendSupportEvent(
        {
          actorId: ownerId.toHexString(),
          ownerId: ownerId.toHexString(),
          staffId: staffAccount.id.toHexString(),
          consentId: created._id.toHexString(),
          requestId: actor.requestId,
          operation: "CONSENT_GRANTED",
          reason: "ACTIVE",
          outcome: "ALLOWED",
        },
        session,
      );
      return { consent: toSummary(created, now) };
    });
  } catch (error) {
    if (isGuardUnavailable(error)) {
      throw new AppError(SUPPORT_ERROR.UNAVAILABLE, { cause: error });
    }
    throw error;
  }

  if ("error" in outcome) throw outcome.error;
  return { consent: outcome.consent };
}

type RevokeOutcome = { error: AppError } | { consent: ConsentSummary };

const revokeConsentWithoutGuard = async (
  ownerId: mongoose.Types.ObjectId,
  consentId: mongoose.Types.ObjectId,
  requestId: string,
): Promise<RevokeOutcome> => {
  const existing = await findSupportConsentById(consentId);
  if (!existing || existing.ownerId.toHexString() !== ownerId.toHexString()) {
    return { error: new AppError(SUPPORT_ERROR.NOT_FOUND) };
  }
  if (existing.revokedAt !== null) {
    return { consent: toSummary(existing) };
  }
  const now = new Date();
  const revoked = await markConsentRevoked(consentId, now);
  if (revoked.changed && revoked.row) {
    try {
      await appendSupportEvent({
        actorId: ownerId.toHexString(),
        ownerId: ownerId.toHexString(),
        staffId: existing.staffId.toHexString(),
        consentId: consentId.toHexString(),
        requestId,
        operation: "CONSENT_REVOKED",
        reason: "ACTIVE",
        outcome: "ALLOWED",
      });
    } catch {
      // Revocation must remain available when the audit guard is unavailable.
    }
    return { consent: toSummary(revoked.row, now) };
  }
  const latest = revoked.row ?? (await findSupportConsentById(consentId));
  if (!latest || latest.ownerId.toHexString() !== ownerId.toHexString()) {
    return { error: new AppError(SUPPORT_ERROR.NOT_FOUND) };
  }
  return { consent: toSummary(latest, now) };
};

export async function revokeConsent(
  actor: SupportActor,
  id: string,
): Promise<{ consent: ConsentSummary }> {
  const ownerId = requireActor(actor);
  const consentId = parseObjectId(id);
  if (!consentId) throw new AppError(SUPPORT_ERROR.NOT_FOUND);

  let outcome: RevokeOutcome;
  try {
    outcome = await runSupportTransaction(async (session) => {
      await lockAccess(session);
      await lockSupportGuard(session);
      const row = await findSupportConsentById(consentId, session);
      if (!row) {
        await appendSupportEvent(
          {
            actorId: ownerId.toHexString(),
            ownerId: null,
            staffId: null,
            consentId: consentId.toHexString(),
            requestId: actor.requestId,
            operation: "DIAGNOSTICS_DENIED",
            reason: "TARGET_MISMATCH",
            outcome: "DENIED",
          },
          session,
        );
        return { error: new AppError(SUPPORT_ERROR.NOT_FOUND) };
      }
      if (row.ownerId.toHexString() !== ownerId.toHexString()) {
        await appendSupportEvent(
          {
            actorId: ownerId.toHexString(),
            ownerId: row.ownerId.toHexString(),
            staffId: row.staffId.toHexString(),
            consentId: row._id.toHexString(),
            requestId: actor.requestId,
            operation: "DIAGNOSTICS_DENIED",
            reason: "TARGET_MISMATCH",
            outcome: "DENIED",
          },
          session,
        );
        return { error: new AppError(SUPPORT_ERROR.NOT_FOUND) };
      }
      if (row.revokedAt !== null) {
        return { consent: toSummary(row) };
      }
      const now = new Date();
      const revoked = await markConsentRevoked(row._id, now, session);
      if (revoked.changed && revoked.row) {
        await appendSupportEvent(
          {
            actorId: ownerId.toHexString(),
            ownerId: ownerId.toHexString(),
            staffId: row.staffId.toHexString(),
            consentId: row._id.toHexString(),
            requestId: actor.requestId,
            operation: "CONSENT_REVOKED",
            reason: "ACTIVE",
            outcome: "ALLOWED",
          },
          session,
        );
        return { consent: toSummary(revoked.row, now) };
      }
      const latest =
        revoked.row ?? (await findSupportConsentById(row._id, session));
      if (!latest || latest.ownerId.toHexString() !== ownerId.toHexString()) {
        return { error: new AppError(SUPPORT_ERROR.NOT_FOUND) };
      }
      return { consent: toSummary(latest, now) };
    });
  } catch (error) {
    if (!isGuardUnavailable(error)) throw error;
    outcome = await revokeConsentWithoutGuard(
      ownerId,
      consentId,
      actor.requestId,
    );
  }

  if ("error" in outcome) throw outcome.error;
  return { consent: outcome.consent };
}

const normalizeLimit = (limit: number | undefined): number => {
  if (limit === undefined) return DEFAULT_STAFF_LIMIT;
  if (
    typeof limit !== "number" ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_STAFF_LIMIT
  ) {
    throw new AppError(SUPPORT_ERROR.INVALID);
  }
  return limit;
};

export async function listStaffConsents(
  actor: SupportActor,
  filters: SupportConsentFilters,
): Promise<{ items: ConsentSummary[]; nextCursor: string | null }> {
  assertDiagnosticsEnabled();
  const staffId = requireActor(actor);
  const staffIdHex = staffId.toHexString();
  const limit = normalizeLimit(filters?.limit);
  const fingerprint = { staffId: staffIdHex };

  let after: { at: Date; id: mongoose.Types.ObjectId } | null = null;
  try {
    const decoded = decodeCursor(
      STAFF_CURSOR_RESOURCE,
      fingerprint,
      filters?.cursor,
    );
    if (decoded) {
      const id = parseObjectId(decoded.id);
      if (!id) throw new AppError(SUPPORT_ERROR.INVALID);
      after = { at: decoded.at, id };
    }
  } catch (error) {
    if (error instanceof AppError) {
      throw new AppError(SUPPORT_ERROR.INVALID);
    }
    throw error;
  }

  return runSupportTransaction(async (session) => {
    const account = await readAccess(staffIdHex, session);
    if (!account || account.sessionVersion !== actor.sessionVersion) {
      throw new AppError(AUTH_ERROR.SESSION_REVOKED);
    }
    if (account.role !== "ADMIN" || account.status !== "ACTIVE") {
      throw new AppError(SUPPORT_ERROR.FORBIDDEN);
    }
    try {
      await assertStaffAccess(staffIdHex, "support.read", session);
    } catch (error) {
      if (isStaffCapabilityForbidden(error)) {
        throw new AppError(SUPPORT_ERROR.FORBIDDEN);
      }
      throw error;
    }

    const now = new Date();
    const rows = await listStaffConsentPage({
      staffId,
      now,
      limit,
      after,
      session,
    });
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursor(
            STAFF_CURSOR_RESOURCE,
            fingerprint,
            last.createdAt,
            last._id.toHexString(),
          )
        : null;
    return {
      items: pageRows.map((row) => toSummary(row, now)),
      nextCursor,
    };
  });
}

type DiagnosticsOutcome = { error: AppError } | { consent: ConsentSummary };

export async function authorizeDiagnostics(
  actor: SupportActor,
  id: string,
): Promise<ConsentSummary> {
  assertDiagnosticsEnabled();
  const staffId = requireActor(actor);
  const staffIdHex = staffId.toHexString();
  const consentId = parseObjectId(id);
  if (!consentId) throw new AppError(SUPPORT_ERROR.CONSENT_NOT_ACTIVE);

  let outcome: DiagnosticsOutcome;
  try {
    outcome = await runSupportTransaction(async (session) => {
      await lockAccess(session);
      await lockSupportGuard(session);
      const now = new Date();
      const account = await readAccess(staffIdHex, session);
      const consent = await findSupportConsentById(consentId, session);

      const deny = async (
        reason: SupportEventReason,
      ): Promise<DiagnosticsOutcome> => {
        await appendSupportEvent(
          {
            actorId: staffIdHex,
            ownerId: consent ? consent.ownerId.toHexString() : null,
            staffId: consent ? consent.staffId.toHexString() : staffIdHex,
            consentId: consentId.toHexString(),
            requestId: actor.requestId,
            operation: "DIAGNOSTICS_DENIED",
            reason,
            outcome: "DENIED",
          },
          session,
        );
        return { error: new AppError(SUPPORT_ERROR.CONSENT_NOT_ACTIVE) };
      };

      if (!account || account.sessionVersion !== actor.sessionVersion) {
        await appendSupportEvent(
          {
            actorId: staffIdHex,
            ownerId: consent ? consent.ownerId.toHexString() : null,
            staffId: staffIdHex,
            consentId: consentId.toHexString(),
            requestId: actor.requestId,
            operation: "DIAGNOSTICS_DENIED",
            reason: "STAFF_INELIGIBLE",
            outcome: "DENIED",
          },
          session,
        );
        return { error: new AppError(AUTH_ERROR.SESSION_REVOKED) };
      }
      if (account.role !== "ADMIN" || account.status !== "ACTIVE") {
        return deny("STAFF_INELIGIBLE");
      }
      try {
        await assertStaffAccess(staffIdHex, "support.read", session);
      } catch (error) {
        if (isStaffCapabilityForbidden(error)) {
          return deny("STAFF_INELIGIBLE");
        }
        throw error;
      }
      if (!consent) return deny("TARGET_MISMATCH");
      if (consent.staffId.toHexString() !== staffIdHex) {
        return deny("STAFF_MISMATCH");
      }
      if (consent.revokedAt !== null) return deny("REVOKED");
      if (now.getTime() >= consent.expiresAt.getTime()) {
        return deny("EXPIRED");
      }
      if (
        !canSupport(
          {
            staffId: consent.staffId.toHexString(),
            ownerId: consent.ownerId.toHexString(),
            scope: consent.scope,
            revokedAt: consent.revokedAt,
            createdAt: consent.createdAt,
            expiresAt: consent.expiresAt,
          },
          staffIdHex,
          consent.ownerId.toHexString(),
          now,
        )
      ) {
        return deny("TARGET_MISMATCH");
      }
      const owner = await readAccess(consent.ownerId.toHexString(), session);
      if (!owner || owner.status !== "ACTIVE") {
        return deny("OWNER_INACTIVE");
      }
      await appendSupportEvent(
        {
          actorId: staffIdHex,
          ownerId: consent.ownerId.toHexString(),
          staffId: staffIdHex,
          consentId: consent._id.toHexString(),
          requestId: actor.requestId,
          operation: "DIAGNOSTICS_READ",
          reason: "ACTIVE",
          outcome: "ALLOWED",
        },
        session,
      );
      return { consent: toSummary(consent, now) };
    });
  } catch (error) {
    if (isGuardUnavailable(error)) {
      throw new AppError(SUPPORT_ERROR.UNAVAILABLE, { cause: error });
    }
    throw error;
  }

  if ("error" in outcome) throw outcome.error;
  return outcome.consent;
}

export async function cleanupSupportConsents(
  ownerId: string | mongoose.Types.ObjectId,
  session?: ClientSession,
): Promise<void> {
  const objectId = parseObjectId(ownerId);
  if (!objectId) return;
  await deleteSupportConsentsForOwner(objectId, session);
}

export async function migrateSupport(): Promise<void> {
  await createSupportCollections();
  await ensureSupportIndexes();
  await ensureSupportEventIndexes();
  await runSupportTransaction(async (session) => {
    await initializeSupportGuard(session);
  });
}

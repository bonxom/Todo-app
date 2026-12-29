import type { ClientSession } from "mongoose";
import { attachmentRepository as repository } from "./attachment.repository.js";
import { AppError } from "../../shared/errors/AppError.js";
import { ATTACHMENT_ERROR, STORAGE_QUOTA_ERROR } from "./attachment.errors.js";
import type { EntitlementPlan } from "../../shared/config/planLimits.js";

export type StorageAdmissionMode = "report_only" | "enforce";

export type StorageLimitResolution = {
  plan: EntitlementPlan;
  limitBytes: number;
};

export type StorageAdmissionConfig = {
  getMode: () => StorageAdmissionMode;
  withGuard: <T>(
    ownerId: string,
    fn: (session: ClientSession) => Promise<T>,
  ) => Promise<T>;
  resolveStorageLimit: (
    ownerId: string,
    session: ClientSession,
  ) => Promise<StorageLimitResolution>;
};

export type StagingAttachmentRecord = {
  _id: string;
  userId: string;
  conversationId: string;
  objectKey: string;
  name: string;
  mimeType: string;
  size: number;
};

let admission: StorageAdmissionConfig | undefined;

export function configureStorageAdmission(
  config: StorageAdmissionConfig | undefined,
): void {
  admission = config;
}

export function sumAttachmentBytes(
  ownerId: string,
  session?: ClientSession,
): Promise<number> {
  return repository.sumAttachmentBytes(ownerId, session);
}

const currentMode = (): StorageAdmissionMode => {
  if (admission) return admission.getMode();
  const raw = process.env.ENTITLEMENTS_ENFORCEMENT;
  if (raw === undefined || raw === "report_only") return "report_only";
  if (raw === "enforce") return "enforce";
  throw new Error(
    'ENTITLEMENTS_ENFORCEMENT must be "report_only" or "enforce"',
  );
};

let lastWarningAt = 0;
let suppressedWarnings = 0;

const warnStorage = (message: string): void => {
  const now = Date.now();
  if (now - lastWarningAt < 60_000) {
    suppressedWarnings += 1;
    return;
  }
  const suppressed = suppressedWarnings;
  lastWarningAt = now;
  suppressedWarnings = 0;
  console.warn(
    suppressed > 0 ? `${message} (suppressed ${suppressed})` : message,
  );
};

async function admitInGuard(
  config: StorageAdmissionConfig,
  mode: StorageAdmissionMode,
  record: StagingAttachmentRecord,
  session: ClientSession,
): Promise<{ overLimit: boolean }> {
  const { plan, limitBytes } = await config.resolveStorageLimit(
    record.userId,
    session,
  );
  if (plan !== "FREE" && plan !== "PRO") {
    throw new Error("Invalid storage plan");
  }
  if (!Number.isSafeInteger(limitBytes) || limitBytes < 0) {
    throw new Error("Invalid storage limit");
  }
  const usedBytes = await repository.sumAttachmentBytes(record.userId, session);
  const incomingBytes = record.size;
  const overLimit = usedBytes + incomingBytes > limitBytes;
  if (overLimit && mode === "enforce") {
    throw new AppError(STORAGE_QUOTA_ERROR.EXCEEDED, {
      details: { plan, limitBytes, usedBytes, incomingBytes },
    });
  }
  await repository.create(record, session);
  return { overLimit };
}

export async function stageAttachmentRecord(
  record: StagingAttachmentRecord,
): Promise<StagingAttachmentRecord> {
  let mode: StorageAdmissionMode;
  try {
    mode = currentMode();
  } catch {
    throw new AppError(ATTACHMENT_ERROR.UNAVAILABLE);
  }
  const config = admission;
  if (!config) {
    if (mode === "enforce") throw new AppError(ATTACHMENT_ERROR.UNAVAILABLE);
    await repository.create(record);
    return record;
  }
  try {
    const result = await config.withGuard(record.userId, (session) =>
      admitInGuard(config, mode, record, session),
    );
    if (result.overLimit) {
      warnStorage("Attachment storage would-deny (report_only)");
    }
    return record;
  } catch (error) {
    if (
      error instanceof AppError &&
      error.code === STORAGE_QUOTA_ERROR.EXCEEDED.code
    ) {
      throw error;
    }
    if (mode === "enforce") throw new AppError(ATTACHMENT_ERROR.UNAVAILABLE);
    warnStorage("Attachment storage admission unavailable (report_only)");
    await repository.create(record);
    return record;
  }
}

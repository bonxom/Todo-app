import type { ClientSession } from "mongoose";
import { AppError } from "../errors/AppError.js";
import { ADMIN_ERROR } from "../errors/definitions/adminErrors.js";

export type StaffCapabilityAssertion = (
  accountId: string,
  capability: string,
  session: ClientSession,
) => Promise<void>;

let assertion: StaffCapabilityAssertion | undefined;

export function configureStaffAccess(
  next: StaffCapabilityAssertion | undefined,
): void {
  assertion = next;
}

export async function assertStaffAccess(
  actorId: string,
  capability: string,
  session: ClientSession,
): Promise<void> {
  if (!assertion) {
    throw new AppError({
      ...ADMIN_ERROR.UNAVAILABLE,
      message: "Staff access policy is unavailable",
    });
  }
  await assertion(actorId, capability, session);
}

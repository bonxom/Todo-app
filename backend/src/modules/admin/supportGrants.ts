import {
  readSyncDiagnostics,
  type ConnectionDiagnostic,
  type DiagnosticErrorCode,
  type DiagnosticStatus,
} from "../integrations/index.js";
import {
  authorizeDiagnostics,
  canSupport,
  grantConsent,
  listOwnerConsents,
  listStaffConsents,
  revokeConsent,
  type ConsentSummary,
  type SupportActor,
} from "../users/index.js";

export {
  authorizeDiagnostics,
  canSupport,
  grantConsent,
  listOwnerConsents,
  listStaffConsents,
  revokeConsent,
};
export type { ConsentSummary, SupportActor };
export type { ConnectionDiagnostic, DiagnosticErrorCode, DiagnosticStatus };

export type SupportDiagnostics = {
  consentId: string;
  ownerId: string;
  staffId: string;
  scope: ConsentSummary["scope"];
  asOf: string;
  expiresAt: string;
  overall: DiagnosticStatus;
  connections: ConnectionDiagnostic[];
};

export function supportDiagnosticsEnabled(): boolean {
  return process.env.SUPPORT_DIAGNOSTICS_ENABLED === "true";
}

export async function readSupportDiagnostics(
  consent: ConsentSummary,
): Promise<SupportDiagnostics> {
  const diagnostics = await readSyncDiagnostics(consent.ownerId);
  return {
    consentId: consent.id,
    ownerId: consent.ownerId,
    staffId: consent.staffId,
    scope: consent.scope,
    asOf: new Date().toISOString(),
    expiresAt: consent.expiresAt,
    overall: diagnostics.overall,
    connections: diagnostics.connections,
  };
}

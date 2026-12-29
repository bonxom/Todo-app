import { z } from "zod";
import axiosInstance from "./httpClient";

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

export type DiagnosticStatus =
  "CONNECTED" | "NEEDS_REAUTH" | "ERROR" | "NOT_CONNECTED" | "UNKNOWN";

export type DiagnosticErrorCode =
  | "REAUTH_REQUIRED"
  | "PERMISSION_DENIED"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "UPSTREAM_ERROR"
  | "TOKEN_REVOKED_OR_EXPIRED"
  | "INVALID_RESPONSE"
  | "UNKNOWN";

export type ConnectionDiagnostic = {
  service: "gmail" | "outlook" | "teams";
  status: DiagnosticStatus;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastErrorCode: DiagnosticErrorCode | null;
};

export type SupportDiagnostics = {
  consentId: string;
  ownerId: string;
  staffId: string;
  scope: SupportScope;
  asOf: string;
  expiresAt: string;
  overall: DiagnosticStatus;
  connections: ConnectionDiagnostic[];
};

const OWNER_PATH = "/api/support/consents";
const STAFF_PATH = "/api/admin/support/consents";

const timestampSchema = z.string().datetime({ offset: true });

const consentSummarySchema: z.ZodType<ConsentSummary> = z
  .object({
    id: z.string().min(1),
    ownerId: z.string().min(1),
    staffId: z.string().min(1),
    staffEmail: z.string().min(1),
    scope: z.literal("SYNC_DIAGNOSTICS"),
    createdAt: timestampSchema,
    expiresAt: timestampSchema,
    revokedAt: timestampSchema.nullable(),
    state: z.enum(["ACTIVE", "EXPIRED", "REVOKED"]),
  })
  .strict();

const consentEnvelopeSchema = z
  .object({ consent: consentSummarySchema })
  .strict();

const consentListSchema = z
  .object({ items: z.array(consentSummarySchema) })
  .strict();

const staffConsentListSchema = z
  .object({
    items: z.array(consentSummarySchema),
    nextCursor: z.string().nullable(),
  })
  .strict();

export const supportService = {
  list(signal?: AbortSignal): Promise<{ items: ConsentSummary[] }> {
    return axiosInstance
      .get<unknown>(OWNER_PATH, { signal })
      .then((response) => consentListSchema.parse(response.data));
  },
  grant(staffEmail: string): Promise<{ consent: ConsentSummary }> {
    return axiosInstance
      .post<unknown>(OWNER_PATH, {
        staffEmail,
        scope: "SYNC_DIAGNOSTICS",
      })
      .then((response) => consentEnvelopeSchema.parse(response.data));
  },
  revoke(id: string): Promise<{ consent: ConsentSummary }> {
    return axiosInstance
      .post<unknown>(`${OWNER_PATH}/${encodeURIComponent(id)}/revoke`)
      .then((response) => consentEnvelopeSchema.parse(response.data));
  },
  staffList(
    cursor?: string,
    signal?: AbortSignal,
  ): Promise<{ items: ConsentSummary[]; nextCursor: string | null }> {
    return axiosInstance
      .get<unknown>(STAFF_PATH, {
        params: cursor ? { cursor } : undefined,
        signal,
      })
      .then((response) => staffConsentListSchema.parse(response.data));
  },
  diagnostics(id: string, signal?: AbortSignal): Promise<SupportDiagnostics> {
    return axiosInstance
      .get<SupportDiagnostics>(
        `${STAFF_PATH}/${encodeURIComponent(id)}/diagnostics`,
        { signal },
      )
      .then((response) => response.data);
  },
} as const;

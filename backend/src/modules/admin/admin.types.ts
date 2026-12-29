import type { AccountSummary, Paging, Snapshot } from "../users/index.js";

export type {
  AccountFilters,
  AccountSummary,
  Page,
  Paging,
  RegistrationStats,
  Role,
  Snapshot,
  Status,
} from "../users/index.js";

export type Action =
  "SUSPEND" | "RESTORE" | "REVOKE_SESSIONS" | "PROMOTE" | "DEMOTE";

export type Reason =
  "SUPPORT_REQUEST" | "SECURITY" | "POLICY" | "STAFF_CHANGE" | "CORRECTION";

export type ActionInput = {
  action: Action;
  reasonCode: Reason;
  expectedRevision: number;
};

export type AuditEvent = {
  id: string;
  occurredAt: string;
  actorId: string;
  targetId: string;
  requestId: string;
  action: Action;
  reasonCode: Reason;
  before: Snapshot;
  after: Snapshot;
};

export type AuditFilters = Paging & {
  actorId?: string;
  targetId?: string;
  action?: Action;
  from?: string;
  before?: string;
};

export type Detail = AccountSummary & {
  counts: Record<"tasks" | "projects" | "categories", number | null>;
  recentEvents: AuditEvent[];
};

export type Overview = {
  asOf: string;
  total: number;
  active: number;
  suspended: number;
  registrations7d: number;
  dailyRegistrations: { date: string; count: number }[];
  recentEvents: AuditEvent[] | null;
};

export type ActionResult = { account: AccountSummary; eventId: string };

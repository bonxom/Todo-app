export type Role = "USER" | "ADMIN";

export type Status = "ACTIVE" | "SUSPENDED";

export type AccountSummary = {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: Status;
  createdAt: string;
  accessRevision: number;
};

export type Snapshot = Pick<
  AccountSummary,
  "role" | "status" | "accessRevision"
>;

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

export type Page<T> = {
  items: T[];
  nextCursor: string | null;
};

export type Paging = {
  cursor?: string;
  limit?: number;
};

export type AccountFilters = Paging & {
  q?: string;
  role?: Role;
  status?: Status;
  createdFrom?: string;
  createdBefore?: string;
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

export type RegistrationStats = {
  asOf: string;
  total: number;
  active: number;
  suspended: number;
  registrations7d: number;
  dailyRegistrations: { date: string; count: number }[];
};

export type Overview = RegistrationStats & {
  recentEvents: AuditEvent[] | null;
};

export type ActionResult = {
  account: AccountSummary;
  eventId: string;
};

export type AdminActor = {
  id: string;
  revision: number;
};

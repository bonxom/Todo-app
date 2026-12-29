import { countOwnedCategories } from "../categories/index.js";
import { countOwnedProjects } from "../projects/index.js";
import { countOwnedTasks } from "../tasks/index.js";
import {
  getAccount,
  listAccounts as listAccountPage,
  registrationStats,
} from "../users/index.js";
import { listAuditEvents, recentAuditEvents } from "./audit.repository.js";
import type {
  AccountFilters,
  AccountSummary,
  AuditEvent,
  AuditFilters,
  Detail,
  Overview,
  Page,
} from "./admin.types.js";

const OVERVIEW_RECENT_LIMIT = 5;
const DETAIL_RECENT_LIMIT = 5;

const settleCount = async (
  count: () => Promise<number>,
): Promise<number | null> => {
  try {
    return await count();
  } catch {
    return null;
  }
};

export const getOverview = async (): Promise<Overview> => {
  const asOf = new Date();
  const stats = await registrationStats(asOf);
  let recentEvents: AuditEvent[] | null;
  try {
    recentEvents = await recentAuditEvents(OVERVIEW_RECENT_LIMIT);
  } catch {
    recentEvents = null;
  }
  return { ...stats, recentEvents };
};

export const listAccounts = (
  filters: AccountFilters,
): Promise<Page<AccountSummary>> => listAccountPage(filters);

export const getDetail = async (id: string): Promise<Detail | null> => {
  const account = await getAccount(id);
  if (!account) return null;

  const [tasks, projects, categories, recentEvents] = await Promise.all([
    settleCount(() => countOwnedTasks(id)),
    settleCount(() => countOwnedProjects(id)),
    settleCount(() => countOwnedCategories(id)),
    recentAuditEvents(DETAIL_RECENT_LIMIT, id),
  ]);

  return {
    ...account,
    counts: { tasks, projects, categories },
    recentEvents,
  };
};

export const listAudit = (filters: AuditFilters): Promise<Page<AuditEvent>> =>
  listAuditEvents(filters);

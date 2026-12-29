import axiosInstance from "./httpClient";
import type {
  AccountFilters,
  AccountSummary,
  ActionResult,
  ActionInput,
  AuditEvent,
  AuditFilters,
  Detail,
  Overview,
  Page,
} from "../types/admin";
import type { Health } from "../types/adminHealth";

const ADMIN_PATH = "/api/admin";

export const adminService = {
  overview(signal: AbortSignal): Promise<Overview> {
    return axiosInstance
      .get<Overview>(`${ADMIN_PATH}/overview`, { signal })
      .then((response) => response.data);
  },

  users(
    filters: AccountFilters,
    signal: AbortSignal,
  ): Promise<Page<AccountSummary>> {
    return axiosInstance
      .get<Page<AccountSummary>>(`${ADMIN_PATH}/users`, {
        params: filters,
        signal,
      })
      .then((response) => response.data);
  },

  detail(id: string, signal: AbortSignal): Promise<Detail> {
    return axiosInstance
      .get<Detail>(`${ADMIN_PATH}/users/${encodeURIComponent(id)}`, { signal })
      .then((response) => response.data);
  },

  audit(filters: AuditFilters, signal: AbortSignal): Promise<Page<AuditEvent>> {
    return axiosInstance
      .get<Page<AuditEvent>>(`${ADMIN_PATH}/audit`, {
        params: filters,
        signal,
      })
      .then((response) => response.data);
  },

  act(
    id: string,
    input: ActionInput,
    signal: AbortSignal,
  ): Promise<ActionResult> {
    return axiosInstance
      .post<ActionResult>(
        `${ADMIN_PATH}/users/${encodeURIComponent(id)}/actions`,
        input,
        { signal },
      )
      .then((response) => response.data);
  },

  health(signal: AbortSignal): Promise<Health> {
    return axiosInstance
      .get<Health>(`${ADMIN_PATH}/health`, { signal })
      .then((response) => response.data);
  },
} as const;

import type { AccountFilters, AuditFilters } from "@/shared/types/admin";

const canonicalFilters = (
  filters: Record<string, unknown>,
): Readonly<Record<string, unknown>> =>
  Object.freeze(
    Object.keys(filters)
      .filter((key) => filters[key] !== undefined && filters[key] !== "")
      .sort()
      .reduce<Record<string, unknown>>((result, key) => {
        result[key] = filters[key];
        return result;
      }, {}),
  );

export const adminKeys = Object.freeze({
  actor: (id: string, revision: number) =>
    Object.freeze(["admin", id, revision] as const),

  overview: (id: string, revision: number) =>
    Object.freeze([...adminKeys.actor(id, revision), "overview"] as const),

  users: (id: string, revision: number, filters: AccountFilters = {}) =>
    Object.freeze([
      ...adminKeys.actor(id, revision),
      "users",
      canonicalFilters(filters as Record<string, unknown>),
    ] as const),

  detail: (id: string, revision: number, accountId: string) =>
    Object.freeze([
      ...adminKeys.actor(id, revision),
      "users",
      "detail",
      accountId,
    ] as const),

  audit: (id: string, revision: number, filters: AuditFilters = {}) =>
    Object.freeze([
      ...adminKeys.actor(id, revision),
      "audit",
      canonicalFilters(filters as Record<string, unknown>),
    ] as const),
});

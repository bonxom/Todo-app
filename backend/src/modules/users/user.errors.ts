import type { ErrorDefinition } from "../../shared/errors/ErrorDefinition.js";
export { USER_ERROR } from "../../shared/errors/definitions/userErrors.js";

export const LEGACY_ACCOUNT_ROUTE_RETIRED = {
  code: "USER_0006",
  message: "This account management endpoint has been retired",
  statusCode: 410,
} as const satisfies ErrorDefinition;

export const ACCOUNT_ACCESS_GUARD_UNAVAILABLE = {
  code: "USER_0007",
  message: "Account access guard is not initialized",
  statusCode: 503,
} as const satisfies ErrorDefinition;

export const ACCOUNT_DELETE_CONFLICT = {
  code: "USER_0008",
  message: "Account cannot be deleted while workspace data is inconsistent",
  statusCode: 409,
} as const satisfies ErrorDefinition;

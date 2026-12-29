import type { ErrorDefinition } from "../ErrorDefinition.js";

export const ADMIN_ERROR = {
  INVALID: {
    code: "ADMIN_0001",
    message: "Invalid admin request",
    statusCode: 400,
  },
  FORBIDDEN: {
    code: "ADMIN_0002",
    message: "Admin action is not allowed",
    statusCode: 403,
  },
  NOT_FOUND: {
    code: "ADMIN_0003",
    message: "Account not found",
    statusCode: 404,
  },
  CONFLICT: {
    code: "ADMIN_0004",
    message: "Account state conflict",
    statusCode: 409,
  },
  UNAVAILABLE: {
    code: "ADMIN_0005",
    message: "Admin service unavailable",
    statusCode: 503,
  },
  WRITES_DISABLED: {
    code: "ADMIN_WRITES_DISABLED",
    message: "Admin writes are disabled",
    statusCode: 503,
  },
  LAST_RECOVERY_ADMIN: {
    code: "ADMIN_LAST_RECOVERY_ADMIN",
    message: "At least one active recovery admin is required",
    statusCode: 409,
  },
} as const satisfies Record<string, ErrorDefinition>;

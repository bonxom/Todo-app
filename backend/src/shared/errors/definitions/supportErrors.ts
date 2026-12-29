import type { ErrorDefinition } from "../ErrorDefinition.js";

export const SUPPORT_ERROR = {
  INVALID: {
    code: "SUPPORT_INVALID",
    message: "Invalid support request",
    statusCode: 400,
  },
  STAFF_UNAVAILABLE: {
    code: "SUPPORT_STAFF_UNAVAILABLE",
    message: "Support staff is unavailable",
    statusCode: 400,
  },
  FORBIDDEN: {
    code: "SUPPORT_FORBIDDEN",
    message: "Support action is not allowed",
    statusCode: 403,
  },
  SELF_CONSENT: {
    code: "SUPPORT_SELF_CONSENT",
    message: "Self consent is not allowed",
    statusCode: 403,
  },
  DISABLED: {
    code: "SUPPORT_DISABLED",
    message: "Support diagnostics are disabled",
    statusCode: 403,
  },
  CONSENT_NOT_ACTIVE: {
    code: "SUPPORT_CONSENT_NOT_ACTIVE",
    message: "Support consent is not active",
    statusCode: 403,
  },
  NOT_FOUND: {
    code: "SUPPORT_NOT_FOUND",
    message: "Support resource not found",
    statusCode: 404,
  },
  UNAVAILABLE: {
    code: "SUPPORT_UNAVAILABLE",
    message: "Support service unavailable",
    statusCode: 503,
  },
} as const satisfies Record<string, ErrorDefinition>;

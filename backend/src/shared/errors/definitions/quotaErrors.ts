import type { ErrorDefinition } from "../ErrorDefinition.js";

export const AI_QUOTA_ERROR = {
  EXCEEDED: {
    code: "AI_QUOTA_EXCEEDED",
    message: "Daily AI operation limit reached",
    statusCode: 429,
  },
  UNAVAILABLE: {
    code: "AI_QUOTA_UNAVAILABLE",
    message: "AI temporarily unavailable",
    statusCode: 503,
  },
} as const satisfies Record<string, ErrorDefinition>;

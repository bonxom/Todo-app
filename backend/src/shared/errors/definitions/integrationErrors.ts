import type { ErrorDefinition } from "../ErrorDefinition.js";

export const INTEGRATION_ERROR = {
  PROVIDER_NOT_CONFIGURED: {
    code: "INT_0001",
    message: "Integration provider is not configured on this server.",
    statusCode: 503,
  },
  INVALID_PROVIDER: {
    code: "INT_0002",
    message: "Unsupported integration provider.",
    statusCode: 400,
  },
  INVALID_RETURN_PATH: {
    code: "INT_0003",
    message: "Return path is not allowed.",
    statusCode: 400,
  },
  CONNECTION_NOT_FOUND: {
    code: "INT_0004",
    message: "Integration connection not found.",
    statusCode: 404,
  },
  SERVICE_UNAVAILABLE: {
    code: "INT_0005",
    message:
      "This integration service is unavailable on the connected account.",
    statusCode: 400,
  },
  OAUTH_STATE_INVALID: {
    code: "INT_0006",
    message: "OAuth state is invalid or expired.",
    statusCode: 400,
  },
  OAUTH_EXCHANGE_FAILED: {
    code: "INT_0007",
    message: "Failed to complete OAuth authentication with the provider.",
    statusCode: 502,
  },
  REAUTH_REQUIRED: {
    code: "INT_0008",
    message: "Connection requires re-authentication in Settings.",
    statusCode: 401,
  },
  UPSTREAM_FAILED: {
    code: "INT_0009",
    message: "External integration request failed.",
    statusCode: 502,
  },
} as const satisfies Record<string, ErrorDefinition>;

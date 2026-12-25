import { AppError } from "../../../shared/errors/AppError.js";
import { INTEGRATION_ERROR } from "../integrations.errors.js";

export const UPSTREAM_CONNECT_TIMEOUT_MS = 10_000;

export type ConnectorErrorCode =
  | "CONNECTOR_REAUTH_REQUIRED"
  | "CONNECTOR_PERMISSION_DENIED"
  | "CONNECTOR_RATE_LIMITED"
  | "CONNECTOR_TIMEOUT"
  | "CONNECTOR_UPSTREAM_ERROR";

export interface UpstreamFailure {
  code: ConnectorErrorCode;
  message: string;
}

export interface UpstreamFailureInput {
  status?: number | null;
  bodySnippet?: string;
  error?: unknown;
}

export function isAbortOrTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if (!("name" in error)) return false;
  return error.name === "AbortError" || error.name === "TimeoutError";
}

export function mapUpstreamFailure(
  input: UpstreamFailureInput = {},
): UpstreamFailure {
  if (input.status === 401) {
    return {
      code: "CONNECTOR_REAUTH_REQUIRED",
      message: "Connection requires re-authentication in Settings.",
    };
  }
  if (input.status === 403) {
    return {
      code: "CONNECTOR_PERMISSION_DENIED",
      message: "Permission denied by the external provider.",
    };
  }
  if (input.status === 429) {
    return {
      code: "CONNECTOR_RATE_LIMITED",
      message: "External provider rate limit exceeded. Try again later.",
    };
  }
  if (isAbortOrTimeoutError(input.error)) {
    return {
      code: "CONNECTOR_TIMEOUT",
      message: "External provider request timed out.",
    };
  }
  if (typeof input.status === "number") {
    return {
      code: "CONNECTOR_UPSTREAM_ERROR",
      message: `External provider request failed (HTTP ${input.status}).`,
    };
  }
  return {
    code: "CONNECTOR_UPSTREAM_ERROR",
    message: "External provider request failed.",
  };
}

export class UpstreamRequestError extends Error {
  public readonly source: string;
  public readonly code: ConnectorErrorCode;
  public readonly status: number | null;

  constructor(
    source: string,
    failure: UpstreamFailure,
    status: number | null = null,
  ) {
    super(failure.message);
    this.name = "UpstreamRequestError";
    this.source = source;
    this.code = failure.code;
    this.status = status;
  }
}

export function normalizeUpstreamError(
  source: string,
  status: number | null,
  bodySnippet?: string,
): never {
  const failure = mapUpstreamFailure({ status, bodySnippet });
  throw new UpstreamRequestError(source, failure, status);
}

export function toConnectorFailure(error: unknown): UpstreamFailure {
  if (error instanceof UpstreamRequestError) {
    return { code: error.code, message: error.message };
  }
  if (
    error instanceof AppError &&
    error.code === INTEGRATION_ERROR.REAUTH_REQUIRED.code
  ) {
    return mapUpstreamFailure({ status: 401 });
  }
  if (isAbortOrTimeoutError(error)) {
    return mapUpstreamFailure({ error });
  }
  return mapUpstreamFailure({ status: null });
}

import i18n from "../i18n";

export interface ValidationIssueDetail {
  readonly fieldName: string;
  readonly message: string;
}

export const parseRetryAfterSeconds = (
  value: string | number | null | undefined,
): number | undefined => {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  }
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
};

export const readRetryAfterHeader = (headers: unknown): string | undefined => {
  if (!headers || typeof headers !== "object") return undefined;
  if ("get" in headers && typeof headers.get === "function") {
    const value: unknown = headers.get("Retry-After");
    if (typeof value === "string") return value;
    if (typeof value === "number") return String(value);
    return undefined;
  }
  if ("retry-after" in headers) {
    const value = headers["retry-after"];
    if (typeof value === "string") return value;
    if (typeof value === "number") return String(value);
    if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  }
  if ("Retry-After" in headers) {
    const value = headers["Retry-After"];
    if (typeof value === "string") return value;
    if (typeof value === "number") return String(value);
  }
  return undefined;
};

const QUOTA_ERROR_CONFIG: Readonly<
  Record<
    string,
    {
      readonly status: number;
      readonly key: string;
      readonly hasReset: boolean;
    }
  >
> = {
  AI_QUOTA_EXCEEDED: {
    status: 429,
    key: "errors.quota.aiExceeded",
    hasReset: true,
  },
  AI_QUOTA_UNAVAILABLE: {
    status: 503,
    key: "errors.quota.aiUnavailable",
    hasReset: false,
  },
  STORAGE_QUOTA_EXCEEDED: {
    status: 413,
    key: "errors.quota.storageExceeded",
    hasReset: false,
  },
  STORAGE_QUOTA_UNAVAILABLE: {
    status: 503,
    key: "errors.quota.storageUnavailable",
    hasReset: false,
  },
};

export interface NormalizedQuotaError {
  readonly message: string;
  readonly retryAfterSeconds?: number;
}

export const normalizeQuotaError = (
  status: number | undefined,
  serverCode: string | undefined,
  retryAfterHeader?: string | number | null,
): NormalizedQuotaError | null => {
  if (!serverCode || status === undefined) return null;
  const config = QUOTA_ERROR_CONFIG[serverCode];
  if (!config || config.status !== status) return null;
  const retryAfterSeconds = config.hasReset
    ? parseRetryAfterSeconds(retryAfterHeader)
    : undefined;
  return retryAfterSeconds === undefined
    ? { message: i18n.t(config.key) }
    : { message: i18n.t(config.key), retryAfterSeconds };
};

export const getQuotaResetAtUtc = (
  retryAfterSeconds: number | undefined,
  nowMs: number = Date.now(),
): string | null => {
  if (
    retryAfterSeconds === undefined ||
    !Number.isFinite(retryAfterSeconds) ||
    retryAfterSeconds < 0
  ) {
    return null;
  }
  return new Date(nowMs + Math.floor(retryAfterSeconds) * 1000).toISOString();
};

export const getQuotaResetLabel = (
  retryAfterSeconds: number | undefined,
  nowMs: number = Date.now(),
): string | null => {
  const resetAt = getQuotaResetAtUtc(retryAfterSeconds, nowMs);
  if (!resetAt) return null;
  return i18n.t("errors.quota.resetAt", { time: resetAt.slice(11, 16) });
};

export class ApiError extends Error {
  public readonly retryAfterSeconds?: number;
  public readonly resetAtUtc?: string;

  constructor(
    message: string,
    public readonly status?: number,
    public readonly kind: "http" | "network" | "timeout" = "http",
    public readonly code?: string,
    public readonly cause?: unknown,
    public readonly serverCode?: string,
    public readonly details?: ValidationIssueDetail[],
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
    this.retryAfterSeconds = parseRetryAfterSeconds(retryAfterSeconds ?? null);
    this.resetAtUtc = getQuotaResetAtUtc(this.retryAfterSeconds) ?? undefined;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

export const getApiErrorMessage = (
  error: unknown,
  fallback = i18n.t("unexpectedError"),
): string => {
  if (error instanceof ApiError) {
    return error.message || fallback;
  }
  if (error instanceof Error) {
    return error.message || fallback;
  }
  return fallback;
};

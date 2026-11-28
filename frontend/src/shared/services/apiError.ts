import i18n from "../i18n";

export interface ValidationIssueDetail {
  readonly fieldName: string;
  readonly message: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly kind: "http" | "network" | "timeout" = "http",
    public readonly code?: string,
    public readonly cause?: unknown,
    public readonly serverCode?: string,
    public readonly details?: ValidationIssueDetail[],
  ) {
    super(message);
    this.name = "ApiError";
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

import { OpenAI } from "openai";
import type { ZodType } from "zod";
import { AppError } from "../errors/AppError.js";
import { AI_ERROR } from "../errors/definitions/aiErrors.js";

export const parseAiResponse = <T>(schema: ZodType<T>, content: string): T => {
  try {
    return schema.parse(JSON.parse(content));
  } catch (error: unknown) {
    throw new AppError(AI_ERROR.RESPONSE_INVALID, { cause: error });
  }
};

const CONTEXT_STATUSES = new Set([400, 413, 422]);
const EXCLUDED_STATUSES = new Set([401, 402, 403, 408, 429]);
const NETWORK_CODES: Record<string, true> = {
  ECONNRESET: true,
  ECONNREFUSED: true,
  ECONNABORTED: true,
  ENOTFOUND: true,
  EAI_AGAIN: true,
  ETIMEDOUT: true,
  EPIPE: true,
  EHOSTUNREACH: true,
  ENETUNREACH: true,
};
const EXCLUDED_ERROR_NAMES: Record<string, true> = {
  APIConnectionTimeoutError: true,
  APIConnectionError: true,
  APIUserAbortError: true,
};
const CONTEXT_EVIDENCE =
  /context_length_exceeded|maximum context length|prompt (?:is )?too long|context length exceeded|context window exceeded/i;

function hasContextEvidence(value: unknown): boolean {
  if (typeof value === "string") return CONTEXT_EVIDENCE.test(value);
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return [
    record.code,
    record.message,
    (record.error as Record<string, unknown> | undefined)?.code,
    (record.error as Record<string, unknown> | undefined)?.message,
  ].some((item) => typeof item === "string" && CONTEXT_EVIDENCE.test(item));
}

function isExcludedProviderFailure(value: unknown): boolean {
  if (
    value instanceof OpenAI.APIConnectionTimeoutError ||
    value instanceof OpenAI.APIConnectionError ||
    value instanceof OpenAI.APIUserAbortError
  ) {
    return true;
  }
  if (
    value instanceof AppError &&
    (value.code === AI_ERROR.PROVIDER_TIMEOUT.code ||
      value.code === AI_ERROR.CHAT_STREAM_UNSUPPORTED.code)
  ) {
    return true;
  }
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (
    typeof record.name === "string" &&
    Object.hasOwn(EXCLUDED_ERROR_NAMES, record.name)
  ) {
    return true;
  }
  if (
    typeof record.status === "number" &&
    (record.status >= 500 || EXCLUDED_STATUSES.has(record.status))
  ) {
    return true;
  }
  const nested = record.error as Record<string, unknown> | undefined;
  const codes = [record.code, nested?.code];
  if (
    codes.some(
      (code) =>
        code === "stream_not_supported" ||
        (typeof code === "string" && Object.hasOwn(NETWORK_CODES, code)),
    )
  ) {
    return true;
  }
  return false;
}

export function isContextLengthExceededError(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  let matched = false;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    if (isExcludedProviderFailure(current)) return false;
    if (
      current instanceof AppError &&
      current.code === AI_ERROR.CONTEXT_LENGTH_EXCEEDED.code
    ) {
      matched = true;
    }
    const record = current as Record<string, unknown>;
    if (
      typeof record.status === "number" &&
      CONTEXT_STATUSES.has(record.status) &&
      hasContextEvidence(current)
    ) {
      matched = true;
    }
    current = record.cause;
  }
  return matched;
}

export const callAiProvider = async <T>(
  operation: () => Promise<T>,
): Promise<T> => {
  try {
    return await operation();
  } catch (error: unknown) {
    if (error instanceof AppError) throw error;
    if (isContextLengthExceededError(error)) {
      throw new AppError(AI_ERROR.CONTEXT_LENGTH_EXCEEDED, { cause: error });
    }
    if (error instanceof OpenAI.APIConnectionTimeoutError) {
      throw new AppError(AI_ERROR.PROVIDER_TIMEOUT, { cause: error });
    }
    throw new AppError(AI_ERROR.PROVIDER_ERROR, { cause: error });
  }
};

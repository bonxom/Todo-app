import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import multer from "multer";
import { OpenAI } from "openai";
import { ZodError } from "zod";
import { AppError } from "./AppError.js";
import { COMMON_ERROR } from "./commonErrors.js";
import { AUTH_ERROR } from "./definitions/authErrors.js";
import { STORAGE_QUOTA_ERROR } from "./definitions/attachmentErrors.js";
import { AI_ERROR } from "./definitions/aiErrors.js";
import { AI_QUOTA_ERROR } from "./definitions/quotaErrors.js";
import { hasErrorCode, isMalformedJsonError } from "./errorGuards.js";

export interface ValidationIssueDetail {
  readonly fieldName: string;
  readonly message: string;
}

const normalizeZodIssues = (error: ZodError): ValidationIssueDetail[] =>
  error.issues.map((issue) => ({
    fieldName: issue.path.join("."),
    message: issue.message,
  }));

const normalizeMongooseIssues = (
  error: mongoose.Error.ValidationError,
): ValidationIssueDetail[] =>
  Object.values(error.errors).map((issue) => ({
    fieldName: issue.path,
    message: issue.message,
  }));

const toAppError = (error: unknown): AppError => {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) {
    return new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
      details: normalizeZodIssues(error),
      cause: error,
    });
  }
  if (error instanceof mongoose.Error.ValidationError) {
    return new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
      details: normalizeMongooseIssues(error),
      cause: error,
    });
  }
  if (error instanceof mongoose.Error.CastError) {
    return new AppError(COMMON_ERROR.INVALID_OBJECT_ID, {
      params: { field: error.path },
      cause: error,
    });
  }
  if (hasErrorCode(error, 11000))
    return new AppError(COMMON_ERROR.DUPLICATE_RESOURCE, { cause: error });
  if (error instanceof jwt.TokenExpiredError)
    return new AppError(AUTH_ERROR.TOKEN_EXPIRED, { cause: error });
  if (error instanceof jwt.JsonWebTokenError)
    return new AppError(AUTH_ERROR.TOKEN_INVALID, { cause: error });
  if (isMalformedJsonError(error))
    return new AppError(COMMON_ERROR.INVALID_JSON, { cause: error });
  if (
    error instanceof Error &&
    ((error as { type?: string }).type === "entity.too.large" ||
      (error as { status?: number }).status === 413 ||
      error.name === "PayloadTooLargeError")
  ) {
    return new AppError(COMMON_ERROR.PAYLOAD_TOO_LARGE, { cause: error });
  }
  if (error instanceof multer.MulterError)
    return new AppError(COMMON_ERROR.INVALID_PAYLOAD, { cause: error });
  if (error instanceof OpenAI.APIConnectionTimeoutError)
    return new AppError(AI_ERROR.PROVIDER_TIMEOUT, { cause: error });
  if (error instanceof OpenAI.APIError)
    return new AppError(AI_ERROR.PROVIDER_ERROR, { cause: error });
  if (error instanceof mongoose.mongo.MongoError)
    return new AppError(COMMON_ERROR.DATABASE_ERROR, { cause: error });
  if (error instanceof mongoose.Error)
    return new AppError(COMMON_ERROR.DATABASE_ERROR, { cause: error });
  return new AppError(COMMON_ERROR.UNCATEGORIZED_EXCEPTION, { cause: error });
};

const isNonNegativeSafeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

interface StorageQuotaDetails {
  readonly plan: "FREE" | "PRO";
  readonly limitBytes: number;
  readonly usedBytes: number;
  readonly incomingBytes: number;
}

const projectStorageQuotaDetails = (
  details: unknown,
): StorageQuotaDetails | undefined => {
  if (typeof details !== "object" || details === null) return undefined;
  const candidate = details as Record<string, unknown>;
  const { limitBytes, usedBytes, incomingBytes } = candidate;
  const plan =
    candidate.plan === "FREE"
      ? "FREE"
      : candidate.plan === "PRO"
        ? "PRO"
        : undefined;
  if (
    plan === undefined ||
    !isNonNegativeSafeInteger(limitBytes) ||
    !isNonNegativeSafeInteger(usedBytes) ||
    !isNonNegativeSafeInteger(incomingBytes)
  ) {
    return undefined;
  }
  return { plan, limitBytes, usedBytes, incomingBytes };
};

const isValidationDetails = (
  details: unknown,
): details is ValidationIssueDetail[] =>
  Array.isArray(details) &&
  details.every(
    (detail) =>
      typeof detail === "object" &&
      detail !== null &&
      "fieldName" in detail &&
      typeof detail.fieldName === "string" &&
      "message" in detail &&
      typeof detail.message === "string",
  );

const summarizeCause = (cause: unknown, redact = false): unknown => {
  if (!(cause instanceof Error)) return { type: typeof cause };
  if (redact) return { name: cause.name };
  if (cause instanceof ZodError) {
    return { name: cause.name, issueCount: cause.issues.length };
  }
  if (cause instanceof mongoose.Error.ValidationError) {
    return { name: cause.name, fields: Object.keys(cause.errors) };
  }
  if (cause instanceof OpenAI.APIError) {
    return { name: cause.name, status: cause.status, code: cause.code };
  }
  return { name: cause.name, message: cause.message, stack: cause.stack };
};

export const errorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const error = toAppError(err);
  const originalUrl = req.originalUrl ?? "";
  const isAdminRequest = /^\/api\/admin(?:[/?]|$)/i.test(originalUrl);
  const safePath = isAdminRequest
    ? `/api/admin${req.route?.path ?? ""}`
    : originalUrl;
  if (isAdminRequest) {
    res.setHeader("Cache-Control", "private, no-store");
  }
  if (error.statusCode >= 500 || error.cause !== undefined) {
    console.error({
      requestId: req.requestId,
      method: req.method,
      path: safePath,
      error: {
        name: error.name,
        code: error.code,
        statusCode: error.statusCode,
        ...(isAdminRequest ? {} : { stack: error.stack }),
      },
      cause: summarizeCause(error.cause, isAdminRequest),
    });
  }

  if (error.code === AI_QUOTA_ERROR.EXCEEDED.code) {
    const now = Date.now();
    const instant = new Date(now);
    const nextUtcMidnight = Date.UTC(
      instant.getUTCFullYear(),
      instant.getUTCMonth(),
      instant.getUTCDate() + 1,
    );
    const retryAfter = Math.max(0, Math.ceil((nextUtcMidnight - now) / 1000));
    res.setHeader("Retry-After", String(retryAfter));
  }

  const isAdminNotFound =
    isAdminRequest && error.code === COMMON_ERROR.ROUTE_NOT_FOUND.code;
  const responseDetails = isAdminRequest
    ? undefined
    : error.statusCode === 413 &&
        error.code === STORAGE_QUOTA_ERROR.EXCEEDED.code
      ? projectStorageQuotaDetails(error.details)
      : isValidationDetails(error.details)
        ? error.details
        : undefined;
  res.status(error.statusCode).json({
    code: error.code,
    message: isAdminNotFound ? "Route not found" : error.message,
    ...(responseDetails === undefined ? {} : { details: responseDetails }),
  });
};

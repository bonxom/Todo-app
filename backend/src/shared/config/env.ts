import { readStorageConfig } from "./storage.js";
import { validateWebSearchConfig } from "./webSearch.js";
import { validateIntegrationsConfig } from "./integrations.js";
import { getAiReasoningEffort } from "./aiReasoning.js";
import { validatePlanLimits } from "./planLimits.js";
import type { CorsOptions } from "cors";
import { AppError } from "../errors/AppError.js";
import { COMMON_ERROR } from "../errors/commonErrors.js";

const DEFAULT_ALLOWED_ORIGINS: string[] = [
  "http://localhost:5000",
  "https://fetodo-six.vercel.app",
  "https://orbit-todo.click",
  "http://192.168.1.17:3636",
  // allow all origins
  // "*",
];

const normalizeOrigin = (origin: string): string => origin.replace(/\/+$/, "");

const parseAllowedOrigins = (value: string | undefined): string[] => {
  if (!value) return [];
  return value
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map(normalizeOrigin);
};

export const getAllowedOrigins = (): string[] => {
  const configuredOrigins = parseAllowedOrigins(process.env.ALLOWED_ORIGINS);
  return configuredOrigins.length > 0
    ? configuredOrigins
    : DEFAULT_ALLOWED_ORIGINS;
};

export const createCorsOptions = (): CorsOptions => {
  const allowedOrigins = new Set(getAllowedOrigins());
  const allowAll = allowedOrigins.has("*");

  return {
    origin(
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) {
      if (!origin || allowAll) {
        callback(null, true);
        return;
      }
      const normalizedOrigin = normalizeOrigin(origin);
      if (allowedOrigins.has(normalizedOrigin)) {
        callback(null, true);
        return;
      }
      callback(new AppError(COMMON_ERROR.CORS_NOT_ALLOWED));
    },
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Last-Event-ID"],
    credentials: false,
  };
};

export interface ServerConfig {
  port: number;
  host: string;
}

export const getServerConfig = (): ServerConfig => ({
  port: Number.parseInt(process.env.PORT ?? "3001", 10),
  host: process.env.HOST ?? "0.0.0.0",
});

export const validateServerEnv = (): void => {
  readStorageConfig();
  validateIntegrationsConfig();
  validateWebSearchConfig();
  getAiReasoningEffort();
  validatePlanLimits();
  const missing: string[] = [];
  if (!process.env.MONGO_URI) missing.push("MONGO_URI");
  if (!process.env.JWT_SECRET) missing.push("JWT_SECRET");
  if (!process.env.JWT_REFRESH_SECRET) missing.push("JWT_REFRESH_SECRET");
  if (!process.env.JWT_ACCESS_EXPIRES_IN) missing.push("JWT_ACCESS_EXPIRES_IN");
  if (!process.env.JWT_REFRESH_EXPIRES_IN)
    missing.push("JWT_REFRESH_EXPIRES_IN");
  if (!process.env.SALT_ROUNDS) missing.push("SALT_ROUNDS");

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}`,
    );
  }

  const saltRounds = Number.parseInt(process.env.SALT_ROUNDS as string, 10);
  if (Number.isNaN(saltRounds) || saltRounds <= 0) {
    throw new Error("SALT_ROUNDS must be a positive integer");
  }
};

/**
 * Returns the configured UTC cutoff for unversioned legacy session tokens.
 * Unset, blank or invalid values return null so unversioned tokens are denied.
 */
export const getLegacySessionCutoff = (): Date | null => {
  const raw = process.env.LEGACY_SESSION_CUTOFF;
  if (typeof raw !== "string" || !raw) return null;
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(?:Z|\+00:00)$/.exec(
      raw,
    );
  if (!match) return null;
  const [, year, month, day, hour, minute, second, fraction] = match;
  const millisecond = fraction ? Number(fraction.padEnd(3, "0")) : 0;
  const parsed = new Date(
    Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
      millisecond,
    ),
  );
  if (Number.isNaN(parsed.getTime())) return null;
  if (
    parsed.getUTCFullYear() !== Number(year) ||
    parsed.getUTCMonth() !== Number(month) - 1 ||
    parsed.getUTCDate() !== Number(day) ||
    parsed.getUTCHours() !== Number(hour) ||
    parsed.getUTCMinutes() !== Number(minute) ||
    parsed.getUTCSeconds() !== Number(second) ||
    parsed.getUTCMilliseconds() !== millisecond
  ) {
    return null;
  }
  return parsed;
};

export const getAiApiKey = (): string | null =>
  process.env.AI_API_KEY?.trim() || null;

export const getAiBaseUrl = (): string | null =>
  process.env.AI_BASE_URL?.trim() || null;

export const getAiModel = (): string | null =>
  process.env.AI_MODEL_NAME?.trim() || null;

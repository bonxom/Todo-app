import { AppError } from "../../../shared/errors/AppError.js";
import {
  readIntegrationsConfig,
  type IntegrationsConfig,
} from "../integrations.config.js";
import { INTEGRATION_ERROR } from "../integrations.errors.js";
import { decryptSecret, encryptSecret } from "../crypto/tokenVault.js";
import type { ExternalConnectionStatus } from "../models/externalConnection.model.js";
import type { ExternalConnectionDoc } from "../models/externalConnection.model.js";
import { externalConnectionRepository } from "../repositories/externalConnection.repository.js";
import type { ExternalTokenPatch } from "../repositories/externalConnection.repository.js";
import { GOOGLE_TOKEN_ENDPOINT } from "./googleOAuthProvider.js";
import { MICROSOFT_TOKEN_ENDPOINT } from "./microsoftOAuthProvider.js";

const REFRESH_SKEW_MS = 120_000;
const REFRESH_TIMEOUT_MS = 10_000;

export interface TokenRefreshServiceDeps {
  fetchImpl?: typeof globalThis.fetch;
  config?: () => IntegrationsConfig;
  repos?: {
    externalConnections?: TokenRefreshConnectionRepository;
  };
}

export interface TokenRefreshConnectionRepository {
  findByIdForUser(
    connectionId: string,
    userId: string,
  ): Promise<ExternalConnectionDoc | null>;
  markStatus(
    connectionId: string,
    userId: string,
    status: ExternalConnectionStatus,
    errorCode?: string | null,
  ): Promise<ExternalConnectionDoc | null>;
  updateTokensOptimistic(
    connectionId: string,
    userId: string,
    expectedNonce: number,
    patch: ExternalTokenPatch,
  ): Promise<ExternalConnectionDoc | null>;
}

export interface ValidAccessToken {
  accessToken: string;
  provider: "google" | "microsoft";
  grantedScopes: string[];
}

export interface GetValidAccessTokenOptions {
  signal?: AbortSignal;
}

export interface TokenRefreshService {
  getValidAccessToken(
    connectionId: string,
    userId: string,
    options?: GetValidAccessTokenOptions,
  ): Promise<ValidAccessToken>;
}

const safeJson = async (
  response: Response,
): Promise<Record<string, unknown> | null> => {
  try {
    const data: unknown = await response.json();
    return data && typeof data === "object"
      ? (data as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

const parseGrantedScopes = (scope: unknown): string[] | null => {
  if (typeof scope !== "string") return null;
  const scopes = scope.split(/\s+/).filter((entry) => entry.length > 0);
  return scopes.length > 0 ? scopes : null;
};

const toPositiveNumber = (value: unknown, fallback: number): number => {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const toOptionalString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

export function createTokenRefreshService(
  deps: TokenRefreshServiceDeps = {},
): TokenRefreshService {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const getConfig = deps.config ?? (() => readIntegrationsConfig());
  const connectionRepo =
    deps.repos?.externalConnections ?? externalConnectionRepository;
  const inFlight = new Map<string, Promise<ValidAccessToken>>();

  const refresh = async (
    connection: ExternalConnectionDoc,
    userId: string,
    provider: "google" | "microsoft",
    key: Buffer,
    config: IntegrationsConfig,
    signal?: AbortSignal,
  ): Promise<ValidAccessToken> => {
    const connectionId = String(connection._id);
    if (!connection.encryptedRefreshToken) {
      await connectionRepo.markStatus(
        connectionId,
        userId,
        "needs_reauth",
        "REFRESH_TOKEN_MISSING",
      );
      throw new AppError(INTEGRATION_ERROR.REAUTH_REQUIRED);
    }

    const providerConfig =
      provider === "google" ? config.google : config.microsoft;
    if (!providerConfig) {
      throw new AppError(INTEGRATION_ERROR.PROVIDER_NOT_CONFIGURED);
    }

    const refreshToken = decryptSecret(
      connection.encryptedRefreshToken,
      { userId, provider, purpose: "refresh_token" },
      key,
    );

    const form = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: providerConfig.clientId,
      client_secret: providerConfig.clientSecret,
    });
    const timeout = AbortSignal.timeout(REFRESH_TIMEOUT_MS);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const endpoint =
      provider === "google" ? GOOGLE_TOKEN_ENDPOINT : MICROSOFT_TOKEN_ENDPOINT;

    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form.toString(),
        signal: requestSignal,
      });
    } catch (cause) {
      throw new AppError(INTEGRATION_ERROR.UPSTREAM_FAILED, { cause });
    }

    if (!response.ok) {
      const payload = await safeJson(response);
      const errorCode = toOptionalString(payload?.error);
      const requiresReauth =
        (response.status === 400 || response.status === 401) &&
        (errorCode === "invalid_grant" || errorCode === "interaction_required");
      if (requiresReauth) {
        await connectionRepo.markStatus(
          connectionId,
          userId,
          "needs_reauth",
          "TOKEN_REVOKED_OR_EXPIRED",
        );
        throw new AppError(INTEGRATION_ERROR.REAUTH_REQUIRED);
      }
      throw new AppError(INTEGRATION_ERROR.UPSTREAM_FAILED);
    }

    const payload = await safeJson(response);
    const accessToken = toOptionalString(payload?.access_token);
    if (!accessToken) {
      throw new AppError(INTEGRATION_ERROR.UPSTREAM_FAILED);
    }
    const rotatedRefreshToken = toOptionalString(payload?.refresh_token);
    const expiresIn = toPositiveNumber(payload?.expires_in, 3600);
    const grantedScopes =
      parseGrantedScopes(payload?.scope) ?? connection.grantedScopes;

    const patch: ExternalTokenPatch = {
      encryptedAccessToken: encryptSecret(
        accessToken,
        { userId, provider, purpose: "access_token" },
        key,
      ),
      tokenExpiresAt: new Date(Date.now() + expiresIn * 1000),
      grantedScopes,
      status: "connected",
      lastErrorCode: null,
    };
    if (rotatedRefreshToken) {
      patch.encryptedRefreshToken = encryptSecret(
        rotatedRefreshToken,
        { userId, provider, purpose: "refresh_token" },
        key,
      );
    }

    const updated = await connectionRepo.updateTokensOptimistic(
      connectionId,
      userId,
      connection.refreshNonce,
      patch,
    );
    if (updated) {
      return { accessToken, provider, grantedScopes };
    }

    const newer = await connectionRepo.findByIdForUser(connectionId, userId);
    if (!newer) {
      throw new AppError(INTEGRATION_ERROR.CONNECTION_NOT_FOUND);
    }
    const newerToken = decryptSecret(
      newer.encryptedAccessToken,
      { userId, provider, purpose: "access_token" },
      key,
    );
    return {
      accessToken: newerToken,
      provider,
      grantedScopes: newer.grantedScopes,
    };
  };

  return {
    async getValidAccessToken(
      connectionId: string,
      userId: string,
      options?: GetValidAccessTokenOptions,
    ): Promise<ValidAccessToken> {
      const connection = await connectionRepo.findByIdForUser(
        connectionId,
        userId,
      );
      if (
        !connection ||
        (connection.provider !== "google" &&
          connection.provider !== "microsoft")
      ) {
        throw new AppError(INTEGRATION_ERROR.CONNECTION_NOT_FOUND);
      }

      const provider = connection.provider;
      const config = getConfig();
      const key = config.encryptionKey;
      if (!key) {
        throw new AppError(INTEGRATION_ERROR.PROVIDER_NOT_CONFIGURED);
      }

      const tokenExpiry = connection.tokenExpiresAt?.getTime() ?? 0;
      if (tokenExpiry - REFRESH_SKEW_MS > Date.now()) {
        return {
          accessToken: decryptSecret(
            connection.encryptedAccessToken,
            { userId, provider, purpose: "access_token" },
            key,
          ),
          provider,
          grantedScopes: connection.grantedScopes,
        };
      }

      const flightKey = String(connection._id);
      const existing = inFlight.get(flightKey);
      if (existing) {
        return existing;
      }

      const pending = refresh(
        connection,
        userId,
        provider,
        key,
        config,
        options?.signal,
      ).finally(() => {
        inFlight.delete(flightKey);
      });
      inFlight.set(flightKey, pending);
      return pending;
    },
  };
}

export const tokenRefreshService = createTokenRefreshService();

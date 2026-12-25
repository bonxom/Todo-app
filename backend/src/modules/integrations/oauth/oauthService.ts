import { createHash, randomBytes } from "node:crypto";
import { AppError } from "../../../shared/errors/AppError.js";
import { decryptSecret, encryptSecret } from "../crypto/tokenVault.js";
import {
  readIntegrationsConfig,
  type IntegrationProviderConfig,
  type IntegrationsConfig,
} from "../integrations.config.js";
import { INTEGRATION_ERROR } from "../integrations.errors.js";
import type {
  ExternalAccountType,
  ExternalConnectionDoc,
  ExternalConnectionStatus,
  ExternalServiceKey,
  ExternalServiceState,
} from "../models/externalConnection.model.js";
import type {
  OAuthAttemptDoc,
  OAuthAttemptProvider,
} from "../models/oauthAttempt.model.js";
import {
  externalConnectionRepository,
  type ExternalServicePatch,
  type ExternalTokenPatch,
  type UpsertBuiltinOAuthInput,
} from "../repositories/externalConnection.repository.js";
import {
  oauthAttemptRepository,
  type CreateOAuthAttemptInput,
} from "../repositories/oauthAttempt.repository.js";
import {
  createGoogleOAuthProvider,
  GOOGLE_GMAIL_READONLY_SCOPE,
} from "./googleOAuthProvider.js";
import {
  createMicrosoftOAuthProvider,
  decodeMicrosoftIdTokenTid,
  MICROSOFT_PERSONAL_TENANT_ID,
} from "./microsoftOAuthProvider.js";
import {
  createTokenRefreshService,
  type TokenRefreshService,
} from "./tokenRefreshService.js";

const DEFAULT_RETURN_PATH = "/v2/settings?section=integrations";
const ALLOWED_RETURN_PATHS = new Set([
  "/settings?section=integrations",
  DEFAULT_RETURN_PATH,
]);
const OAUTH_ATTEMPT_TTL_MS = 10 * 60_000;
const DEFAULT_FRONTEND_URL = "http://localhost:5000";
const SERVICE_KEYS: readonly ExternalServiceKey[] = [
  "gmail",
  "outlook",
  "teams",
];

export type OAuthProviderName = "google" | "microsoft";

export interface ExternalConnectionDto {
  id: string;
  provider: ExternalConnectionDoc["provider"];
  transport: ExternalConnectionDoc["transport"];
  accountEmail: string | null;
  accountDisplayName: string | null;
  accountType: ExternalAccountType;
  status: ExternalConnectionStatus;
  services: Partial<Record<ExternalServiceKey, ExternalServiceState>>;
  lastUsedAt: string | null;
  lastTestedAt: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OAuthExternalConnectionRepository {
  findByUser(userId: string): Promise<ExternalConnectionDoc[]>;
  findByIdForUser(
    connectionId: string,
    userId: string,
  ): Promise<ExternalConnectionDoc | null>;
  findByUserAndProvider(
    userId: string,
    provider: OAuthProviderName,
  ): Promise<ExternalConnectionDoc | null>;
  upsertBuiltinOAuth(
    input: UpsertBuiltinOAuthInput,
  ): Promise<ExternalConnectionDoc>;
  updateServices(
    connectionId: string,
    userId: string,
    patch: ExternalServicePatch,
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
  deleteByIdForUser(
    connectionId: string,
    userId: string,
  ): Promise<ExternalConnectionDoc | null>;
}

export interface OAuthAttemptRepository {
  create(input: CreateOAuthAttemptInput): Promise<OAuthAttemptDoc>;
  consumeAtomic(
    stateHash: string,
    provider: OAuthAttemptProvider,
    now: Date,
  ): Promise<OAuthAttemptDoc | null>;
}

export interface OAuthServiceDeps {
  fetchImpl?: typeof globalThis.fetch;
  config?: () => IntegrationsConfig;
  repos?: {
    externalConnections?: OAuthExternalConnectionRepository;
    oauthAttempts?: OAuthAttemptRepository;
  };
  attemptRepo?: OAuthAttemptRepository;
  tokenRefreshService?: TokenRefreshService;
}

export interface ConnectInput {
  userId: string;
  provider: OAuthProviderName;
  requestedServices?: string[];
  returnPath?: string;
}

export interface CallbackInput {
  provider: OAuthProviderName;
  code?: string;
  state?: string;
  error?: string;
}

export interface UpdateServicesInput {
  userId: string;
  connectionId: string;
  services: Partial<Record<ExternalServiceKey, { enabled: boolean }>>;
}

export interface TestConnectionInput {
  userId: string;
  connectionId: string;
}

export interface DisconnectInput {
  userId: string;
  connectionId: string;
}

export interface TestConnectionResult {
  ok: boolean;
  status: "connected" | "needs_reauth" | "error";
  connection: ExternalConnectionDto;
}

export interface ListConnectionsResult {
  providers: {
    google: { configured: boolean };
    microsoft: { configured: boolean };
  };
  connections: ExternalConnectionDto[];
}

export interface OAuthService {
  listConnections(userId: string): Promise<ListConnectionsResult>;
  startConnect(input: ConnectInput): Promise<{ authorizationUrl: string }>;
  handleCallback(input: CallbackInput): Promise<{ redirectUrl: string }>;
  updateServices(input: UpdateServicesInput): Promise<ExternalConnectionDto>;
  testConnection(input: TestConnectionInput): Promise<TestConnectionResult>;
  disconnect(
    input: DisconnectInput,
  ): Promise<{ deleted: true; connectionId: string }>;
}

interface OAuthAuthorizationUrlArgs {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  requestedServices: string[];
}

interface OAuthExchangeCodeArgs {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
  signal?: AbortSignal;
}

interface OAuthTokenExchangeResult {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  scope: string;
  idToken: string | null;
}

interface OAuthAccountProfile {
  externalAccountId: string;
  email: string | null;
  displayName: string | null;
}

interface OAuthProviderAdapter {
  buildAuthorizationUrl(input: OAuthAuthorizationUrlArgs): string;
  exchangeCode(input: OAuthExchangeCodeArgs): Promise<OAuthTokenExchangeResult>;
  fetchProfile(input: { accessToken: string }): Promise<OAuthAccountProfile>;
  revoke(input: { tokenOrClientId: string }): Promise<void>;
}

const sha256Hex = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

const parseScopes = (scope: string): string[] =>
  scope.split(/\s+/).filter((entry) => entry.length > 0);

const hasScope = (scopes: string[], scope: string): boolean =>
  scopes.some((entry) => entry === scope || entry.endsWith(`/${scope}`));

const toIso = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
};

const serviceState = (
  enabled: boolean,
  status: ExternalServiceState["status"],
  reasonCode: string | null,
): ExternalServiceState => ({ enabled, status, reasonCode });

function evaluateGoogleServices(
  scopes: string[],
): Partial<Record<ExternalServiceKey, ExternalServiceState>> {
  const hasGmail = hasScope(scopes, GOOGLE_GMAIL_READONLY_SCOPE);
  return {
    gmail: hasGmail
      ? serviceState(true, "active", null)
      : serviceState(false, "missing_scope", "GMAIL_SCOPE_NOT_GRANTED"),
  };
}

function evaluateMicrosoftServices(
  scopes: string[],
  accountType: ExternalAccountType,
): Partial<Record<ExternalServiceKey, ExternalServiceState>> {
  const hasMail = hasScope(scopes, "Mail.Read");
  const hasTeams =
    hasScope(scopes, "Chat.Read") ||
    (hasScope(scopes, "Team.ReadBasic.All") &&
      hasScope(scopes, "Channel.ReadBasic.All") &&
      hasScope(scopes, "ChannelMessage.Read.All"));

  let teams: ExternalServiceState;
  if (accountType === "personal") {
    teams = serviceState(
      false,
      "unsupported",
      "MICROSOFT_PERSONAL_ACCOUNT_UNSUPPORTED",
    );
  } else if (hasTeams) {
    teams = serviceState(true, "active", null);
  } else {
    teams = serviceState(false, "missing_scope", "TEAMS_SCOPE_NOT_GRANTED");
  }

  return {
    outlook: hasMail
      ? serviceState(true, "active", null)
      : serviceState(false, "missing_scope", "OUTLOOK_SCOPE_NOT_GRANTED"),
    teams,
  };
}

function normalizeRequestedServices(
  provider: OAuthProviderName,
  requested: string[] | undefined,
): string[] {
  const deduped = requested ? Array.from(new Set(requested)) : [];
  if (provider === "google") {
    if (deduped.length === 0) return ["gmail"];
    if (deduped.length !== 1 || deduped[0] !== "gmail") {
      throw new AppError(INTEGRATION_ERROR.INVALID_PROVIDER);
    }
    return deduped;
  }
  if (deduped.length === 0) return ["outlook", "teams"];
  for (const service of deduped) {
    if (service !== "outlook" && service !== "teams") {
      throw new AppError(INTEGRATION_ERROR.INVALID_PROVIDER);
    }
  }
  return deduped;
}

function buildRedirectUrl(
  frontendUrl: string,
  returnPath: string,
  params: Record<string, string>,
): string {
  const url = new URL(returnPath, frontendUrl);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

export function toConnectionDto(
  doc: ExternalConnectionDoc,
): ExternalConnectionDto {
  const services: Partial<Record<ExternalServiceKey, ExternalServiceState>> =
    {};
  for (const key of SERVICE_KEYS) {
    const state = doc.services?.[key];
    if (state) {
      services[key] = {
        enabled: state.enabled,
        status: state.status,
        reasonCode: state.reasonCode ?? null,
      };
    }
  }
  return {
    id: String(doc._id),
    provider: doc.provider,
    transport: doc.transport,
    accountEmail: doc.accountEmail ?? null,
    accountDisplayName: doc.accountDisplayName ?? null,
    accountType: doc.accountType,
    status: doc.status,
    services,
    lastUsedAt: toIso(doc.lastUsedAt),
    lastTestedAt: toIso(doc.lastTestedAt),
    lastErrorCode: doc.lastErrorCode ?? null,
    createdAt: toIso(doc.createdAt) ?? "",
    updatedAt: toIso(doc.updatedAt) ?? "",
  };
}

export function createOAuthService(deps: OAuthServiceDeps = {}): OAuthService {
  const getConfig = deps.config ?? (() => readIntegrationsConfig());
  const connectionRepo =
    deps.repos?.externalConnections ?? externalConnectionRepository;
  const attemptRepo =
    deps.attemptRepo ?? deps.repos?.oauthAttempts ?? oauthAttemptRepository;
  const googleProvider: OAuthProviderAdapter = createGoogleOAuthProvider({
    fetchImpl: deps.fetchImpl,
  });
  const microsoftProvider: OAuthProviderAdapter = createMicrosoftOAuthProvider({
    fetchImpl: deps.fetchImpl,
  });
  const tokenRefresh =
    deps.tokenRefreshService ??
    createTokenRefreshService({
      fetchImpl: deps.fetchImpl,
      config: getConfig,
      repos: { externalConnections: connectionRepo },
    });

  const providerFor = (provider: OAuthProviderName): OAuthProviderAdapter =>
    provider === "google" ? googleProvider : microsoftProvider;

  const requireProviderConfig = (
    config: IntegrationsConfig,
    provider: OAuthProviderName,
  ): { providerConfig: IntegrationProviderConfig; key: Buffer } => {
    const providerConfig =
      provider === "google" ? config.google : config.microsoft;
    const key = config.encryptionKey;
    if (!config.providers[provider]?.configured || !providerConfig || !key) {
      throw new AppError(INTEGRATION_ERROR.PROVIDER_NOT_CONFIGURED);
    }
    return { providerConfig, key };
  };

  const buildErrorRedirect = (
    frontendUrl: string,
    returnPath: string,
    provider: string,
    reason: string,
  ): string =>
    buildRedirectUrl(frontendUrl, returnPath, {
      integrationStatus: "error",
      provider,
      reason,
    });

  return {
    async listConnections(userId: string): Promise<ListConnectionsResult> {
      const config = getConfig();
      const docs = await connectionRepo.findByUser(userId);
      return {
        providers: {
          google: { configured: config.providers.google.configured },
          microsoft: { configured: config.providers.microsoft.configured },
        },
        connections: docs.map(toConnectionDto),
      };
    },

    async startConnect(
      input: ConnectInput,
    ): Promise<{ authorizationUrl: string }> {
      const { provider } = input;
      if (provider !== "google" && provider !== "microsoft") {
        throw new AppError(INTEGRATION_ERROR.INVALID_PROVIDER);
      }
      const config = getConfig();
      const { providerConfig, key } = requireProviderConfig(config, provider);
      const requestedServices = normalizeRequestedServices(
        provider,
        input.requestedServices,
      );
      const returnPath = input.returnPath ?? DEFAULT_RETURN_PATH;
      if (!ALLOWED_RETURN_PATHS.has(returnPath)) {
        throw new AppError(INTEGRATION_ERROR.INVALID_RETURN_PATH);
      }

      const state = randomBytes(32).toString("base64url");
      const codeVerifier = randomBytes(64).toString("base64url");
      const codeChallenge = createHash("sha256")
        .update(codeVerifier)
        .digest("base64url");

      await attemptRepo.create({
        stateHash: sha256Hex(state),
        userId: input.userId,
        provider,
        requestedServices,
        encryptedCodeVerifier: encryptSecret(
          codeVerifier,
          { userId: input.userId, provider, purpose: "oauth_attempt" },
          key,
        ),
        returnPath,
        expiresAt: new Date(Date.now() + OAUTH_ATTEMPT_TTL_MS),
      });

      const authorizationUrl = providerFor(provider).buildAuthorizationUrl({
        clientId: providerConfig.clientId,
        redirectUri: providerConfig.redirectUri,
        state,
        codeChallenge,
        requestedServices,
      });
      return { authorizationUrl };
    },

    async handleCallback(
      input: CallbackInput,
    ): Promise<{ redirectUrl: string }> {
      const { provider } = input;
      if (provider !== "google" && provider !== "microsoft") {
        throw new AppError(INTEGRATION_ERROR.INVALID_PROVIDER);
      }
      const config = getConfig();
      const frontendUrl = config.frontendUrl ?? DEFAULT_FRONTEND_URL;
      const now = new Date();
      const stateHash = input.state ? sha256Hex(input.state) : null;

      if (input.error === "access_denied") {
        let returnPath = DEFAULT_RETURN_PATH;
        if (stateHash) {
          try {
            const attempt = await attemptRepo.consumeAtomic(
              stateHash,
              provider,
              now,
            );
            if (attempt && ALLOWED_RETURN_PATHS.has(attempt.returnPath)) {
              returnPath = attempt.returnPath;
            }
          } catch {
            // Best-effort consume: cancellation must still redirect cleanly.
          }
        }
        return {
          redirectUrl: buildRedirectUrl(frontendUrl, returnPath, {
            integrationStatus: "cancelled",
            provider,
          }),
        };
      }

      if (!stateHash) {
        return {
          redirectUrl: buildErrorRedirect(
            frontendUrl,
            DEFAULT_RETURN_PATH,
            provider,
            "invalid_state",
          ),
        };
      }
      const attempt = await attemptRepo.consumeAtomic(stateHash, provider, now);
      if (!attempt) {
        return {
          redirectUrl: buildErrorRedirect(
            frontendUrl,
            DEFAULT_RETURN_PATH,
            provider,
            "invalid_state",
          ),
        };
      }
      const returnPath = ALLOWED_RETURN_PATHS.has(attempt.returnPath)
        ? attempt.returnPath
        : DEFAULT_RETURN_PATH;

      if (input.error || !input.code) {
        return {
          redirectUrl: buildErrorRedirect(
            frontendUrl,
            returnPath,
            provider,
            "oauth_failed",
          ),
        };
      }

      const { providerConfig, key } = requireProviderConfig(config, provider);
      const userId = String(attempt.userId);
      const providerImpl = providerFor(provider);

      let exchanged: OAuthTokenExchangeResult;
      let profile: OAuthAccountProfile;
      try {
        const codeVerifier = decryptSecret(
          attempt.encryptedCodeVerifier,
          { userId, provider, purpose: "oauth_attempt" },
          key,
        );
        exchanged = await providerImpl.exchangeCode({
          clientId: providerConfig.clientId,
          clientSecret: providerConfig.clientSecret,
          redirectUri: providerConfig.redirectUri,
          code: input.code,
          codeVerifier,
        });
        profile = await providerImpl.fetchProfile({
          accessToken: exchanged.accessToken,
        });
      } catch {
        return {
          redirectUrl: buildErrorRedirect(
            frontendUrl,
            returnPath,
            provider,
            "exchange_failed",
          ),
        };
      }

      const scopes = parseScopes(exchanged.scope);
      let accountType: ExternalAccountType;
      let tenantId: string | null = null;
      let services: Partial<Record<ExternalServiceKey, ExternalServiceState>>;
      if (provider === "google") {
        accountType = "personal";
        services = evaluateGoogleServices(scopes);
      } else {
        tenantId = decodeMicrosoftIdTokenTid(exchanged.idToken);
        accountType =
          tenantId === MICROSOFT_PERSONAL_TENANT_ID
            ? "personal"
            : tenantId
              ? "work_school"
              : "unknown";
        services = evaluateMicrosoftServices(scopes, accountType);
      }

      const existing = await connectionRepo.findByUserAndProvider(
        userId,
        provider,
      );
      let encryptedRefreshToken: string | null = null;
      if (exchanged.refreshToken) {
        encryptedRefreshToken = encryptSecret(
          exchanged.refreshToken,
          { userId, provider, purpose: "refresh_token" },
          key,
        );
      } else if (existing?.encryptedRefreshToken) {
        encryptedRefreshToken = existing.encryptedRefreshToken;
      }

      await connectionRepo.upsertBuiltinOAuth({
        userId,
        provider,
        externalAccountId: profile.externalAccountId,
        accountEmail: profile.email,
        accountDisplayName: profile.displayName,
        accountType,
        tenantId,
        status: "connected",
        services,
        grantedScopes: scopes,
        encryptedAccessToken: encryptSecret(
          exchanged.accessToken,
          { userId, provider, purpose: "access_token" },
          key,
        ),
        encryptedRefreshToken,
        tokenExpiresAt: new Date(Date.now() + exchanged.expiresIn * 1000),
        keyVersion: 1,
      });

      return {
        redirectUrl: buildRedirectUrl(frontendUrl, returnPath, {
          integrationStatus: "connected",
          provider,
        }),
      };
    },

    async updateServices(
      input: UpdateServicesInput,
    ): Promise<ExternalConnectionDto> {
      const connection = await connectionRepo.findByIdForUser(
        input.connectionId,
        input.userId,
      );
      if (!connection) {
        throw new AppError(INTEGRATION_ERROR.CONNECTION_NOT_FOUND);
      }
      const patch: ExternalServicePatch = {};
      for (const key of SERVICE_KEYS) {
        const toggle = input.services[key];
        if (!toggle) continue;
        const existing = connection.services?.[key];
        if (toggle.enabled && existing?.status !== "active") {
          throw new AppError(INTEGRATION_ERROR.SERVICE_UNAVAILABLE);
        }
        if (!existing) continue;
        patch[key] = {
          enabled: toggle.enabled,
          status: existing.status,
          reasonCode: existing.reasonCode ?? null,
        };
      }
      const updated = await connectionRepo.updateServices(
        input.connectionId,
        input.userId,
        patch,
      );
      if (!updated) {
        throw new AppError(INTEGRATION_ERROR.CONNECTION_NOT_FOUND);
      }
      return toConnectionDto(updated);
    },

    async testConnection(
      input: TestConnectionInput,
    ): Promise<TestConnectionResult> {
      const connection = await connectionRepo.findByIdForUser(
        input.connectionId,
        input.userId,
      );
      if (
        !connection ||
        (connection.provider !== "google" &&
          connection.provider !== "microsoft")
      ) {
        throw new AppError(INTEGRATION_ERROR.CONNECTION_NOT_FOUND);
      }
      const providerImpl = providerFor(connection.provider);
      try {
        const { accessToken } = await tokenRefresh.getValidAccessToken(
          input.connectionId,
          input.userId,
        );
        await providerImpl.fetchProfile({ accessToken });
        const updated = await connectionRepo.markStatus(
          input.connectionId,
          input.userId,
          "connected",
          null,
        );
        return {
          ok: true,
          status: "connected",
          connection: toConnectionDto(updated ?? connection),
        };
      } catch (error) {
        const isReauth =
          error instanceof AppError &&
          error.code === INTEGRATION_ERROR.REAUTH_REQUIRED.code;
        const status: "needs_reauth" | "error" = isReauth
          ? "needs_reauth"
          : "error";
        const errorCode = isReauth
          ? "TOKEN_REVOKED_OR_EXPIRED"
          : error instanceof AppError
            ? error.code
            : INTEGRATION_ERROR.UPSTREAM_FAILED.code;
        const updated = await connectionRepo.markStatus(
          input.connectionId,
          input.userId,
          status,
          errorCode,
        );
        return {
          ok: false,
          status,
          connection: toConnectionDto(updated ?? connection),
        };
      }
    },

    async disconnect(
      input: DisconnectInput,
    ): Promise<{ deleted: true; connectionId: string }> {
      const deleted = await connectionRepo.deleteByIdForUser(
        input.connectionId,
        input.userId,
      );
      if (!deleted) {
        throw new AppError(INTEGRATION_ERROR.CONNECTION_NOT_FOUND);
      }
      try {
        const provider = deleted.provider;
        if (provider === "google" || provider === "microsoft") {
          const config = getConfig();
          const key = config.encryptionKey;
          let tokenToRevoke: string | null = null;
          if (key) {
            try {
              if (deleted.encryptedRefreshToken) {
                tokenToRevoke = decryptSecret(
                  deleted.encryptedRefreshToken,
                  {
                    userId: input.userId,
                    provider,
                    purpose: "refresh_token",
                  },
                  key,
                );
              } else if (deleted.encryptedAccessToken) {
                tokenToRevoke = decryptSecret(
                  deleted.encryptedAccessToken,
                  {
                    userId: input.userId,
                    provider,
                    purpose: "access_token",
                  },
                  key,
                );
              }
            } catch {
              tokenToRevoke = null;
            }
          }
          const providerConfig =
            provider === "google" ? config.google : config.microsoft;
          await providerFor(provider).revoke({
            tokenOrClientId: tokenToRevoke ?? providerConfig?.clientId ?? "",
          });
        }
      } catch {
        // Best-effort provider revoke; connection is already deleted.
      }
      return { deleted: true, connectionId: input.connectionId };
    },
  };
}

export const oauthService = createOAuthService();

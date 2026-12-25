import { AppError } from "../../../shared/errors/AppError.js";
import { INTEGRATION_ERROR } from "../integrations.errors.js";

const MICROSOFT_AUTHORIZE_URL =
  "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
export const MICROSOFT_TOKEN_ENDPOINT =
  "https://login.microsoftonline.com/common/oauth2/v2.0/token";
const MICROSOFT_GRAPH_ME_URL =
  "https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName,displayName";
export const MICROSOFT_PERSONAL_TENANT_ID =
  "9188040d-6c67-4c5b-b112-36a304b66dad";
export const MICROSOFT_BASE_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "User.Read",
  "Mail.Read",
];
export const MICROSOFT_TEAMS_SCOPES = [
  "Chat.Read",
  "Team.ReadBasic.All",
  "Channel.ReadBasic.All",
  "ChannelMessage.Read.All",
];
const EXCHANGE_TIMEOUT_MS = 10_000;

export function buildMicrosoftScopes(requestedServices: string[]): string[] {
  return requestedServices.includes("teams")
    ? [...MICROSOFT_BASE_SCOPES, ...MICROSOFT_TEAMS_SCOPES]
    : [...MICROSOFT_BASE_SCOPES];
}

export interface MicrosoftOAuthProviderDeps {
  fetchImpl?: typeof globalThis.fetch;
}

export interface MicrosoftAuthorizationUrlInput {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  requestedServices: string[];
}

export interface MicrosoftExchangeCodeInput {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
  scope?: string;
  signal?: AbortSignal;
}

export interface MicrosoftTokenExchangeResult {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  scope: string;
  idToken: string | null;
}

export interface MicrosoftProfile {
  externalAccountId: string;
  email: string | null;
  displayName: string | null;
}

export interface MicrosoftOAuthProvider {
  buildAuthorizationUrl(input: MicrosoftAuthorizationUrlInput): string;
  exchangeCode(
    input: MicrosoftExchangeCodeInput,
  ): Promise<MicrosoftTokenExchangeResult>;
  fetchProfile(input: { accessToken: string }): Promise<MicrosoftProfile>;
  decodeIdTokenTid(idToken: string | null): string | null;
  revoke(input: { tokenOrClientId: string }): Promise<void>;
}

const combineSignals = (
  timeoutMs: number,
  signal?: AbortSignal,
): AbortSignal => {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
};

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

const toOptionalString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

const toPositiveNumber = (value: unknown, fallback: number): number => {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export function decodeMicrosoftIdTokenTid(
  idToken: string | null | undefined,
): string | null {
  if (!idToken) return null;
  const parts = idToken.split(".");
  if (parts.length < 2) return null;
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    );
    if (!payload || typeof payload !== "object") return null;
    const tid = (payload as Record<string, unknown>).tid;
    return typeof tid === "string" && tid.length > 0 ? tid : null;
  } catch {
    return null;
  }
}

export function createMicrosoftOAuthProvider(
  deps: MicrosoftOAuthProviderDeps = {},
): MicrosoftOAuthProvider {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;

  return {
    buildAuthorizationUrl(input: MicrosoftAuthorizationUrlInput): string {
      const url = new URL(MICROSOFT_AUTHORIZE_URL);
      url.searchParams.set("client_id", input.clientId);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("redirect_uri", input.redirectUri);
      url.searchParams.set("response_mode", "query");
      url.searchParams.set(
        "scope",
        buildMicrosoftScopes(input.requestedServices).join(" "),
      );
      url.searchParams.set("state", input.state);
      url.searchParams.set("code_challenge", input.codeChallenge);
      url.searchParams.set("code_challenge_method", "S256");
      url.searchParams.set("prompt", "select_account");
      return url.toString();
    },

    async exchangeCode(
      input: MicrosoftExchangeCodeInput,
    ): Promise<MicrosoftTokenExchangeResult> {
      const form = new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        redirect_uri: input.redirectUri,
        client_id: input.clientId,
        client_secret: input.clientSecret,
        code_verifier: input.codeVerifier,
      });
      if (input.scope) {
        form.set("scope", input.scope);
      }

      let response: Response;
      try {
        response = await fetchImpl(MICROSOFT_TOKEN_ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: form.toString(),
          signal: combineSignals(EXCHANGE_TIMEOUT_MS, input.signal),
        });
      } catch (cause) {
        throw new AppError(INTEGRATION_ERROR.OAUTH_EXCHANGE_FAILED, { cause });
      }
      if (!response.ok) {
        throw new AppError(INTEGRATION_ERROR.OAUTH_EXCHANGE_FAILED);
      }

      const payload = await safeJson(response);
      const accessToken = toOptionalString(payload?.access_token);
      if (!accessToken) {
        throw new AppError(INTEGRATION_ERROR.OAUTH_EXCHANGE_FAILED);
      }
      return {
        accessToken,
        refreshToken: toOptionalString(payload?.refresh_token),
        expiresIn: toPositiveNumber(payload?.expires_in, 3600),
        scope: typeof payload?.scope === "string" ? payload.scope : "",
        idToken: toOptionalString(payload?.id_token),
      };
    },

    async fetchProfile(input: {
      accessToken: string;
    }): Promise<MicrosoftProfile> {
      let response: Response;
      try {
        response = await fetchImpl(MICROSOFT_GRAPH_ME_URL, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${input.accessToken}`,
            Accept: "application/json",
          },
          signal: combineSignals(EXCHANGE_TIMEOUT_MS),
        });
      } catch (cause) {
        throw new AppError(INTEGRATION_ERROR.UPSTREAM_FAILED, { cause });
      }
      if (!response.ok) {
        throw new AppError(INTEGRATION_ERROR.UPSTREAM_FAILED);
      }

      const payload = await safeJson(response);
      const id = toOptionalString(payload?.id);
      if (!id) {
        throw new AppError(INTEGRATION_ERROR.UPSTREAM_FAILED);
      }
      return {
        externalAccountId: id,
        email:
          toOptionalString(payload?.mail) ??
          toOptionalString(payload?.userPrincipalName),
        displayName: toOptionalString(payload?.displayName),
      };
    },

    decodeIdTokenTid(idToken: string | null): string | null {
      return decodeMicrosoftIdTokenTid(idToken);
    },

    async revoke(_input: { tokenOrClientId: string }): Promise<void> {
      // Microsoft Entra ID has no public consumer token revocation endpoint.
    },
  };
}



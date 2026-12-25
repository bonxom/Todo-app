import { AppError } from "../../../shared/errors/AppError.js";
import { INTEGRATION_ERROR } from "../integrations.errors.js";

export const GOOGLE_GMAIL_READONLY_SCOPE =
  "https://www.googleapis.com/auth/gmail.readonly";

const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  GOOGLE_GMAIL_READONLY_SCOPE,
];
const EXCHANGE_TIMEOUT_MS = 10_000;
const REVOKE_TIMEOUT_MS = 3_000;

export interface GoogleOAuthProviderDeps {
  fetchImpl?: typeof globalThis.fetch;
}

export interface GoogleAuthorizationUrlInput {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  requestedServices: string[];
}

export interface GoogleExchangeCodeInput {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
  scope?: string;
  signal?: AbortSignal;
}

export interface GoogleTokenExchangeResult {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  scope: string;
  idToken: string | null;
}

export interface GoogleProfile {
  externalAccountId: string;
  email: string | null;
  displayName: string | null;
}

export interface GoogleOAuthProvider {
  buildAuthorizationUrl(input: GoogleAuthorizationUrlInput): string;
  exchangeCode(input: GoogleExchangeCodeInput): Promise<GoogleTokenExchangeResult>;
  fetchProfile(input: { accessToken: string }): Promise<GoogleProfile>;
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

export function createGoogleOAuthProvider(
  deps: GoogleOAuthProviderDeps = {},
): GoogleOAuthProvider {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;

  return {
    buildAuthorizationUrl(input: GoogleAuthorizationUrlInput): string {
      const url = new URL(GOOGLE_AUTHORIZE_URL);
      url.searchParams.set("client_id", input.clientId);
      url.searchParams.set("redirect_uri", input.redirectUri);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", GOOGLE_SCOPES.join(" "));
      url.searchParams.set("state", input.state);
      url.searchParams.set("code_challenge", input.codeChallenge);
      url.searchParams.set("code_challenge_method", "S256");
      url.searchParams.set("access_type", "offline");
      url.searchParams.set("include_granted_scopes", "true");
      url.searchParams.set("prompt", "consent");
      return url.toString();
    },

    async exchangeCode(
      input: GoogleExchangeCodeInput,
    ): Promise<GoogleTokenExchangeResult> {
      const body = new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        redirect_uri: input.redirectUri,
        client_id: input.clientId,
        client_secret: input.clientSecret,
        code_verifier: input.codeVerifier,
      });

      let response: Response;
      try {
        response = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: body.toString(),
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
    }): Promise<GoogleProfile> {
      let response: Response;
      try {
        response = await fetchImpl(GOOGLE_USERINFO_URL, {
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
      const sub = toOptionalString(payload?.sub);
      if (!sub) {
        throw new AppError(INTEGRATION_ERROR.UPSTREAM_FAILED);
      }
      return {
        externalAccountId: sub,
        email: toOptionalString(payload?.email),
        displayName: toOptionalString(payload?.name),
      };
    },

    async revoke(input: { tokenOrClientId: string }): Promise<void> {
      try {
        await fetchImpl(GOOGLE_REVOKE_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: new URLSearchParams({
            token: input.tokenOrClientId,
          }).toString(),
          signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS),
        });
      } catch {
        // Best-effort revoke: never fail user-initiated disconnect.
      }
    },
  };
}



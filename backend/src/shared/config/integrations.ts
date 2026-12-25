const ENCRYPTION_KEY_BYTES = 32;

export interface IntegrationProviderConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface IntegrationsConfig {
  frontendUrl: string | null;
  publicApiUrl: string | null;
  encryptionKey: Buffer | null;
  providers: {
    google: { configured: boolean };
    microsoft: { configured: boolean };
  };
  google?: IntegrationProviderConfig | null;
  microsoft?: IntegrationProviderConfig | null;
}

const trimOrNull = (value: string | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

export function parseEncryptionKey(raw: string): Buffer {
  const value = raw.trim();
  const invalidMessage =
    "INTEGRATIONS_ENCRYPTION_KEY must be a 32 bytes key encoded as 64-char hex or base64.";

  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    const buffer = Buffer.from(value, "hex");
    if (buffer.length === ENCRYPTION_KEY_BYTES) return buffer;
  }

  const decoded = Buffer.from(value, "base64");
  if (decoded.length === ENCRYPTION_KEY_BYTES) return decoded;

  throw new Error(invalidMessage);
}

const readProviderConfig = (
  env: NodeJS.ProcessEnv,
  clientIdVar: string,
  clientSecretVar: string,
  callbackPath: string,
  canConfigure: boolean,
  publicApiUrl: string | null,
): IntegrationProviderConfig | null => {
  const clientId = trimOrNull(env[clientIdVar]);
  const clientSecret = trimOrNull(env[clientSecretVar]);
  if (!canConfigure || !publicApiUrl || !clientId || !clientSecret) {
    return null;
  }
  return {
    clientId,
    clientSecret,
    redirectUri: `${publicApiUrl.replace(/\/+$/, "")}${callbackPath}`,
  };
};

export function readIntegrationsConfig(
  env: NodeJS.ProcessEnv = process.env,
): IntegrationsConfig {
  const frontendUrl = trimOrNull(env.INTEGRATIONS_FRONTEND_URL);
  const publicApiUrl = trimOrNull(env.INTEGRATIONS_PUBLIC_API_URL);
  const encryptionKeyRaw = trimOrNull(env.INTEGRATIONS_ENCRYPTION_KEY);
  const encryptionKey =
    encryptionKeyRaw !== null ? parseEncryptionKey(encryptionKeyRaw) : null;
  const baseConfigured =
    encryptionKey !== null && publicApiUrl !== null && frontendUrl !== null;

  const google = readProviderConfig(
    env,
    "GOOGLE_OAUTH_CLIENT_ID",
    "GOOGLE_OAUTH_CLIENT_SECRET",
    "/api/integrations/google/callback",
    baseConfigured,
    publicApiUrl,
  );
  const microsoft = readProviderConfig(
    env,
    "MICROSOFT_OAUTH_CLIENT_ID",
    "MICROSOFT_OAUTH_CLIENT_SECRET",
    "/api/integrations/microsoft/callback",
    baseConfigured,
    publicApiUrl,
  );

  return {
    frontendUrl,
    publicApiUrl,
    encryptionKey,
    providers: {
      google: { configured: google !== null },
      microsoft: { configured: microsoft !== null },
    },
    google,
    microsoft,
  };
}

export function validateIntegrationsConfig(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const encryptionKey = trimOrNull(env.INTEGRATIONS_ENCRYPTION_KEY);
  if (encryptionKey !== null) {
    parseEncryptionKey(encryptionKey);
  }

  const publicApiUrl = trimOrNull(env.INTEGRATIONS_PUBLIC_API_URL);
  if (publicApiUrl !== null) {
    let parsed: URL;
    try {
      parsed = new URL(publicApiUrl);
    } catch {
      throw new Error(
        "INTEGRATIONS_PUBLIC_API_URL must be a valid URL (https, or http on localhost/127.0.0.1).",
      );
    }
    const isLoopbackHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (parsed.protocol !== "https:" && !isLoopbackHttp) {
      throw new Error(
        "INTEGRATIONS_PUBLIC_API_URL must use https, or http on localhost/127.0.0.1.",
      );
    }
  }

  const frontendUrl = trimOrNull(env.INTEGRATIONS_FRONTEND_URL);
  if (frontendUrl !== null) {
    let parsed: URL;
    try {
      parsed = new URL(frontendUrl);
    } catch {
      throw new Error(
        "INTEGRATIONS_FRONTEND_URL must be a valid http(s) URL.",
      );
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(
        "INTEGRATIONS_FRONTEND_URL must be a valid http(s) URL.",
      );
    }
  }
}

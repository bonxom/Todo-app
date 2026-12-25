import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  readIntegrationsConfig,
  validateIntegrationsConfig,
} from "../integrations.config.js";

describe("integrations.config", () => {
  it("reports providers unconfigured without throwing when env vars are omitted", () => {
    expect(() => validateIntegrationsConfig({})).not.toThrow();
    const cfg = readIntegrationsConfig({});
    expect(cfg.providers.google.configured).toBe(false);
    expect(cfg.providers.microsoft.configured).toBe(false);
  });

  it("throws on malformed INTEGRATIONS_ENCRYPTION_KEY", () => {
    expect(() =>
      validateIntegrationsConfig({ INTEGRATIONS_ENCRYPTION_KEY: "bad" }),
    ).toThrow(/INTEGRATIONS_ENCRYPTION_KEY/);
  });

  it("marks google configured when key, urls, and google client credentials exist", () => {
    const cfg = readIntegrationsConfig({
      INTEGRATIONS_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
      INTEGRATIONS_PUBLIC_API_URL: "http://localhost:3001",
      INTEGRATIONS_FRONTEND_URL: "http://localhost:5000",
      GOOGLE_OAUTH_CLIENT_ID: "google-id",
      GOOGLE_OAUTH_CLIENT_SECRET: "google-secret",
    });
    expect(cfg.providers.google.configured).toBe(true);
    expect(cfg.providers.microsoft.configured).toBe(false);
    expect(cfg.google?.redirectUri).toBe(
      "http://localhost:3001/api/integrations/google/callback",
    );
  });
});

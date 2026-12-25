import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  parseEncryptionKey,
} from "../crypto/tokenVault.js";

describe("tokenVault (AES-256-GCM)", () => {
  const key = randomBytes(32);
  const aad = {
    userId: "user-1",
    provider: "google",
    purpose: "access_token" as const,
  };

  it("round-trips plaintext with versioned v1 ciphertext and unique IVs", () => {
    const first = encryptSecret("ya29.secret-token", aad, key);
    const second = encryptSecret("ya29.secret-token", aad, key);

    expect(first).toMatch(
      /^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/,
    );
    expect(first).not.toBe(second);
    expect(decryptSecret(first, aad, key)).toBe("ya29.secret-token");
    expect(decryptSecret(second, aad, key)).toBe("ya29.secret-token");
  });

  it("rejects decryption when userId, provider, or purpose AAD differs", () => {
    const encrypted = encryptSecret("top-secret", aad, key);

    expect(() =>
      decryptSecret(encrypted, { ...aad, userId: "user-2" }, key),
    ).toThrow();
    expect(() =>
      decryptSecret(encrypted, { ...aad, provider: "microsoft" }, key),
    ).toThrow();
    expect(() =>
      decryptSecret(encrypted, { ...aad, purpose: "refresh_token" }, key),
    ).toThrow();
  });

  it("parses valid 32-byte hex or base64 keys and rejects invalid lengths", () => {
    const raw = randomBytes(32);
    expect(parseEncryptionKey(raw.toString("hex")).equals(raw)).toBe(true);
    expect(parseEncryptionKey(raw.toString("base64")).equals(raw)).toBe(true);
    expect(() => parseEncryptionKey("too-short")).toThrow(/32 bytes/i);
  });
});

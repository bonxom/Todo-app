import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
export { parseEncryptionKey } from "../../../shared/config/integrations.js";

export type TokenVaultPurpose =
  | "access_token"
  | "refresh_token"
  | "oauth_attempt";

export interface TokenVaultAad {
  userId: string;
  provider: string;
  purpose: TokenVaultPurpose;
}

const IV_BYTES = 12;
const PREFIX = "v1";

function formatAad(aad: TokenVaultAad): Buffer {
  return Buffer.from(
    `orbit:integration:v1:${aad.userId}:${aad.provider}:${aad.purpose}`,
    "utf8",
  );
}

export function encryptSecret(
  plaintext: string,
  aad: TokenVaultAad,
  key: Buffer,
): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(formatAad(aad));
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}:${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

export function decryptSecret(
  payload: string,
  aad: TokenVaultAad,
  key: Buffer,
): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error("Unsupported encrypted secret format.");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64"),
  );
  decipher.setAAD(formatAad(aad));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return plain.toString("utf8");
}

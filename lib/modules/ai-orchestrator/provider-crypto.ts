import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for school-owned API keys. The key lives only in the server environment (AI_KEY_ENCRYPTION_KEY, 32 bytes, base64).
 * Stored form: "v1.<iv>.<tag>.<ciphertext>" (base64url). The tenant id is bound in as authenticated data, so a ciphertext copied
 * from one school's row into another school's row cannot be decrypted there.
 */
const VERSION = "v1";
const b64 = (b: Buffer) => b.toString("base64url");

export class KeyConfigError extends Error { constructor(msg: string) { super(msg); this.name = "KeyConfigError"; } }

export function loadEncryptionKey(raw: string | undefined = process.env.AI_KEY_ENCRYPTION_KEY): Buffer {
  if (!raw) throw new KeyConfigError("AI_KEY_ENCRYPTION_KEY is not set");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new KeyConfigError("AI_KEY_ENCRYPTION_KEY must be 32 bytes, base64 encoded");
  return key;
}

export function encryptSecret(plain: string, tenantId: string, key: Buffer = loadEncryptionKey()): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(tenantId));
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [VERSION, b64(iv), b64(c.getAuthTag()), b64(ct)].join(".");
}

export function decryptSecret(stored: string, tenantId: string, key: Buffer = loadEncryptionKey()): string {
  const [v, iv, tag, ct] = stored.split(".");
  if (v !== VERSION || !iv || !tag || !ct) throw new KeyConfigError("unrecognised key format");
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  d.setAAD(Buffer.from(tenantId));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

export const last4 = (secret: string) => secret.slice(-4);

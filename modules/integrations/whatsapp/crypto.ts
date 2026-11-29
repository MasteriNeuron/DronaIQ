import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Per-school WABA access tokens are stored as AES-256-GCM ciphertext, bound to the tenant id (AAD), so a ciphertext copied
 * to another school's row fails to decrypt. Format: v1:<keyVersion>:<iv>:<tag>:<ciphertext> (base64url).
 * Keys come from WHATSAPP_TOKEN_KEYS="1:<base64 32 bytes>,2:<...>", never from the database.
 */
export type Keyring = Record<number, Buffer>;
const b64 = (b: Buffer) => b.toString("base64url");

export function parseKeyring(spec: string | undefined): Keyring {
  const ring: Keyring = {};
  for (const part of (spec ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const [v, k] = part.split(":");
    const key = Buffer.from(k ?? "", "base64");
    if (!/^[0-9]+$/.test(v ?? "") || key.length !== 32) throw new Error("WHATSAPP_TOKEN_KEYS must be '<version>:<base64 of 32 bytes>' entries");
    ring[Number(v)] = key;
  }
  if (Object.keys(ring).length === 0) throw new Error("WHATSAPP_TOKEN_KEYS is not configured");
  return ring;
}

export function createTokenVault(ring: Keyring) {
  const current = Math.max(...Object.keys(ring).map(Number));
  return {
    currentVersion: current,
    encrypt(tenantId: string, plaintext: string): { ciphertext: string; keyVersion: number } {
      if (!plaintext) throw new Error("empty token");
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", ring[current]!, iv);
      c.setAAD(Buffer.from(tenantId));
      const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
      return { ciphertext: `v1:${current}:${b64(iv)}:${b64(c.getAuthTag())}:${b64(ct)}`, keyVersion: current };
    },
    decrypt(tenantId: string, blob: string): string {
      const m = /^v1:(\d+):([\w-]+):([\w-]+):([\w-]+)$/.exec(blob);
      const key = m ? ring[Number(m[1])] : undefined;
      if (!m || !key) throw new Error("token cannot be decrypted");
      const d = createDecipheriv("aes-256-gcm", key, Buffer.from(m[2]!, "base64url"));
      d.setAAD(Buffer.from(tenantId));
      d.setAuthTag(Buffer.from(m[3]!, "base64url"));
      return Buffer.concat([d.update(Buffer.from(m[4]!, "base64url")), d.final()]).toString("utf8");
    },
  };
}
export type TokenVault = ReturnType<typeof createTokenVault>;

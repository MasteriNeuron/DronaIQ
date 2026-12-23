import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Credential encryption for Module 30. AES-256-GCM, done only on the server. The database accepts nothing but this exact shape
 * ("v2.<keyid>.<iv>.<tag>.<ciphertext>", base64url) so a plaintext secret cannot be stored by mistake.
 * The authenticated data binds school, connection and credential kind: a ciphertext copied to another school, another connection or
 * another kind of credential fails to decrypt. Keys come from the environment (never the database): INTEGRATION_CREDENTIAL_KEY
 * (32 bytes, base64) with INTEGRATION_CREDENTIAL_KEY_ID (default "k1"); during a key change keep the old one readable in
 * INTEGRATION_CREDENTIAL_KEY_PREV with INTEGRATION_CREDENTIAL_KEY_PREV_ID until every credential is re-entered.
 */
export class CredentialKeyError extends Error { constructor(msg: string) { super(msg); this.name = "CredentialKeyError"; } }
export interface Keyring { current: { id: string; key: Buffer }; previous?: { id: string; key: Buffer } }
const b64 = (b: Buffer) => b.toString("base64url");
const ID = /^[A-Za-z0-9_-]{1,16}$/;
const key32 = (raw: string | undefined, name: string): Buffer => {
  if (!raw) throw new CredentialKeyError(`${name} is not set`);
  const k = Buffer.from(raw, "base64");
  if (k.length !== 32) throw new CredentialKeyError(`${name} must be 32 bytes, base64 encoded`);
  return k;
};
export function loadKeyring(env: Record<string, string | undefined> = process.env): Keyring {
  const id = env.INTEGRATION_CREDENTIAL_KEY_ID ?? "k1";
  if (!ID.test(id)) throw new CredentialKeyError("INTEGRATION_CREDENTIAL_KEY_ID is not valid");
  const ring: Keyring = { current: { id, key: key32(env.INTEGRATION_CREDENTIAL_KEY, "INTEGRATION_CREDENTIAL_KEY") } };
  if (env.INTEGRATION_CREDENTIAL_KEY_PREV) {
    const pid = env.INTEGRATION_CREDENTIAL_KEY_PREV_ID ?? "";
    if (!ID.test(pid) || pid === id) throw new CredentialKeyError("INTEGRATION_CREDENTIAL_KEY_PREV_ID is not valid");
    ring.previous = { id: pid, key: key32(env.INTEGRATION_CREDENTIAL_KEY_PREV, "INTEGRATION_CREDENTIAL_KEY_PREV") };
  }
  return ring;
}
export const aad = (tenantId: string, connectionId: string, kind: string) => Buffer.from(`${tenantId}|${connectionId}|${kind}`);

export function encryptCredential(plain: string, tenantId: string, connectionId: string, kind: string, ring: Keyring = loadKeyring()): string {
  if (!plain || plain.length > 2000) throw new CredentialKeyError("a credential must be 1 to 2000 characters");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", ring.current.key, iv);
  c.setAAD(aad(tenantId, connectionId, kind));
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v2", ring.current.id, b64(iv), b64(c.getAuthTag()), b64(ct)].join(".");
}
export function decryptCredential(stored: string, tenantId: string, connectionId: string, kind: string, ring: Keyring = loadKeyring()): string {
  const [v, kid, iv, tag, ct] = stored.split(".");
  if (v !== "v2" || !kid || !iv || !tag || !ct) throw new CredentialKeyError("unrecognised credential format");
  const k = kid === ring.current.id ? ring.current.key : kid === ring.previous?.id ? ring.previous.key : null;
  if (!k) throw new CredentialKeyError("the key for this credential is no longer configured");
  try {
    const d = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url"));
    d.setAAD(aad(tenantId, connectionId, kind));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch { throw new CredentialKeyError("the credential could not be decrypted"); }
}
/** The only part of a secret ever shown again: its last four characters. */
export const last4Of = (secret: string) => secret.slice(-4);

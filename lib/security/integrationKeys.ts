import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Credentials for machine clients (Tally agent, biometric devices, GPS partners) are DERIVED, never stored:
 *   token = "dq1." + <entity uuid> + "." + base64url(HMAC-SHA256(master, scope|tenant|entity|keyVersion))
 * The database holds only status + key_version, so a database leak yields no usable credential, rotation is a key_version bump,
 * and a token is bound to one scope, one school and one entity (a device token cannot be replayed against another school or kind).
 */
export type CredentialScope = "tally" | "adms" | "gps";
export const MIN_MASTER_LENGTH = 32;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const b64url = (b: Buffer) => b.toString("base64url");

const mac = (master: string, scope: CredentialScope, tenantId: string, id: string, keyVersion: number) =>
  createHmac("sha256", master).update(`${scope}|${tenantId}|${id}|${keyVersion}`).digest();

export function deriveCredential(master: string | undefined, scope: CredentialScope, tenantId: string, id: string, keyVersion: number): string {
  if (!master || master.length < MIN_MASTER_LENGTH) throw new Error("INTEGRATION_KEY_SECRET must be at least 32 characters");
  return `dq1.${id}.${b64url(mac(master, scope, tenantId, id, keyVersion))}`;
}

/** The entity id a token claims to be for (untrusted until verifyCredential passes). */
export function credentialEntityId(token: string | null | undefined): string | null {
  const m = /^dq1\.([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/i.exec(token ?? "");
  return m && UUID.test(m[1]!) ? m[1]!.toLowerCase() : null;
}

/** Entity id from an explicit header (needed when the request is HMAC-signed and carries no token) or from the token itself. */
export function resolveEntityId(headerValue: string | null | undefined, token: string | null | undefined): string | null {
  if (headerValue && UUID.test(headerValue.trim())) return headerValue.trim().toLowerCase();
  return credentialEntityId(token);
}

const safeEqual = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

export function verifyCredential(master: string | undefined, scope: CredentialScope, token: string | null | undefined, tenantId: string, id: string, keyVersion: number): boolean {
  if (!master || master.length < MIN_MASTER_LENGTH || !token) return false;
  const claimed = credentialEntityId(token);
  if (!claimed || claimed !== id.toLowerCase()) return false;
  return safeEqual(Buffer.from(token), Buffer.from(deriveCredential(master, scope, tenantId, id.toLowerCase(), keyVersion)));
}

/** Optional request signing for server-to-server clients: hex HMAC-SHA256(token, `${timestamp}.${rawBody}`) with a +/-5 minute window. */
export function signBody(token: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", token).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function verifySignedBody(o: { expectedToken: string; timestamp: string | null; signature: string | null; rawBody: string; nowMs?: number; skewSeconds?: number }): boolean {
  const { timestamp, signature } = o;
  if (!timestamp || !signature || !/^[0-9a-f]{64}$/i.test(signature) || !/^\d{9,13}$/.test(timestamp)) return false;
  const ts = timestamp.length > 11 ? Number(timestamp) : Number(timestamp) * 1000; // seconds or milliseconds
  if (Math.abs((o.nowMs ?? Date.now()) - ts) > (o.skewSeconds ?? 300) * 1000) return false;
  return safeEqual(Buffer.from(signature.toLowerCase(), "hex"), Buffer.from(signBody(o.expectedToken, timestamp, o.rawBody), "hex"));
}

type HeaderReader = { get(name: string): string | null };

/** Bearer header, X-Device-Token, or ?token= (ADMS devices can only be given a URL). Never logged. */
export function extractCredential(headers: HeaderReader, url?: URL): string | null {
  const auth = headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return headers.get("x-device-token")?.trim() || url?.searchParams.get("token")?.trim() || null;
}

export interface AuthInput {
  master: string | undefined; scope: CredentialScope; tenantId: string; entityId: string; keyVersion: number;
  headers: HeaderReader; url?: URL; rawBody: string; nowMs?: number;
}

/** Accepts EITHER the bearer-style token OR a timestamped body signature. */
export function authenticateRequest(a: AuthInput): boolean {
  const ts = a.headers.get("x-dronaiq-timestamp"), sig = a.headers.get("x-dronaiq-signature");
  if (sig) {
    if (!a.master || a.master.length < MIN_MASTER_LENGTH) return false;
    return verifySignedBody({ expectedToken: deriveCredential(a.master, a.scope, a.tenantId, a.entityId.toLowerCase(), a.keyVersion), timestamp: ts, signature: sig, rawBody: a.rawBody, nowMs: a.nowMs });
  }
  return verifyCredential(a.master, a.scope, extractCredential(a.headers, a.url), a.tenantId, a.entityId, a.keyVersion);
}

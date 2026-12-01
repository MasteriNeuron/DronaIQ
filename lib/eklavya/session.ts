import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

/**
 * The guest session. A conversation belongs to whoever holds its secret. The secret lives ONLY in an httpOnly cookie
 * (page scripts cannot read it) and only its SHA-256 hash is stored, so a copy of the database cannot open a
 * conversation, and the conversation id alone opens nothing.
 */
export const COOKIE_NAME = "eklavya_s";
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SECRET_RE = /^[A-Za-z0-9_-]{43}$/;

export const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

export function newSession(): { id: string; secret: string; hash: string; cookie: string } {
  const id = randomUUID();
  const secret = randomBytes(32).toString("base64url");
  return { id, secret, hash: hashSecret(secret), cookie: `${id}.${secret}` };
}

export function parseCookie(value: string | undefined | null): { id: string; secret: string } | null {
  if (!value || value.length > 90) return null;
  const i = value.indexOf(".");
  if (i !== 36) return null;
  const id = value.slice(0, 36);
  const secret = value.slice(37);
  return ID_RE.test(id) && SECRET_RE.test(secret) ? { id, secret } : null;
}

export function secretMatches(secret: string, storedHash: string): boolean {
  const a = Buffer.from(hashSecret(secret), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export const cookieOptions = (secure: boolean, maxAgeSeconds: number) => ({
  httpOnly: true as const,
  sameSite: "lax" as const,
  secure,
  path: "/api/eklavya",
  maxAge: maxAgeSeconds,
});

/** A contact's fingerprint for the block list (never the contact itself). */
export const contactHash = (kind: "email" | "phone", value: string) => createHash("sha256").update(`eklavya:${kind}:${value.trim().toLowerCase()}`).digest("hex");

/** Two tickets about the same thing from the same chat are folded into one: category + normalised words of the description. */
export function fingerprintOf(category: string, description: string): string {
  const words = description.toLowerCase().replace(/[^a-z0-9ऀ-ॿ ]+/g, " ").split(/\s+/).filter(Boolean).slice(0, 40).join(" ");
  return createHash("sha256").update(`${category}|${words}`).digest("hex").slice(0, 32);
}

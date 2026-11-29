import { createHmac } from "node:crypto";

/** HMAC of the client IP (keyed, so the 1-year log never stores a raw address). */
export function hashIp(ip: string, secret: string): string {
  if (!secret) throw new Error("AUDIT_IP_HASH_SECRET is required");
  return createHmac("sha256", secret).update(ip).digest("hex");
}

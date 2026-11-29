import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "@/lib/auth/rbac";
import { ApiError } from "@/lib/api/errors";
import { getClientIp } from "@/lib/security/rateLimiter";

/** Who is acting. Always comes from `tenantRoute`'s verified context, never from a request body. */
export interface CampusOpsActor { tenantId: string; userId: string; role: Role }

export interface CampusAuditEntry {
  tenantId: string; actorUserId: string | null; actorRole: string | null; action: string; resourceType: string;
  resourceId?: string | null; ipHash?: string | null; metadata?: Record<string, unknown>;
}

/** Appends a DPDP audit-log row with the service-role client. A failed audit write fails the request. */
export async function writeCampusAuditLog(db: SupabaseClient, entry: CampusAuditEntry): Promise<void> {
  const { error } = await db.from("dpdp_audit_logs").insert({
    tenant_id: entry.tenantId, actor_user_id: entry.actorUserId, actor_role: entry.actorRole, action: entry.action, resource_type: entry.resourceType,
    resource_id: entry.resourceId ?? null, ip_hash: entry.ipHash ?? null, metadata: entry.metadata ?? {},
  });
  if (error) throw new ApiError(500, "audit_log_failed");
}

/**
 * SHA-256 of the caller's IP. The address comes from the same trusted-proxy logic the rate limiter uses, so a client cannot choose it
 * by sending its own `X-Forwarded-For`.
 */
export function extractAndHashClientIp(req: Request): string {
  return createHash("sha256").update(getClientIp(req.headers), "utf8").digest("hex");
}

export { isValidStorageKey } from "./storage-key";

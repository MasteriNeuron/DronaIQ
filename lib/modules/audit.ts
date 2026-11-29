import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";

export interface AuditEntry {
  tenantId: string;
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipHash?: string | null;
  metadata?: Record<string, unknown>;
}

/** Appends a DPDP-compliant audit log row using the service-role client. */
export async function writeAuditLog(db: SupabaseClient, entry: AuditEntry): Promise<void> {
  const { error } = await db.from("dpdp_audit_logs").insert({
    tenant_id: entry.tenantId,
    actor_user_id: entry.actorUserId,
    actor_role: entry.actorRole,
    action: entry.action,
    resource_type: entry.resourceType,
    resource_id: entry.resourceId ?? null,
    ip_hash: entry.ipHash ?? null,
    metadata: entry.metadata ?? {},
  });
  if (error) {
    throw new ApiError(500, "audit_log_failed");
  }
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "0.0.0.0";
  return req.headers.get("x-real-ip")?.trim() || "0.0.0.0";
}

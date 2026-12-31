import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";

/**
 * Guardian authorization for Module 15 — a thin, FAIL-CLOSED adapter over Module 4's contracts:
 *   public.authorize_guardian_access(tenant, actor user, student, category, purpose)  -> guardian-access.v1
 *   public.check_fam_consent(tenant, student, purpose, scope_ref)                     -> guardian-consent.v1
 *
 * Module 4 decides verified relationship, link suspension/dispute, custody restrictions and per-category grants. This module
 * never re-implements those rules. If the contract is missing (Module 4 not applied), errors, returns an unexpected shape or
 * says anything other than an explicit allow, the guardian gets 403 — never a fallback to a weaker check.
 * The refusal reason is NOT sent to the client (it could reveal custody orders); it is only logged as a code.
 */
export type GuardianCategory = "transport" | "emergency";

interface AccessContract { contract?: string; allowed?: boolean; reason?: string }
interface ConsentContract { contract?: string; granted?: boolean; reason?: string }

const refuse = (code: string): never => {
  console.warn(JSON.stringify({ event: "transport.guardian_refused", code }));
  throw new ApiError(403, "forbidden");
};

export async function assertGuardianAccess(
  db: Pick<SupabaseClient, "rpc">,
  a: { tenantId: string; userId: string; studentId: string; category: GuardianCategory; purpose: string },
): Promise<void> {
  const { data, error } = await db.rpc("authorize_guardian_access", {
    p_tenant_id: a.tenantId,
    p_actor_user_id: a.userId,
    p_student_id: a.studentId,
    p_category: a.category,
    p_purpose: a.purpose,
  });
  if (error) return refuse(`access_rpc_${error.code ?? "error"}`);
  const r = data as AccessContract | null;
  if (!r || r.contract !== "guardian-access.v1") return refuse("access_contract_missing");
  if (r.allowed !== true) return refuse(`access_${String(r.reason ?? "denied").replace(/[^a-z_]/g, "").slice(0, 40)}`);
}

export async function assertGuardianConsent(
  db: Pick<SupabaseClient, "rpc">,
  a: { tenantId: string; studentId: string; purpose: "transport_tracking" | "transport_service" },
): Promise<void> {
  const { data, error } = await db.rpc("check_fam_consent", {
    p_tenant_id: a.tenantId,
    p_student_id: a.studentId,
    p_purpose: a.purpose,
    p_scope_ref: "",
  });
  if (error) return refuse(`consent_rpc_${error.code ?? "error"}`);
  const r = data as ConsentContract | null;
  if (!r || r.contract !== "guardian-consent.v1") return refuse("consent_contract_missing");
  if (r.granted !== true) return refuse(`consent_${String(r.reason ?? "not_granted").replace(/[^a-z_]/g, "").slice(0, 40)}`);
}

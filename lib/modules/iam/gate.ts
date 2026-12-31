import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAssuranceLevel } from "@/lib/auth/session";
import { canAs, type Permission, type TenantContext } from "@/lib/auth/rbac";
import { call, RpcError } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";

/**
 * The request-time half of Module 27, called by requireTenantPermission.
 *  - Extra roles and temporary grants widen access only when the main role did not already allow it, and are read fresh from the database.
 *  - A second sign-in factor is required for the roles the school's policy names. The answer is remembered for 30 seconds per person.
 * A database without the identity functions (42883 / PGRST202) simply has neither feature; any other failure refuses the request.
 */
type AccessContext = { role: string; extra_roles: string[]; grants: string[]; mfa_required: boolean };
const MISSING = new Set(["42883", "PGRST202"]);
const mfaMemo = new Map<string, { at: number; required: boolean }>();
const TTL_MS = 30_000;

async function context(tenantId: string, userId: string): Promise<AccessContext | null> {
  try { return await call<AccessContext | null>(createAdminClient() as never, "iam_access_context_v1", { p_tenant_id: tenantId, p_user_id: userId }); }
  catch (e) { if (e instanceof RpcError && e.code && MISSING.has(e.code)) return null; throw new ApiError(500, "server_error"); }
}

/** True when an extra role or a live grant allows what the main role did not. */
export async function widenedAccess(ctx: TenantContext, wanted: readonly Permission[]): Promise<boolean> {
  const c = await context(ctx.tenantId, ctx.userId);
  if (!c) return false;
  return wanted.some((p) => c.grants.includes(p) || c.extra_roles.some((r) => canAs({ ...ctx, role: r as TenantContext["role"], designation: null }, p)));
}

/** Refuses with 403 mfa_required when the school's policy needs a second factor that this sign-in does not have. */
export async function enforceMfa(ctx: TenantContext): Promise<void> {
  const key = `${ctx.tenantId}:${ctx.userId}`, hit = mfaMemo.get(key);
  let required: boolean;
  if (hit && Date.now() - hit.at < TTL_MS) required = hit.required;
  else { required = (await context(ctx.tenantId, ctx.userId))?.mfa_required === true; if (mfaMemo.size > 5000) mfaMemo.clear(); mfaMemo.set(key, { at: Date.now(), required }); }
  if (!required) return;
  const aal = await getAssuranceLevel().catch(() => null);
  if (aal?.current !== "aal2") throw new ApiError(403, "mfa_required");
}

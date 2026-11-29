import "server-only";
import { cookies } from "next/headers";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { can, pickMembership, type Permission, type Role } from "@/lib/auth/rbac";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseTenantStore } from "@/lib/tenant/store";

export interface ServerPortalSession {
  userId: string;
  email: string | null;
  tenantId: string;
  tenantSlug: string;
  schoolName: string;
  role: Role;
}

/**
 * Who is looking at this page, resolved on the server from the signed-in session and an ACTIVE membership.
 * Returns null when signed out, with no school, or when the school is suspended. Nothing here comes from the URL.
 */
export async function getServerPortalSession(): Promise<ServerPortalSession | null> {
  const user = await getAuthenticatedUser();
  if (!user) return null;
  const { data } = await createAdminClient().from("tenant_memberships").select("tenant_id, role, status").eq("user_id", user.id);
  const preferred = (await cookies()).get("dq_admin_tenant")?.value ?? null;
  const picked = pickMembership((data ?? []).map((m) => ({ tenantId: m.tenant_id as string, role: m.role as string, status: m.status as string })), preferred);
  if (!picked) return null;
  const tenant = await supabaseTenantStore.findTenantById(picked.tenantId);
  if (!tenant || tenant.status === "suspended") return null;
  return { userId: user.id, email: user.email ?? null, tenantId: tenant.id, tenantSlug: tenant.slug, schoolName: tenant.name, role: picked.role as Role };
}

export const sessionCan = (s: Pick<ServerPortalSession, "role">, permission: Permission) => can(s.role, permission);

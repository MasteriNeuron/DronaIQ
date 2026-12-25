import "server-only";
import { cookies } from "next/headers";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { pickMembership, type Permission, type Role, canAs } from "@/lib/auth/rbac";
import { readMemberships } from "@/lib/auth/memberships";
import { tenantById } from "@/lib/tenant/memo";

export interface ServerPortalSession {
  userId: string;
  email: string | null;
  tenantId: string;
  tenantSlug: string;
  schoolName: string;
  role: Role;
  /** Narrows `role` (lib/auth/roleCatalog.ts); null keeps the base role's rights. */
  designation?: string | null;
}

/**
 * Who is looking at this page, resolved on the server from the signed-in session and an ACTIVE membership.
 * Returns null when signed out, with no school, or when the school is suspended. Nothing here comes from the URL.
 */
export async function getServerPortalSession(): Promise<ServerPortalSession | null> {
  const user = await getAuthenticatedUser();
  if (!user) return null;
  const { rows } = await readMemberships(user.id);
  const preferred = (await cookies()).get("dq_admin_tenant")?.value ?? null;
  const picked = pickMembership(rows, preferred);
  if (!picked) return null;
  const tenant = await tenantById(picked.tenantId);
  if (!tenant || tenant.status === "suspended") return null;
  return { userId: user.id, email: user.email ?? null, tenantId: tenant.id, tenantSlug: tenant.slug, schoolName: tenant.name, role: picked.role as Role, designation: picked.designation ?? null };
}

export const sessionCan = (s: Pick<ServerPortalSession, "role" | "designation">, permission: Permission) => canAs(s, permission);

/**
 * The page's session plus the full principal (extra roles, temporary grants, scopes) from lib/authz. Portal families
 * (/portal/workspace, /portal/dept/*) build their navigation from it; every action they offer re-checks on the server.
 */
export async function getServerPortalPrincipal(): Promise<{ session: ServerPortalSession; principal: import("@/lib/authz/engine").Principal } | null> {
  const session = await getServerPortalSession();
  if (!session) return null;
  const { rows } = await readMemberships(session.userId);
  const m = rows.find((r) => r.tenantId === session.tenantId && r.status === "active");
  if (!m) return null;
  const [{ loadPrincipal }, { createAdminClient }] = await Promise.all([import("@/lib/authz/load"), import("@/lib/supabase/admin")]);
  const principal = await loadPrincipal(createAdminClient(), session.userId, m, true);
  return { session, principal };
}

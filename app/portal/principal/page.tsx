import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { pickMembership } from "@/lib/auth/rbac";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseTenantStore } from "@/lib/tenant/store";
import type { PortalIdentity } from "@/lib/portal/types";
import { PrincipalDashboardClient } from "./PrincipalDashboardClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Principal Command Centre | DronaIQ",
  description: "Executive institutional dashboard for Indian K-12 school leadership.",
  robots: { index: false, follow: false },
};

/**
 * Safely resolves non-sensitive session identity for the shell header without blocking
 * client rendering of 401/403 states if the user is unauthenticated or lacks permissions.
 */
async function readPortalIdentity(): Promise<PortalIdentity> {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return {
        schoolName: null,
        tenantSlug: null,
        userEmail: null,
        role: null,
        academicSessionName: null,
      };
    }

    const db = createAdminClient();
    const { data: memberships } = await db
      .from("tenant_memberships")
      .select("tenant_id, role, status")
      .eq("user_id", user.id);

    const cookieStore = await cookies();
    const preferred = cookieStore.get("dq_admin_tenant")?.value ?? null;

    const picked = pickMembership(
      (memberships ?? []).map((m) => ({
        tenantId: m.tenant_id as string,
        role: m.role as string,
        status: m.status as string,
      })),
      preferred,
    );

    if (!picked) {
      return {
        schoolName: null,
        tenantSlug: null,
        userEmail: user.email ?? null,
        role: null,
        academicSessionName: null,
      };
    }

    const [tenant, sessionRes] = await Promise.all([
      supabaseTenantStore.findTenantById(picked.tenantId),
      db
        .from("academic_sessions")
        .select("name")
        .eq("tenant_id", picked.tenantId)
        .eq("is_active", true)
        .maybeSingle(),
    ]);

    return {
      schoolName: tenant?.name ?? null,
      tenantSlug: tenant?.slug ?? null,
      userEmail: user.email ?? null,
      role: picked.role,
      academicSessionName: (sessionRes.data?.name as string | undefined) ?? null,
    };
  } catch {
    return {
      schoolName: null,
      tenantSlug: null,
      userEmail: null,
      role: null,
      academicSessionName: null,
    };
  }
}

export default async function PrincipalPortalPage() {
  const identity = await readPortalIdentity();
  return <PrincipalDashboardClient identity={identity} />;
}

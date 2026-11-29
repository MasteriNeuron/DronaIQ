import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { pickMembership } from "@/lib/auth/rbac";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { ParentDashboardClient } from "./ParentDashboardClient";
import type { ParentPortalIdentity } from "./types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Parent Portal | DronaIQ",
  description: "Family portal for child attendance, academics, fees, homework, and school notices.",
  robots: { index: false, follow: false },
};

/**
 * Safely resolves non-sensitive guardian/session identity for the shell and greeting header
 * without blocking client rendering of 401/403 states.
 */
async function readParentIdentity(): Promise<ParentPortalIdentity> {
  const empty: ParentPortalIdentity = {
    schoolName: null,
    tenantSlug: null,
    userEmail: null,
    role: null,
    academicSessionName: null,
    guardianName: null,
  };

  try {
    const user = await getAuthenticatedUser();
    if (!user) return empty;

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
        ...empty,
        userEmail: user.email ?? null,
      };
    }

    const [tenant, sessionRes, guardianRes] = await Promise.all([
      supabaseTenantStore.findTenantById(picked.tenantId),
      db
        .from("academic_sessions")
        .select("name")
        .eq("tenant_id", picked.tenantId)
        .eq("is_active", true)
        .maybeSingle(),
      db
        .from("guardians")
        .select("full_name")
        .eq("tenant_id", picked.tenantId)
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);

    return {
      schoolName: tenant?.name ?? null,
      tenantSlug: tenant?.slug ?? null,
      userEmail: user.email ?? null,
      role: picked.role,
      academicSessionName: (sessionRes.data?.name as string | undefined) ?? null,
      guardianName: (guardianRes.data?.full_name as string | undefined) ?? null,
    };
  } catch {
    return empty;
  }
}

export default async function ParentPortalPage() {
  const identity = await readParentIdentity();
  return <ParentDashboardClient identity={identity} />;
}

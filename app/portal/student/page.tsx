import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { pickMembership } from "@/lib/auth/rbac";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { StudentDashboardClient } from "./StudentDashboardClient";
import type { StudentPortalIdentity } from "./types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Student Learning Workspace | DronaIQ",
  description: "Daily classes, homework, attendance, results, and school notices for students.",
  robots: { index: false, follow: false },
};

/**
 * Safely resolves non-sensitive student/session identity for the shell and greeting header
 * without blocking client rendering of 401/403 states.
 */
async function readStudentIdentity(): Promise<StudentPortalIdentity> {
  const empty: StudentPortalIdentity = {
    schoolName: null,
    tenantSlug: null,
    userEmail: null,
    role: null,
    academicSessionName: null,
    studentName: null,
    classLabel: null,
    sectionLabel: null,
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

    const [tenant, sessionRes, studentRes] = await Promise.all([
      supabaseTenantStore.findTenantById(picked.tenantId),
      db
        .from("academic_sessions")
        .select("name")
        .eq("tenant_id", picked.tenantId)
        .eq("is_active", true)
        .maybeSingle(),
      db
        .from("students")
        .select("full_name, class_label, section")
        .eq("tenant_id", picked.tenantId)
        .eq("user_id", user.id)
        .is("erased_at", null)
        .maybeSingle(),
    ]);

    return {
      schoolName: tenant?.name ?? null,
      tenantSlug: tenant?.slug ?? null,
      userEmail: user.email ?? null,
      role: picked.role,
      academicSessionName: (sessionRes.data?.name as string | undefined) ?? null,
      studentName: (studentRes.data?.full_name as string | undefined) ?? null,
      classLabel: (studentRes.data?.class_label as string | undefined) ?? null,
      sectionLabel: (studentRes.data?.section as string | undefined) ?? null,
    };
  } catch {
    return empty;
  }
}

export default async function StudentPortalPage() {
  const identity = await readStudentIdentity();
  return <StudentDashboardClient identity={identity} />;
}

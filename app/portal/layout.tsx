import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { pickMembership } from "@/lib/auth/rbac";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantById } from "@/lib/tenant/memo";
import { isEntitlementActive } from "@/lib/tenant/resolver";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { AiraMount } from "@/components/aira/AiraMount";
import type { Viewer } from "@/lib/aira/engine";

/**
 * Every role portal needs a signed-in user. A signed-out visitor goes to sign-in (and is then routed to the right
 * portal by role) instead of seeing an empty dashboard whose data calls all fail. Each page still checks its own role.
 * Families and staff also get Aira, the school assistant, scoped to their own school and role.
 */
const VIEWER: Record<string, Viewer> = { parent: "parent", student: "student", teacher: "staff", principal: "staff", admin_staff: "staff", super_admin: "staff", accountant: "staff", trustee: "staff" };

async function portalAira(userId: string) {
  try {
    const { data } = await createAdminClient().from("tenant_memberships").select("tenant_id, role, status").eq("user_id", userId);
    const m = pickMembership((data ?? []).map((r) => ({ tenantId: r.tenant_id as string, role: r.role as string, status: r.status as string })), null);
    if (!m || !VIEWER[m.role]) return null;
    const [tenant, ents] = await Promise.all([tenantById(m.tenantId), supabaseTenantStore.listEntitlements(m.tenantId)]);
    if (!tenant || tenant.status === "suspended") return null;
    // Aira: in Scholar Pro and Enterprise, or bought as an add-on; the "website" add-on stays off the portals.
    const aira = ents.find((e) => e.pluginKey === "aira_assistant");
    if (!aira || !isEntitlementActive(aira) || aira.config?.scope === "website") return null;
    const design = (tenant.brandConfig as { design?: { palette?: string } }).design;
    return <AiraMount tenantId={tenant.id} tenantSlug={tenant.slug} schoolName={tenant.name} sitePaletteId={design?.palette ?? null} scope="portal" viewer={VIEWER[m.role]} />;
  } catch {
    return null;
  }
}

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");
  return <>{children}{await portalAira(user.id)}</>;
}

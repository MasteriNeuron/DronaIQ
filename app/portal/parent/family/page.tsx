import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PortalShell } from "@/components/portal/PortalShell";
import { PARENT_NAV } from "@/components/portal-nav/parentNav";
import { WorkspaceSwitcher } from "@/components/portal-nav/WorkspaceSwitcher";
import { getServerPortalSession } from "@/lib/portal/serverSession";
import { createAdminClient } from "@/lib/supabase/admin";
import { ParentFamilyPortal } from "./_components/ParentFamilyPortal";
import "@/app/admin/(console)/families/_styles/family.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "My Family & Consents | DronaIQ Parent Portal",
  description: "Manage your linked children, consent requests, emergency contacts, authorized pickup persons, contact verification, and school notices.",
  robots: { index: false, follow: false },
};

/**
 * Read-only server lookup returning ONLY the authenticated parent's own contact-change
 * request IDs (never code hashes or unmasked contact values). Full masked details are
 * subsequently fetched by the client via GET /api/v1/family/guardians/contact-changes/[id].
 */
async function loadOwnContactChangeIds(tenantId: string, userId: string): Promise<string[]> {
  try {
    const db = createAdminClient();
    const { data: guardian } = await db
      .from("guardians")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();
    if (!guardian?.id) return [];
    const { data: rows } = await db
      .from("fam_contact_changes")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("guardian_id", guardian.id)
      .order("requested_at", { ascending: false })
      .limit(20);
    return (rows ?? []).map((r) => String(r.id));
  } catch {
    return [];
  }
}

export default async function ParentFamilyPage({
  searchParams,
}: {
  searchParams: Promise<{ contactChangeId?: string }>;
}) {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/parent/family");
  if (session.role !== "parent") notFound();

  const sp = await searchParams;
  const ownIds = await loadOwnContactChangeIds(session.tenantId, session.userId);
  const queryId =
    sp.contactChangeId && /^[0-9a-f-]{36}$/i.test(sp.contactChangeId) ? sp.contactChangeId : null;
  const initialContactChangeIds = queryId && !ownIds.includes(queryId) ? [queryId, ...ownIds] : ownIds;

  return (
    <PortalShell
      roleLabel="parent"
      workspaceTitle="Family & Consents"
      schoolName={session.schoolName}
      userLabel={session.email}
      navGroups={PARENT_NAV}
      homeHref="/portal/parent"
      headerSlot={<WorkspaceSwitcher activeWorkspace="parent" role={session.role} schoolName={session.schoolName} />}
      drawerSlot={<WorkspaceSwitcher activeWorkspace="parent" role={session.role} schoolName={session.schoolName} variant="panel" />}
    >
      <div className="m4-family">
        <ParentFamilyPortal
          schoolName={session.schoolName}
          initialContactChangeIds={initialContactChangeIds}
        />
      </div>
    </PortalShell>
  );
}

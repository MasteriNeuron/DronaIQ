import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PortalShell } from "@/components/portal/PortalShell";
import { PARENT_NAV } from "@/components/portal-nav/parentNav";
import { WorkspaceSwitcher } from "@/components/portal-nav/WorkspaceSwitcher";
import { getServerPortalSession } from "@/lib/portal/serverSession";
import { ParentFamilyPortal } from "./_components/ParentFamilyPortal";
import "@/app/admin/(console)/families/_styles/family.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "My Family & Consents | DronaIQ Parent Portal",
  description: "Manage your linked children, consent requests, emergency contacts, authorized pickup persons, and school notices.",
  robots: { index: false, follow: false },
};

export default async function ParentFamilyPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/parent/family");
  if (session.role !== "parent") notFound();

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
        <ParentFamilyPortal schoolName={session.schoolName} />
      </div>
    </PortalShell>
  );
}

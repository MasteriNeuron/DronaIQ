import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PortalShell } from "@/components/portal/PortalShell";
import { PARENT_NAV } from "@/components/portal-nav/parentNav";
import { WorkspaceSwitcher } from "@/components/portal-nav/WorkspaceSwitcher";
import { ParentCommsPreferences } from "@/components/comms-ui/ParentCommsPreferences";
import { getServerPortalSession } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Communication Preferences | DronaIQ",
  description: "Manage parent SMS and WhatsApp communication consent.",
  robots: { index: false, follow: false },
};

export default async function ParentPreferencesPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/parent/preferences");
  if (session.role !== "parent") notFound();
  return (
    <PortalShell
      roleLabel="parent"
      workspaceTitle="Communication Preferences"
      schoolName={session.schoolName}
      userLabel={session.email}
      navGroups={PARENT_NAV}
      homeHref="/portal/parent"
      headerSlot={<WorkspaceSwitcher activeWorkspace="parent" role={session.role} schoolName={session.schoolName} />}
      drawerSlot={<WorkspaceSwitcher activeWorkspace="parent" role={session.role} schoolName={session.schoolName} variant="panel" />}
    >
      <ParentCommsPreferences />
    </PortalShell>
  );
}

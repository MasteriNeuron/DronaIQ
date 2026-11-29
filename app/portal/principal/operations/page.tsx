import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OpsIntelligenceDashboard } from "@/components/ops-intelligence";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Campus Operations | DronaIQ",
  description: "Campus early-warning, data health and operational review prompts.",
  robots: { index: false, follow: false },
};

/** Needs ops:read. Scanning and alert changes are offered only to roles that hold ops:scan; the API enforces the same permissions. */
export default async function PrincipalOperationsPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/principal/operations");
  return (
    <PrincipalPageShell session={session} title="Campus Operations" allowed={sessionCan(session, "ops:read")} deniedTitle="School office access required"
      deniedMessage="Campus operations needs a Principal, Super Admin, Admin Staff or Trustee account for this school.">
      <OpsIntelligenceDashboard schoolName={session.schoolName} canManage={sessionCan(session, "ops:scan")} />
    </PrincipalPageShell>
  );
}

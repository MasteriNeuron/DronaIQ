import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { SchoolBillingWorkspace } from "@/components/billing-ui/SchoolBillingWorkspace";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Plan & Billing | DronaIQ",
  description: "Manage this school's DronaIQ platform subscription.",
  robots: { index: false, follow: false },
};

export default async function PrincipalBillingPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/principal/billing");
  const allowed = sessionCan(session, "billing:read");
  return (
    <PrincipalPageShell
      session={session}
      title="Plan & Billing"
      allowed={allowed}
      deniedTitle="Billing access required"
      deniedMessage="DronaIQ subscription billing is visible only to a Principal or Super Admin for this school."
    >
      {allowed ? <SchoolBillingWorkspace canManage={sessionCan(session, "billing:manage")} /> : null}
    </PrincipalPageShell>
  );
}

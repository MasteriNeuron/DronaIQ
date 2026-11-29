import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { TransportOperationsClient } from "@/components/transport-ui/TransportOperationsClient";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Transport Operations | DronaIQ",
  description: "Manage school routes, stops, assignments, trips, boarding and notices.",
  robots: { index: false, follow: false },
};

export default async function PrincipalTransportPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/principal/transport");
  const allowed = sessionCan(session, "transport:read");
  return (
    <PrincipalPageShell
      session={session}
      title="Transport Operations"
      allowed={allowed}
      deniedTitle="School office access required"
      deniedMessage="Transport operations are available to principals and authorised school administrators."
    >
      {allowed ? (
        <TransportOperationsClient
          tenantId={session.tenantId}
          schoolName={session.schoolName}
          canManage={sessionCan(session, "transport:manage")}
        />
      ) : null}
    </PrincipalPageShell>
  );
}

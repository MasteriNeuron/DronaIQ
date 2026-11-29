import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { CommsPortalClient } from "@/components/comms-ui/CommsPortalClient";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Communications | DronaIQ",
  description: "Manage TRAI DLT SMS, WhatsApp templates, consent and school broadcasts.",
  robots: { index: false, follow: false },
};

export default async function PrincipalCommsPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/principal/comms");
  const allowed = sessionCan(session, "messaging:moderate");
  return (
    <PrincipalPageShell session={session} title="Communications" allowed={allowed}
      deniedTitle="School office access required"
      deniedMessage="Communications management is available to principals and authorised administrators.">
      {allowed ? <CommsPortalClient schoolName={session.schoolName} canManage={allowed} canConfigure={session.role === "principal" || session.role === "super_admin"} /> : null}
    </PrincipalPageShell>
  );
}

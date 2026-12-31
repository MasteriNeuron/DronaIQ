import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { DocumentsWorkspace } from "@/components/documents-ui/DocumentsWorkspace";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Documents & Certificates | DronaIQ",
  description: "Secure document vault, certificate approvals, no-dues clearance and access log.",
  robots: { index: false, follow: false },
};

export default async function PrincipalDocumentsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/principal/documents");
  const allowed = sessionCan(session, "documents:admin");
  const { tab } = await searchParams;
  return (
    <PrincipalPageShell session={session} title="Documents & Certificates" allowed={allowed}
      deniedTitle="School office access required"
      deniedMessage="The document vault and certificate desk are available to principals and authorised administrators. Families and staff see their own documents under My documents.">
      {allowed ? <DocumentsWorkspace mode="office" role={session.role} canManage canAdmin canAudit={sessionCan(session, "documents:audit")} initialTab={tab} /> : null}
    </PrincipalPageShell>
  );
}

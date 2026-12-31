import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PortalShell } from "@/components/portal/PortalShell";
import { DocumentsWorkspace } from "@/components/documents-ui/DocumentsWorkspace";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My documents | DronaIQ", robots: { index: false, follow: false } };

/** Guardians, students and staff: the documents the school has made available to them, and a way to send the office a document. */
export default async function MyDocumentsPage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/documents");
  if (["super_admin", "principal", "admin_staff"].includes(session.role)) redirect("/portal/principal/documents");
  return (
    <PortalShell roleLabel={session.role.replace(/_/g, " ")} workspaceTitle="My documents" schoolName={session.schoolName} userLabel={session.email} navGroups={[]} homeHref={`/portal/${session.role === "parent" ? "parent" : session.role === "student" ? "student" : "teacher"}`}>
      <DocumentsWorkspace mode="family" role={session.role} canManage={sessionCan(session, "documents:write")} canAdmin={false} canAudit={false} />
    </PortalShell>
  );
}

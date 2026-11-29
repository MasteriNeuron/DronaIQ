import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KnowledgeBaseAdminStudio } from "@/components/chatbot-admin";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "AI Knowledge Base | DronaIQ",
  description: "Manage the documents the school assistant is allowed to answer from.",
  robots: { index: false, follow: false },
};

/** Only the school office (chatbot:admin) reaches this page. The school name comes from the server session, never the URL. */
export default async function PrincipalKnowledgePage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/principal/knowledge");
  const allowed = sessionCan(session, "chatbot:admin");
  return (
    <PrincipalPageShell session={session} title="AI Knowledge Base" allowed={allowed} deniedTitle="School office access required"
      deniedMessage="Managing the AI knowledge base needs a Principal, Super Admin or Admin Staff account for this school.">
      <KnowledgeBaseAdminStudio schoolName={session.schoolName} canManage />
    </PrincipalPageShell>
  );
}

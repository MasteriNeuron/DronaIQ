import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { InstitutionalAIWorkspace } from "@/components/ai-workspace";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "AI Workspace | DronaIQ",
  description: "Executive briefs, AI drafts awaiting review, and AI usage governance.",
  robots: { index: false, follow: false },
};

/** Needs ai:brief (the school office). Quota and usage controls are offered only to ai:governance; the API enforces both. */
export default async function PrincipalAiWorkspacePage() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/principal/ai");
  return (
    <PrincipalPageShell session={session} title="AI Workspace" allowed={sessionCan(session, "ai:brief")} deniedTitle="School office access required"
      deniedMessage="The AI workspace needs a Principal, Super Admin or Admin Staff account for this school.">
      <InstitutionalAIWorkspace schoolName={session.schoolName} canManage={sessionCan(session, "ai:governance")} />
    </PrincipalPageShell>
  );
}

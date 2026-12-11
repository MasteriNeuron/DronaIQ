import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { AiraAdminConsole } from "@/components/aira-admin/AiraAdminConsole";
import { AIRA_CSS_VERSION } from "@/components/aira/AiraMount";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Aira school assistant | DronaIQ",
  description: "Branding, school information, notices, safety and insights for the school assistant.",
  robots: { index: false, follow: false },
};

const TABS = ["look", "info", "notices", "safety", "requests", "insights"] as const;

/** Only the school office (chatbot:admin) reaches this page. The school comes from the server session, never the URL. */
export default async function AiraAdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/principal/aira");
  const allowed = sessionCan(session, "chatbot:admin");
  const wanted = (await searchParams).tab;
  const tab = TABS.find((t) => t === wanted) ?? "look";
  return (
    <PrincipalPageShell session={session} title="Aira assistant" allowed={allowed} deniedTitle="School office access required"
      deniedMessage="Setting up the school assistant needs a Principal, Super Admin or Admin Staff account for this school.">
      <link rel="stylesheet" href={`/aira/aira.css?v=${AIRA_CSS_VERSION}`} precedence="aira" />
      <AiraAdminConsole schoolName={session.schoolName ?? "Your school"} initialTab={tab} />
    </PrincipalPageShell>
  );
}

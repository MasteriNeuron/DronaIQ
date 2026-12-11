import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { AiraAdminConsole } from "@/components/aira-admin/AiraAdminConsole";
import { AIRA_CSS_VERSION } from "@/components/aira/AiraMount";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { isEntitlementActive } from "@/lib/tenant/resolver";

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
  const office = sessionCan(session, "chatbot:admin");
  // Aira is a separately billed service: the DronaIQ team switches it on for a school.
  const ents = await supabaseTenantStore.listEntitlements(session.tenantId).catch(() => []);
  const aira = ents.find((e) => e.pluginKey === "aira_assistant");
  const subscribed = !!aira && isEntitlementActive(aira);
  const wanted = (await searchParams).tab;
  const tab = TABS.find((t) => t === wanted) ?? "look";
  return (
    <PrincipalPageShell session={session} title="Aira assistant" allowed={office && subscribed}
      deniedTitle={office ? "Aira is a separate service" : "School office access required"}
      deniedMessage={office
        ? "Aira is your school's own assistant on your website and portals: it answers parents and visitors from your school's information, notices and calendar, and you manage its answers, notices and look here. It is billed separately from your plan, by service. To switch it on for your school, contact the DronaIQ team."
        : "Setting up the school assistant needs a Principal, Super Admin or Admin Staff account for this school."}>
      <link rel="stylesheet" href={`/aira/aira.css?v=${AIRA_CSS_VERSION}`} precedence="aira" />
      <AiraAdminConsole schoolName={session.schoolName ?? "Your school"} initialTab={tab} />
    </PrincipalPageShell>
  );
}

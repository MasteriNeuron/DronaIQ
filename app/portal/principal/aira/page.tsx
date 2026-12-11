import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PrincipalPageShell } from "@/components/portal-nav/PrincipalPageShell";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { AiraAdminConsole } from "@/components/aira-admin/AiraAdminConsole";
import { AIRA_CSS_VERSION } from "@/components/aira/AiraMount";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { isEntitlementActive } from "@/lib/tenant/resolver";
import { AIRA_PRICING, rupees } from "@/lib/plans/catalog";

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
  // Aira comes with Scholar Pro and Enterprise, or as an add-on the school buys.
  const ents = await supabaseTenantStore.listEntitlements(session.tenantId).catch(() => []);
  const aira = ents.find((e) => e.pluginKey === "aira_assistant");
  const subscribed = !!aira && isEntitlementActive(aira);
  const wanted = (await searchParams).tab;
  const tab = TABS.find((t) => t === wanted) ?? "look";
  return (
    <PrincipalPageShell session={session} title="Aira assistant" allowed={office && subscribed}
      deniedTitle={office ? "Add Aira, your school assistant" : "School office access required"}
      deniedMessage={office
        ? `Aira is your school's own assistant, with its own name and face: it answers parents and visitors from your school's information, notices and calendar. It is included in Scholar Pro and Enterprise. For other plans: ${rupees(AIRA_PRICING.website)} a year on your website, or ${rupees(AIRA_PRICING.complete)} a year on your website and portals (${rupees(AIRA_PRICING.completeLarge)} above ${AIRA_PRICING.largeAbove.toLocaleString("en-IN")} students). Once you buy it, it is switched on for your school straight away. To buy it, contact the DronaIQ team.`
        : "Setting up the school assistant needs a Principal, Super Admin or Admin Staff account for this school."}>
      <link rel="stylesheet" href={`/aira/aira.css?v=${AIRA_CSS_VERSION}`} precedence="aira" />
      <AiraAdminConsole schoolName={session.schoolName ?? "Your school"} initialTab={tab} />
    </PrincipalPageShell>
  );
}

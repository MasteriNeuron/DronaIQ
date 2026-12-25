import type { Metadata } from "next";
import { GraduationCap } from "lucide-react";
import { Locked } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { loadAdmissionsDirectory } from "../../_lib/directory";
import { AdmHero } from "../../_components/AdmissionsUI";
import { AdmissionsOverviewConsole } from "../../_components/AdmissionsOverviewConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Admissions & Enquiry CRM",
  robots: { index: false, follow: false },
};

export default async function AdmissionsOverviewPage() {
  const ctx = await requireAdmin("/admin/admissions/crm", "crm.view");
  if (!ctx.active.has("admission_crm")) return <Locked plugin="admission_crm" />;
  const directory = await loadAdmissionsDirectory(ctx.tenantId);

  return (
    <>
      <AdmHero
        eyebrow={`${ctx.tenantName} · Module 2`}
        title="Admissions & enquiry CRM"
        subtitle="Track enquiries, campaign sources, application pipeline, class-wise seat availability, fees, and student onboarding handoffs."
        icon={<GraduationCap className="h-5 w-5" />}
      />
      <AdmissionsOverviewConsole directory={directory} />
    </>
  );
}

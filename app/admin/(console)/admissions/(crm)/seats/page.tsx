import type { Metadata } from "next";
import { Building2 } from "lucide-react";
import { Locked } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { loadAdmissionsDirectory } from "../../_lib/directory";
import { AdmHero } from "../../_components/AdmissionsUI";
import { SeatsOnboardingConsole } from "../../_components/SeatsOnboardingConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Seats, offers & onboarding · Admissions CRM",
  robots: { index: false, follow: false },
};

export default async function AdmissionsSeatsPage() {
  const ctx = await requireAdmin("/admin/admissions/seats", "crm.view");
  if (!ctx.active.has("admission_crm")) return <Locked plugin="admission_crm" />;
  const directory = await loadAdmissionsDirectory(ctx.tenantId);

  return (
    <>
      <AdmHero
        eyebrow={`${ctx.tenantName} · Module 2`}
        title="Seats, offers & student onboarding"
        subtitle="Manage class-wise seat capacity, track offer letters and confirmations, monitor SIS onboarding handoffs, and configure admissions settings."
        icon={<Building2 className="h-5 w-5" />}
      />
      <SeatsOnboardingConsole role={ctx.role} directory={directory} />
    </>
  );
}

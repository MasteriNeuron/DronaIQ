import type { Metadata } from "next";
import { FileText } from "lucide-react";
import { Locked } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { loadAdmissionsDirectory } from "../../_lib/directory";
import { AdmHero } from "../../_components/AdmissionsUI";
import { ApplicationsConsole } from "../../_components/ApplicationsConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Applications & documents · Admissions CRM",
  robots: { index: false, follow: false },
};

export default async function AdmissionsApplicationsPage() {
  const ctx = await requireAdmin("/admin/admissions/applications", "crm.view");
  if (!ctx.active.has("admission_crm")) return <Locked plugin="admission_crm" />;
  const directory = await loadAdmissionsDirectory(ctx.tenantId);

  return (
    <>
      <AdmHero
        eyebrow={`${ctx.tenantName} · Module 2`}
        title="Online applications, documents & approvals"
        subtitle="Review applications, verify mandatory documents, issue secure family links, run maker-checker approvals, and manage versioned application forms."
        icon={<FileText className="h-5 w-5" />}
      />
      <ApplicationsConsole role={ctx.role} tenantSlug={ctx.tenantSlug} directory={directory} />
    </>
  );
}

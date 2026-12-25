import type { Metadata } from "next";
import { Inbox } from "lucide-react";
import { Locked } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { loadAdmissionsDirectory } from "../../_lib/directory";
import { AdmHero } from "../../_components/AdmissionsUI";
import { LeadsConsole } from "../../_components/LeadsConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Enquiries & leads · Admissions CRM",
  robots: { index: false, follow: false },
};

export default async function AdmissionsLeadsPage() {
  const ctx = await requireAdmin("/admin/admissions/leads", "crm.view");
  if (!ctx.active.has("admission_crm")) return <Locked plugin="admission_crm" />;
  const directory = await loadAdmissionsDirectory(ctx.tenantId);

  return (
    <>
      <AdmHero
        eyebrow={`${ctx.tenantName} · Module 2`}
        title="Enquiry inbox & lead pipeline"
        subtitle="Capture enquiries, assign counsellors, log calls, manage follow-up tasks, resolve duplicates, and convert leads into applications."
        icon={<Inbox className="h-5 w-5" />}
      />
      <LeadsConsole role={ctx.role} directory={directory} />
    </>
  );
}

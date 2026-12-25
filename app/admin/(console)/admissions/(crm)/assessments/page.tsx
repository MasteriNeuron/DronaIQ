import type { Metadata } from "next";
import { Award } from "lucide-react";
import { Locked } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { loadAdmissionsDirectory } from "../../_lib/directory";
import { AdmHero } from "../../_components/AdmissionsUI";
import { AssessmentsConsole } from "../../_components/AssessmentsConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Assessments & merit · Admissions CRM",
  robots: { index: false, follow: false },
};

export default async function AdmissionsAssessmentsPage() {
  const ctx = await requireAdmin("/admin/admissions/assessments", "crm.view");
  if (!ctx.active.has("admission_crm")) return <Locked plugin="admission_crm" />;
  const directory = await loadAdmissionsDirectory(ctx.tenantId);

  return (
    <>
      <AdmHero
        eyebrow={`${ctx.tenantName} · Module 2`}
        title="Assessments, interviews & merit ranking"
        subtitle="Configure entrance tests and interviews, book applicants, record immutable scorecards, and publish ranked merit lists."
        icon={<Award className="h-5 w-5" />}
      />
      <AssessmentsConsole role={ctx.role} directory={directory} />
    </>
  );
}

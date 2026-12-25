import type { Metadata } from "next";
import { Locked } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { ComplianceDashboardClient } from "../../_components/ComplianceDashboardClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Accreditation & Compliance",
  robots: { index: false, follow: false },
};

export default async function CompliancePage() {
  const ctx = await requireAdmin("/admin/compliance/accreditation", "cbse.view");
  const hasCbse = ctx.active.has("cbse_disclosure");
  const hasDpdp = ctx.active.has("dpdp_vault");
  if (!hasCbse && !hasDpdp) return <Locked plugin="cbse_disclosure" />;

  return <ComplianceDashboardClient />;
}

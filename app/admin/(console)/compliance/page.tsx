import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { ComplianceDashboardClient } from "./_components/ComplianceDashboardClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Accreditation & Compliance",
  robots: { index: false, follow: false },
};

export default async function CompliancePage() {
  // Like every duty-gated module, the door is "signed-in staff"; the compliance duty (checked by the API) decides what they can do.
  await requireAdmin("/admin/compliance");
  return <ComplianceDashboardClient />;
}

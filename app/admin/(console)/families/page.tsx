import type { Metadata } from "next";
import { LayoutDashboard } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { FamilyHero } from "./_components/FamilyUI";
import { FamilyOverviewConsole } from "./_components/FamilyOverviewConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Parent & Guardian Management · School admin",
  robots: { index: false, follow: false },
};

export default async function FamiliesOverviewPage() {
  const ctx = await requireAdmin("/admin/families", "people.view");
  return (
    <>
      <FamilyHero
        eyebrow={`${ctx.tenantName} · Module 4`}
        title="Family & guardian overview"
        subtitle="Verified parent relationships, custody safeguards, consent coverage, pickup readiness, and deterministic family insights."
        icon={<LayoutDashboard className="h-5 w-5" />}
      />
      <FamilyOverviewConsole role={ctx.role} />
    </>
  );
}

import type { Metadata } from "next";
import { BarChart3 } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { AnalyticsConsole } from "../../_components/AnalyticsConsole";
import { StudioHero } from "../../_components/StudioUI";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Website analytics · Website · School admin", robots: { index: false, follow: false } };

export default async function WebsiteAnalyticsPage() {
  const ctx = await requireAdmin("/admin/website/analytics", "website.manage");
  return (
    <>
      <StudioHero
        title="Privacy-safe analytics"
        subtitle={`${ctx.tenantName} · cookieless daily traffic, referrers, campaigns and retention settings`}
        icon={<BarChart3 className="h-5 w-5" />}
      />
      <AnalyticsConsole role={ctx.role} />
    </>
  );
}

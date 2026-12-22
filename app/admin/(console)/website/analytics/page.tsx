import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { AnalyticsConsole } from "../_components/AnalyticsConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Website analytics · Website · School admin", robots: { index: false, follow: false } };

export default async function WebsiteAnalyticsPage() {
  const ctx = await requireAdmin("/admin/website/analytics", "website.manage");
  return (
    <>
      <PageHeader
        title="Privacy-safe analytics"
        subtitle={`${ctx.tenantName} · cookieless daily traffic, referrers, campaigns and retention settings`}
      />
      <AnalyticsConsole role={ctx.role} />
    </>
  );
}

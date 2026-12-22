import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { FormsConsole } from "../_components/FormsConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Forms & enquiries · Website · School admin", robots: { index: false, follow: false } };

export default async function WebsiteFormsPage() {
  const ctx = await requireAdmin("/admin/website/forms", "website.manage");
  return (
    <>
      <PageHeader
        title="Forms, campaigns & enquiries"
        subtitle={`${ctx.tenantName} · versioned admission forms, UTM campaigns, attribution reports and CRM hand-off health`}
      />
      <FormsConsole tenantSlug={ctx.tenantSlug} role={ctx.role} />
    </>
  );
}

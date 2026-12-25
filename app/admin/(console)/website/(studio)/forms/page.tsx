import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { FormsConsole } from "../../_components/FormsConsole";
import { StudioHero } from "../../_components/StudioUI";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Forms & enquiries · Website · School admin",
  robots: { index: false, follow: false },
};

export default async function WebsiteFormsPage() {
  const ctx = await requireAdmin("/admin/website/forms", "website.manage");
  return (
    <>
      <StudioHero
        eyebrow={`${ctx.tenantName} · Website Studio`}
        title="Forms, campaigns & enquiries"
        subtitle="Manage versioned admission forms, UTM attribution campaigns, and Admissions CRM hand-off health."
        icon={<ClipboardList className="h-5 w-5" />}
      />
      <FormsConsole tenantSlug={ctx.tenantSlug} role={ctx.role} />
    </>
  );
}

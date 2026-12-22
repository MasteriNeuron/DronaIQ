import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { AssetsConsole } from "../_components/AssetsConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assets & cutover · Website · School admin", robots: { index: false, follow: false } };

export default async function WebsiteAssetsPage() {
  const ctx = await requireAdmin("/admin/website/assets", "website.manage");
  return (
    <>
      <PageHeader
        title="Website assets & legacy cutover"
        subtitle={`${ctx.tenantName} · private-first media registry, principal publication approval and legacy public-file cutover`}
      />
      <AssetsConsole role={ctx.role} />
    </>
  );
}

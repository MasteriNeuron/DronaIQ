import type { Metadata } from "next";
import { Images } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { AssetsConsole } from "../../_components/AssetsConsole";
import { StudioHero } from "../../_components/StudioUI";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Assets & cutover · Website · School admin",
  robots: { index: false, follow: false },
};

export default async function WebsiteAssetsPage() {
  const ctx = await requireAdmin("/admin/website/assets", "website.manage");
  return (
    <>
      <StudioHero
        eyebrow={`${ctx.tenantName} · Website Studio`}
        title="Website assets & legacy cutover"
        subtitle="Private-first media registry with server-side signature verification, Principal approval, and legacy public-file cutover."
        icon={<Images className="h-5 w-5" />}
      />
      <AssetsConsole role={ctx.role} />
    </>
  );
}

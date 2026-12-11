import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isLayoutId, isPaletteId, LAYOUTS } from "@/lib/site/design";
import { SECTION_KEYS } from "@/lib/site/sections/catalog";
import { DesignForm } from "./DesignForm";

export const metadata: Metadata = { title: "Website design · School admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function WebsiteDesignPage() {
  const ctx = await requireAdmin("/admin/website/design", "website.manage");
  const { data } = await createAdminClient().from("tenants").select("brand_config").eq("id", ctx.tenantId).maybeSingle();
  const d = ((data as { brand_config?: { design?: Record<string, unknown> } | null } | null)?.brand_config?.design ?? {});
  const layout = isLayoutId(d.layout) ? d.layout : LAYOUTS[0]!.id;
  const palette = isPaletteId(d.palette) ? d.palette : LAYOUTS.find((l) => l.id === layout)!.palettes[0]![0];
  const saved = Object.fromEntries(SECTION_KEYS.map((k) => [k, String(d[k === "btn" ? "button" : k] ?? "")]));
  return (
    <>
      <PageHeader title="Website design" subtitle={`${ctx.tenantName} · how your public website looks`} />
      <Card title="Layout, colours, nav bar, buttons and sections">
        <p className="mb-4 text-sm text-adm-mute">Changes show on your website as soon as you save. Sections appear only where your website has content for them.{" "}
          <a className="font-medium text-adm-navy underline" href={`/s/${encodeURIComponent(ctx.tenantSlug)}`} target="_blank" rel="noopener">View your website</a></p>
        <DesignForm initial={{ layout, palette, ...saved }} />
      </Card>
    </>
  );
}

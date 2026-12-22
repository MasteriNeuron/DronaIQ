import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { DomainsConsole } from "../_components/DomainsConsole";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Custom domains · Website · School admin", robots: { index: false, follow: false } };

export default async function WebsiteDomainsPage() {
  const ctx = await requireAdmin("/admin/website/domains", "website.manage");
  return (
    <>
      <PageHeader
        title="Custom domains"
        subtitle={`${ctx.tenantName} · connect, verify DNS ownership, monitor TLS certificates and manage your primary web address`}
      >
        <a
          href={`/s/${encodeURIComponent(ctx.tenantSlug)}`}
          target="_blank"
          rel="noopener"
          className="text-sm font-semibold text-adm-navy underline underline-offset-4"
        >
          Open platform address
        </a>
      </PageHeader>
      <DomainsConsole tenantSlug={ctx.tenantSlug} role={ctx.role} />
    </>
  );
}

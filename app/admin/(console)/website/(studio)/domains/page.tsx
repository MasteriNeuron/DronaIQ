import type { Metadata } from "next";
import { ExternalLink, Globe } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { DomainsConsole } from "../../_components/DomainsConsole";
import { StudioHero } from "../../_components/StudioUI";
import { m1BtnGhost } from "../../_components/studioStyles";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Custom domains · Website · School admin", robots: { index: false, follow: false } };

export default async function WebsiteDomainsPage() {
  const ctx = await requireAdmin("/admin/website/domains", "website.manage");
  return (
    <>
      <StudioHero
        title="Custom domains"
        subtitle={`${ctx.tenantName} · connect school domains, verify DNS TXT ownership, monitor TLS certificates and manage your primary address`}
        icon={<Globe className="h-5 w-5" />}
        actions={
          <a
            href={`/s/${encodeURIComponent(ctx.tenantSlug)}`}
            target="_blank"
            rel="noopener"
            className={m1BtnGhost}
          >
            <span>Open platform address</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        }
      />
      <DomainsConsole tenantSlug={ctx.tenantSlug} role={ctx.role} />
    </>
  );
}

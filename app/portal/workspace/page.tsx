import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerPortalPrincipal } from "@/lib/portal/serverSession";
import { allows } from "@/lib/authz/engine";
import { portalsFor } from "@/lib/portals/families";
import { KIND, REQUEST_KINDS } from "@/lib/modules/workflows/kinds";
import { loadRaiseOptions } from "@/lib/modules/workflows/options";
import { createAdminClient } from "@/lib/supabase/admin";
import { Card } from "@/components/admin/ui";
import { PortalFamilyShell } from "@/components/workflows/PortalFamilyShell";
import { ApprovalsPanel } from "@/components/workflows/ApprovalsPanel";
import { RaiseRequestForm } from "@/components/workflows/RaiseRequestForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your workspace", robots: { index: false, follow: false } };

/** One place for everything a person's roles open in this school, and every request they raise or decide. */
export default async function WorkspacePage() {
  const got = await getServerPortalPrincipal();
  if (!got) redirect(`/login?next=${encodeURIComponent("/portal/workspace")}`);
  const { session, principal: p } = got;
  const portals = portalsFor(p);
  const raisable = REQUEST_KINDS.filter((k) => k !== "access_grant" && allows(p, KIND[k].raise));
  const canDecide = REQUEST_KINDS.some((k) => allows(p, KIND[k].decide));
  const options = raisable.length ? await loadRaiseOptions(createAdminClient(), session.tenantId, raisable) : null;
  return (
    <PortalFamilyShell school={session.schoolName} title="Your workspace" subtitle="Every portal your roles open, in one place" roles={p.sources.map((s) => ({ label: s.label, kind: s.kind }))} portals={portals} current="approvals">
      <Card title="Your portals">
        {portals.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {portals.map((x) => (
              <li key={x.key}><a href={x.href} className="block rounded-xl border border-adm-line bg-white p-4 hover:border-adm-gold focus-visible:outline-2"><span className="font-medium text-adm-ink">{x.label}</span><span className="mt-1 block text-sm text-adm-mute">{x.blurb}</span></a></li>
            ))}
          </ul>
        ) : <p className="text-sm text-adm-mute">Your role has no portals yet. Ask your principal.</p>}
      </Card>
      {options ? <RaiseRequestForm tenantId={session.tenantId} kinds={raisable} options={options} /> : null}
      {allows(p, "workflows:request") ? <ApprovalsPanel tenantId={session.tenantId} canDecide={canDecide} /> : null}
    </PortalFamilyShell>
  );
}

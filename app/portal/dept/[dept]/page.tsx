import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getServerPortalPrincipal } from "@/lib/portal/serverSession";
import { allows } from "@/lib/authz/engine";
import { DEPARTMENTS, portalsFor, resolveDepartment } from "@/lib/portals/families";
import { KIND, isRequestKind } from "@/lib/modules/workflows/kinds";
import { loadRaiseOptions } from "@/lib/modules/workflows/options";
import { createAdminClient } from "@/lib/supabase/admin";
import { Card } from "@/components/admin/ui";
import { PortalFamilyShell } from "@/components/workflows/PortalFamilyShell";
import { ApprovalsPanel } from "@/components/workflows/ApprovalsPanel";
import { RaiseRequestForm } from "@/components/workflows/RaiseRequestForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Department", robots: { index: false, follow: false } };

/**
 * Any department portal (examinations, admissions, finance, HR, library, transport, reception, medical): one page,
 * resolved for the person from their permissions and scopes. Someone outside the department gets a 404.
 */
export default async function DepartmentPortal({ params }: { params: Promise<{ dept: string }> }) {
  const { dept } = await params;
  if (!DEPARTMENTS.some((d) => d.key === dept)) notFound();
  const got = await getServerPortalPrincipal();
  if (!got) redirect(`/login?next=${encodeURIComponent(`/portal/dept/${dept}`)}`);
  const { session, principal: p } = got;
  const d = resolveDepartment(p, dept);
  if (!d) notFound();
  const raisable = d.canRaise.filter(isRequestKind).filter((k) => k !== "access_grant");
  const options = raisable.length ? await loadRaiseOptions(createAdminClient(), session.tenantId, raisable) : null;
  const requestKinds = [...d.canRaise, ...d.canDecide].filter(isRequestKind);
  const otherKinds = [...new Set([...d.canRaise, ...d.canDecide])].filter((k) => !isRequestKind(k));
  return (
    <PortalFamilyShell school={session.schoolName} title={d.label} subtitle={d.blurb} roles={p.sources.map((s) => ({ label: s.label, kind: s.kind }))} portals={portalsFor(p)} current={`dept:${d.key}`}>
      {d.modules.length ? (
        <Card title="Tools">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {d.modules.map((m) => <li key={m.key}><a href={m.href} className="block rounded-xl border border-adm-line bg-white p-4 hover:border-adm-gold"><span className="font-medium">{m.label}</span><span className="mt-1 block text-sm text-adm-mute">{m.blurb}</span></a></li>)}
          </ul>
        </Card>
      ) : null}
      {otherKinds.length ? (
        <Card title="Also handled here">
          <ul className="grid gap-1 text-sm">{otherKinds.map((k) => <li key={k}><span className="font-medium">{KIND[k].label}:</span> <span className="text-adm-mute">{KIND[k].note}</span></li>)}</ul>
        </Card>
      ) : null}
      {options ? <RaiseRequestForm tenantId={session.tenantId} kinds={raisable} options={options} /> : null}
      {requestKinds.length && allows(p, "workflows:request") ? <ApprovalsPanel tenantId={session.tenantId} kinds={requestKinds} canDecide={d.canDecide.some(isRequestKind)} /> : null}
      {!d.modules.length && !requestKinds.length && !otherKinds.length ? <Card><p className="text-sm text-adm-mute">This department&apos;s screens are not built yet. Its people, roles and access are already set up, so they will see them here as soon as they are.</p></Card> : null}
    </PortalFamilyShell>
  );
}

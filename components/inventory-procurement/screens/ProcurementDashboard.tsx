"use client";

import Link from "next/link";
import { AlertTriangle, ClipboardCheck, FileText, PackageCheck, ReceiptIndianRupee, ShoppingCart } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { StatCard } from "@/components/portal/StatCard";
import { formatInrCompactFromPaise, formatInrFromPaise } from "@/lib/portal/format";
import { PROCUREMENT_FLOW } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { DataTable, EmptyNote, Panel, Status, useResource, day } from "../kit";
import { hrefFor } from "../nav";

export function ProcurementDashboard() {
  const r = useResource(async (signal) => {
    const o = { signal };
    const [summary, indents, orders, invoices] = await Promise.all([api.procurement.summary(o), api.procurement.indents({ status: "pending_approval", limit: 5 }, o), api.procurement.orders({ status: "pending_approval", limit: 5 }, o), api.procurement.invoices({ match_status: "discrepancy", limit: 5 }, o)]);
    return { s: summary, indents: indents.items, orders: orders.items, invoices: invoices.items };
  }, []);
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  const d = r.data, s = d?.s;
  const steps: Array<{ label: string; href: string; n: number | null; hint: string }> = [
    { label: PROCUREMENT_FLOW[0], href: hrefFor("procurement", "indents"), n: s?.indents_pending ?? null, hint: "to approve" },
    { label: PROCUREMENT_FLOW[1], href: hrefFor("procurement", "quotations"), n: s?.exceptions_pending ?? null, hint: "exceptions" },
    { label: PROCUREMENT_FLOW[2], href: hrefFor("procurement", "orders"), n: s?.pos_pending ?? null, hint: "to approve" },
    { label: PROCUREMENT_FLOW[3], href: hrefFor("procurement", "receipts"), n: s?.pos_open ?? null, hint: "open orders" },
    { label: PROCUREMENT_FLOW[4], href: hrefFor("procurement", "invoices"), n: s?.invoices_unmatched ?? null, hint: "to match" },
    { label: PROCUREMENT_FLOW[5], href: hrefFor("procurement", "invoices"), n: s?.invoices_unpaid ?? null, hint: "unpaid" },
    { label: PROCUREMENT_FLOW[6], href: "/portal/principal/assets/capitalize", n: s?.grn_lines_to_capitalize ?? null, hint: "to register" },
  ];
  return (
    <>
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Indents to approve" value={s ? String(s.indents_pending) : null} loading={!s} icon={<FileText className="h-4 w-4" />} accent={s && s.indents_pending > 0 ? "amber" : "green"} />
        <StatCard label="Orders to approve" value={s ? String(s.pos_pending) : null} loading={!s} icon={<ShoppingCart className="h-4 w-4" />} accent={s && s.pos_pending > 0 ? "amber" : "green"} />
        <StatCard label="Open orders" value={s ? String(s.pos_open) : null} loading={!s} icon={<PackageCheck className="h-4 w-4" />} accent="navy" subtitle={s ? `${formatInrCompactFromPaise(s.pos_open_value_paise)} still to receive` : undefined} valueTitle={s ? formatInrFromPaise(s.pos_open_value_paise) : undefined} />
        <StatCard label="Invoices to settle" value={s ? String(s.invoices_unmatched + s.invoices_unpaid) : null} loading={!s} icon={<ReceiptIndianRupee className="h-4 w-4" />} accent={s && s.invoices_unmatched > 0 ? "red" : "teal"} subtitle={s ? `${s.invoices_unmatched} to match, ${s.invoices_unpaid} unpaid` : undefined} />
      </div>

      <Panel title="From request to asset" description="Where purchases are right now. Each step opens its screen.">
        <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
          {steps.map((st, i) => (
            <li key={st.label}>
              <Link href={st.href} className="block h-full rounded-lg border border-[#E2E8F0] bg-white p-3 transition hover:border-[#167C80]">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Step {i + 1}</span>
                <span className="mt-0.5 block text-sm font-semibold text-[#14283F]">{st.label}</span>
                <span className={`mt-1 block text-xs ${st.n ? "font-semibold text-[#b45309]" : "text-[#64748B]"}`}>{st.n === null ? "…" : `${st.n} ${st.hint}`}</span>
              </Link>
            </li>
          ))}
        </ol>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Indents waiting for a principal" action={<Link href={hrefFor("procurement", "indents")} className="text-xs font-medium text-[#167C80] hover:underline">Open</Link>}>
          <DataTable caption="Indents waiting" loading={r.loading} rows={d?.indents ?? []} rowKey={(i) => i.id} empty={<EmptyNote>No indent is waiting.</EmptyNote>}
            columns={[{ key: "n", header: "Indent", render: (i) => i.indent_no }, { key: "d", header: "Department", render: (i) => i.department_name }, { key: "t", header: "Estimate", align: "right", render: (i) => formatInrFromPaise(i.estimated_total_paise) }, { key: "w", header: "Raised", hideOnMobile: true, render: (i) => day(i.created_at) }]} />
        </Panel>
        <Panel title="Orders waiting for a principal" action={<Link href={hrefFor("procurement", "orders")} className="text-xs font-medium text-[#167C80] hover:underline">Open</Link>}>
          <DataTable caption="Orders waiting" loading={r.loading} rows={d?.orders ?? []} rowKey={(o) => o.id} empty={<EmptyNote>No order is waiting.</EmptyNote>}
            columns={[{ key: "n", header: "Order", render: (o) => o.po_no }, { key: "v", header: "Vendor", render: (o) => o.vendor_name }, { key: "t", header: "Total", align: "right", render: (o) => formatInrFromPaise(o.total_paise) }, { key: "s", header: "Status", render: (o) => <Status value={o.status} /> }]} />
        </Panel>
      </div>

      <Panel title="Invoices with a mismatch" description="The invoice disagrees with the order or with what was accepted. Resolve or override with a written reason." action={<Link href={hrefFor("procurement", "invoices")} className="text-xs font-medium text-[#167C80] hover:underline">Open</Link>}>
        <DataTable caption="Invoices with mismatch" loading={r.loading} rows={d?.invoices ?? []} rowKey={(i) => i.id} empty={<EmptyNote><span className="inline-flex items-center gap-1.5"><ClipboardCheck className="h-4 w-4" aria-hidden="true" />No invoice is in dispute.</span></EmptyNote>}
          columns={[{ key: "n", header: "Invoice", render: (i) => i.invoice_no }, { key: "v", header: "Vendor", render: (i) => i.vendor_name }, { key: "t", header: "Total", align: "right", render: (i) => formatInrFromPaise(i.total_paise) }, { key: "m", header: "Match", render: (i) => <span className="inline-flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5 text-[#DC2626]" aria-hidden="true" /><Status value={i.match_status} /></span> }]} />
      </Panel>
    </>
  );
}

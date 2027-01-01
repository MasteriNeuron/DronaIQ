import type { Metadata } from "next";
import { getAdminData } from "@/core/wiring";
import { ActionForm } from "@/components/admin/ActionForm";
import { FilterTabs } from "@/components/admin/FilterTabs";
import { InvoiceActions } from "@/components/admin/InvoiceActions";
import { Badge, Card, Empty, Locked, PageHeader, Stat, Table, Td, btnGold } from "@/components/admin/ui";
import { formatDate, formatRupees, istToday } from "@/lib/admin/format";
import { isRecent } from "@/lib/admin/time";
import { can } from "@/lib/admin/roles";
import { requireAdmin } from "@/lib/admin/server";
import { retryTallyAction } from "../actions";
import { classText } from "@/lib/text/classLabel";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Fee Recovery", robots: { index: false, follow: false } };
const FILTERS = ["all", "overdue", "partial", "promised"] as const;
const rupeesInput = (paise: number) => (paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));

export default async function FeesPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const ctx = await requireAdmin("/admin/fees", "fees.view");
  if (!ctx.active.has("fee_recovery")) return <Locked plugin="fee_recovery" />;
  const sp = await searchParams;
  const filter = (FILTERS as readonly string[]).includes(sp.filter ?? "") ? (sp.filter as string) : "all";
  const data = getAdminData(ctx.tenantId);
  const [fees, tally] = await Promise.all([data.fees(filter, istToday()), ctx.active.has("tally_connector") ? data.tally() : Promise.resolve(null)]);
  const canWrite = can(ctx.role, "fees.write");
  const online = !!tally?.connectors.some((c) => c.status === "active" && isRecent(c.last_seen_at, 15));

  return (
    <>
      <PageHeader title="Fee recovery" subtitle="Collect, reconcile and keep TallyPrime in sync" />
      <div className="mb-4 grid grid-cols-2 gap-4 rounded-xl border border-adm-line bg-white p-4 sm:grid-cols-4">
        <Stat label="Outstanding" value={formatRupees(fees.totals.open_paise)} hint={`${fees.totals.open_count} invoices`} />
        <Stat label="Overdue" value={formatRupees(fees.totals.overdue_paise)} hint={`${fees.totals.overdue_count} invoices`} tone={Number(fees.totals.overdue_count) > 0 ? "bad" : "ok"} />
        <div className="col-span-2 sm:col-span-2"><div className="text-xs font-medium uppercase tracking-wide text-adm-mute">Latest receipts</div>
          <ul className="mt-1 space-y-0.5 text-sm">{fees.recent_payments.slice(0, 3).map((p) => <li key={p.id} className="flex justify-between gap-2"><span className="truncate">{p.student_name}</span><span className="tabular-nums text-emerald-700">{formatRupees(p.amount_paise)}</span></li>)}{fees.recent_payments.length === 0 ? <li className="text-adm-mute">No payments yet</li> : null}</ul></div>
      </div>

      <Card title="Invoices" action={<FilterTabs param="filter" current={filter} options={[{ value: "all", label: "All dues" }, { value: "overdue", label: "Overdue" }, { value: "partial", label: "Part-paid" }, { value: "promised", label: "Promised" }]} />}>
        {fees.invoices.length === 0 ? <Empty>No invoices match this filter.</Empty> : (
          <Table head={["Student", "Invoice", "Due", "Balance", "Status", ""]}>
            {fees.invoices.map((i) => (
              <tr key={i.id}>
                <Td><div className="font-medium">{i.student_name}</div><div className="text-xs text-adm-mute">{classText(i.class_label)}{i.section ? `-${i.section}` : ""}</div></Td>
                <Td><div>{i.invoice_no}</div><div className="text-xs text-adm-mute">{i.period_label}</div></Td>
                <Td>{formatDate(i.due_date)}</Td>
                <Td className="tabular-nums font-medium">{formatRupees(i.balance_paise)}</Td>
                <Td>{Number(i.days_overdue) > 0 ? <Badge tone={Number(i.days_overdue) > 30 ? "bad" : "warn"}>{i.days_overdue}d overdue</Badge> : <Badge>Upcoming</Badge>}{i.status === "partial" ? <> <Badge tone="gold">Part-paid</Badge></> : null}{i.promise_date ? <div className="mt-1 text-xs text-adm-mute">Promised {formatDate(i.promise_date)}</div> : null}</Td>
                <Td><InvoiceActions canWrite={canWrite} studentId={i.student_id} studentName={i.student_name} invoiceId={i.id} balanceRupees={rupeesInput(Number(i.balance_paise))} /></Td>
              </tr>
            ))}
          </Table>
        )}
        {fees.invoices.length >= 100 ? <p className="mt-2 text-xs text-adm-mute">Showing the first 100. Narrow with a filter.</p> : null}
      </Card>

      <div id="tally" className="mt-4">
        <Card title="TallyPrime sync" action={tally && canWrite && Number(tally.counts.dead) > 0 ? (
          <ActionForm action={retryTallyAction} submitLabel="Retry failed vouchers" buttonClassName={btnGold} className="flex items-center gap-2"><></></ActionForm>
        ) : null}>
          {!ctx.active.has("tally_connector") ? <Empty>The TallyPrime connector is available in the Marketplace. Every receipt would sync to Tally automatically.</Empty>
            : !tally ? <Empty>The TallyPrime connector is not available right now.</Empty> : (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label="Queued" value={Number(tally.counts.pending) + Number(tally.counts.leased)} />
                <Stat label="Synced" value={Number(tally.counts.done)} tone="ok" />
                <Stat label="Dead-letter" value={Number(tally.counts.dead)} tone={Number(tally.counts.dead) > 0 ? "bad" : "ok"} hint="failed 5 times" />
                <Stat label="Agent" value={online ? "Online" : "Offline"} tone={online ? "ok" : "warn"} hint="Tally must be open" />
              </div>
              {tally.items.length > 0 ? (
                <div className="mt-4"><Table head={["#", "Status", "Attempts", "Last error", "Created"]}>
                  {tally.items.map((t) => <tr key={t.id}><Td className="tabular-nums">{t.seq}</Td><Td><Badge tone={t.status === "done" ? "ok" : t.status === "dead" ? "bad" : "warn"}>{t.status === "dead" ? "dead-letter" : t.status}</Badge></Td><Td>{t.attempts}</Td><Td className="max-w-xs truncate text-xs text-adm-mute">{t.last_error ?? "–"}</Td><Td>{formatDate(t.created_at)}</Td></tr>)}
                </Table></div>
              ) : <div className="mt-4"><Empty>No vouchers yet. Receipts appear here the moment a payment is recorded.</Empty></div>}
            </>
          )}
        </Card>
      </div>
    </>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import { BellRing } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { rupees } from "@/lib/modules/library/ui-logic";
import { api } from "../api";
import { hrefFor } from "../nav";
import { Banner, Btn, DataTable, EmptyNote, Panel, ScreenHeader, useAction, useNotice, useResource } from "@/components/inventory-procurement/kit";
import { CampusFilter, Stat, useCampuses } from "../shared";
import type { Caps } from "../types";

export function LibraryDashboard({ caps }: { caps: Caps }) {
  const campuses = useCampuses();
  const [campus, setCampus] = useState("");
  const r = useResource((signal) => api.dashboard(campus || undefined, { signal }), [campus]);
  const run = useAction(); const notice = useNotice();
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  const d = r.data;
  const copies = d?.copies ?? {};
  const totalCopies = Object.values(copies).reduce((s, n) => s + Number(n), 0);
  async function notices() {
    const res = await run.run(() => api.runNotices());
    if (res) { notice.say("Today's overdue, due-soon and licence notices were queued for delivery, and expired reservations were released."); r.reload(); }
  }
  return (
    <>
      <ScreenHeader title="Library today" description="Counts are for the campuses you work at. Open any card's section to act on it."
        actions={<>
          <CampusFilter campuses={campuses} value={campus} onChange={setCampus} />
          {caps.approve ? <Btn variant="secondary" busy={run.busy} onClick={() => void notices()}><BellRing className="h-4 w-4" aria-hidden="true" />Send today&apos;s notices</Btn> : null}
        </>} />
      {notice.node}{run.error ? <Banner tone="error">{run.error}</Banner> : null}
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      {!d ? <p className="text-sm text-[#64748B]" role="status">Loading…</p> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Titles" value={d.titles} hint={`${totalCopies} copies`} />
            <Stat label="On loan" value={d.active_loans} hint={`${d.issued_today} issued · ${d.returned_today} returned today`} />
            <Stat label="Overdue" value={d.overdue_loans} tone={d.overdue_loans ? "bad" : "good"} hint={d.overdue_loans ? "Send a reminder or follow up" : "Nothing overdue"} />
            <Stat label="Fines pending" value={rupees(d.fines_pending_paise)} tone={d.fines_pending_count ? "warn" : "neutral"} hint={`${d.fines_pending_count} loan${d.fines_pending_count === 1 ? "" : "s"}`} />
            <Stat label="Reservations waiting" value={d.reservations_queued} hint={`${d.reservations_ready} ready to collect`} />
            <Stat label="Disputes open" value={d.disputes_open} tone={d.disputes_open ? "warn" : "neutral"} />
            <Stat label="Orders in progress" value={d.acquisitions_open} hint={`${d.low_stock_titles} title${d.low_stock_titles === 1 ? "" : "s"} below minimum stock`} />
            <Stat label="Stock to check" value={d.discrepancies_open} tone={d.discrepancies_open ? "warn" : "neutral"} hint="Counts that did not match" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="What needs attention">
              <ul className="space-y-2 text-sm">
                {[
                  { n: d.overdue_loans, text: "loans are past their due date", href: hrefFor("circulation"), cta: "See overdue" },
                  { n: d.reservations_ready, text: "reserved books are waiting to be collected", href: hrefFor("reservations"), cta: "See reservations" },
                  { n: d.disputes_open, text: "fine disputes need a decision", href: hrefFor("fines"), cta: "Review" },
                  { n: d.collections_open, text: "fines are with fee collection", href: hrefFor("fines"), cta: "Follow up" },
                  { n: d.acquisitions_open, text: "purchase requests are open", href: hrefFor("acquisitions"), cta: "Open" },
                  { n: d.discrepancies_open, text: "stock counts do not match", href: hrefFor("audit"), cta: "Check" },
                ].filter((x) => x.n > 0).map((x) => (
                  <li key={x.text} className="flex items-center justify-between gap-3"><span><span className="font-semibold tabular-nums">{x.n}</span> {x.text}</span><Link className="text-[#167C80] hover:underline" href={x.href}>{x.cta}</Link></li>
                ))}
              </ul>
              {d.overdue_loans + d.reservations_ready + d.disputes_open + d.collections_open + d.acquisitions_open + d.discrepancies_open === 0 ? <EmptyNote>Nothing is waiting on the library.</EmptyNote> : null}
            </Panel>
            <Panel title="Copies by status" description="Every physical copy, by where it is now.">
              {Object.keys(copies).length === 0 ? <EmptyNote>No copies are catalogued yet.</EmptyNote> : (
                <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm">{Object.entries(copies).map(([k, n]) => <div key={k} className="flex justify-between gap-3"><dt className="capitalize text-[#64748B]">{k.replace(/_/g, " ")}</dt><dd className="font-medium tabular-nums">{n}</dd></div>)}</dl>
              )}
            </Panel>
          </div>
          {d.by_campus.length > 1 ? (
            <Panel title="By campus">
              <DataTable caption="Library by campus" rows={d.by_campus} rowKey={(c) => c.campus_id} empty={null}
                columns={[{ key: "n", header: "Campus", render: (c) => c.name }, { key: "t", header: "Titles", align: "right", render: (c) => c.titles }, { key: "c", header: "Copies", align: "right", render: (c) => c.copies },
                  { key: "l", header: "On loan", align: "right", render: (c) => c.active_loans }, { key: "o", header: "Overdue", align: "right", render: (c) => c.overdue_loans }, { key: "f", header: "Fines pending", align: "right", render: (c) => rupees(c.fines_pending_paise) }]} />
            </Panel>
          ) : null}
        </>
      )}
    </>
  );
}

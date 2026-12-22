"use client";

import { useEffect, useState } from "react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Panel, ScreenHeader, SelectField, Status, TextField, useAction, useNotice, useResource, when } from "@/components/inventory-procurement/kit";
import { ServerPager, useCampuses, useDebounced } from "../shared";
import type { Caps } from "../types";

const PAGE = 25;
const summarise = (m: Record<string, unknown> | null): string => (m ? Object.entries(m).filter(([k]) => k !== "companion").slice(0, 4).map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · ") : "");

export function AuditScreen({ caps }: { caps: Caps }) {
  return (
    <>
      <ScreenHeader title="Audit & stock" description="Who did what in the library, and the shelf counts that did not match the records." />
      <Discrepancies caps={caps} />
      <Trail />
    </>
  );
}

function Discrepancies({ caps }: { caps: Caps }) {
  const [status, setStatus] = useState("open");
  const r = useResource((signal) => api.discrepancies(status || undefined, { signal }), [status]);
  const act = useAction(); const notice = useNotice();
  async function ack(id: string) { const ok = await act.run(() => api.ackDiscrepancy(id)); if (ok) { notice.say("Marked as checked."); r.reload(); } }
  async function reconcile() { const ok = await act.run(() => api.reconcile()); if (ok) { notice.say("Stock counts were reconciled against the copy records."); r.reload(); } }
  return (
    <Panel title="Stock discrepancies" description="A count that found fewer or more copies than the records show. Check the shelf, then mark it checked."
      action={caps.approve ? <Btn small variant="secondary" busy={act.busy} onClick={() => void reconcile()}>Reconcile stock</Btn> : null}>
      {notice.node}{act.error ? <Banner tone="error">{act.error}</Banner> : null}{r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <div className="mb-3 w-44"><SelectField label="Show" value={status} onChange={setStatus} placeholder="All" options={[{ value: "open", label: "To check" }, { value: "acknowledged", label: "Checked" }]} /></div>
      <DataTable caption="Stock discrepancies" loading={r.loading} rows={r.data?.items ?? []} rowKey={(x) => x.id} empty={<EmptyNote>{status === "open" ? "No counts need checking." : "Nothing to show."}</EmptyNote>}
        columns={[
          { key: "k", header: "What", render: (x) => (x.kind ?? "count difference").replace(/_/g, " ") },
          { key: "d", header: "Detail", render: (x) => x.note ?? ((x.expected !== undefined || x.observed !== undefined) ? `expected ${JSON.stringify(x.expected ?? "—")}, found ${JSON.stringify(x.observed ?? "—")}` : "—") },
          { key: "w", header: "When", hideOnMobile: true, render: (x) => when(x.created_at) },
          { key: "s", header: "Status", render: (x) => <Status value={x.status === "open" ? "open" : "acknowledged"} label={x.status === "open" ? "To check" : "Checked"} /> },
          { key: "a", header: "", render: (x) => (x.status === "open" && caps.manage ? <Btn small variant="secondary" disabled={act.busy} onClick={() => void ack(x.id)}>Mark checked</Btn> : null) },
        ]} />
    </Panel>
  );
}

function Trail() {
  const campuses = useCampuses(); void campuses;
  const [action, setAction] = useState(""); const da = useDebounced(action); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [offset, setOffset] = useState(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new filter starts again at the first page
  useEffect(() => { setOffset(0); }, [da, from, to]);
  const r = useResource((signal) => api.audit({ action: da.trim() || undefined, from: from || undefined, to: to || undefined, limit: PAGE, offset }, { signal }), [da, from, to, offset]);
  return (
    <Panel title="Audit trail" description="Every change made through the library, newest first. People at a campus see their campus's entries.">
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="w-56"><TextField label="Action starts with" value={action} onChange={setAction} placeholder="e.g. library.loan" /></div>
        <div className="w-40"><TextField label="From" type="date" value={from} onChange={setFrom} /></div>
        <div className="w-40"><TextField label="To" type="date" value={to} onChange={setTo} /></div>
      </div>
      <DataTable caption="Audit trail" loading={r.loading} rows={r.data?.items ?? []} rowKey={(x) => x.id} empty={<EmptyNote>No entries match.</EmptyNote>}
        columns={[
          { key: "w", header: "When", render: (x) => when(x.created_at) },
          { key: "a", header: "Action", render: (x) => <span className="font-mono text-xs">{x.action}</span> },
          { key: "r", header: "By", hideOnMobile: true, render: (x) => x.actor_role?.replace(/_/g, " ") ?? "system" },
          { key: "d", header: "Detail", hideOnMobile: true, render: (x) => <span className="text-xs text-[#64748B]">{summarise(x.metadata)}</span> },
        ]} />
      <ServerPager total={r.data?.total ?? 0} offset={offset} limit={PAGE} onOffset={setOffset} />
    </Panel>
  );
}

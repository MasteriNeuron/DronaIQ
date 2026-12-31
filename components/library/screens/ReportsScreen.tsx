"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { addDays, rupees, todayIst, toCsv } from "@/lib/modules/library/ui-logic";
import { api } from "../api";
import { Btn, DataTable, EmptyNote, Panel, ScreenHeader, SelectField, TextField, useResource } from "@/components/inventory-procurement/kit";
import { CampusFilter, Stat, useCampuses } from "../shared";
import type { Caps } from "../types";

const KINDS = [
  { value: "circulation", label: "Circulation (issued and returned by day)" }, { value: "overdue", label: "Overdue loans" }, { value: "fines", label: "Fines" },
  { value: "popular", label: "Most borrowed titles" }, { value: "collection", label: "Collection by type" }, { value: "campus", label: "By campus" },
];
const humanise = (k: string) => k.replace(/_paise$/, "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const isMoney = (k: string) => k.endsWith("_paise");
const cell = (k: string, v: unknown): string => (v === null || v === undefined ? "—" : isMoney(k) ? rupees(Number(v)) : String(v));

export function ReportsScreen({ caps }: { caps: Caps }) {
  void caps;
  const campuses = useCampuses();
  const [kind, setKind] = useState("circulation"); const [from, setFrom] = useState(addDays(todayIst(), -30)); const [to, setTo] = useState(todayIst()); const [campus, setCampus] = useState("");
  const bad = !from || !to || to < from;
  const r = useResource((signal) => (bad ? Promise.resolve(null) : api.report({ kind, from, to, campus_id: campus || undefined }, { signal })), [kind, from, to, campus, bad]);
  const rows = useMemo(() => r.data?.rows ?? [], [r.data]);
  const keys = useMemo(() => [...new Set(rows.flatMap((x) => Object.keys(x)))].filter((k) => !/(^|_)id$/.test(k)), [rows]);
  function exportCsv() {
    const csv = toCsv(keys.map(humanise), rows.map((x) => keys.map((k) => (isMoney(k) && x[k] != null ? Number(x[k]) / 100 : (x[k] as string | number | null | undefined)))));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `library-${kind}-${from}-to-${to}.csv`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  }
  return (
    <>
      <ScreenHeader title="Reports" description="Numbers are for the campuses you work at. Pick a report and a period; download it as a spreadsheet." actions={<Btn variant="secondary" disabled={rows.length === 0} onClick={exportCsv}><Download className="h-4 w-4" aria-hidden="true" />Download CSV</Btn>} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-72 max-w-full"><SelectField label="Report" value={kind} onChange={setKind} options={KINDS} /></div>
        <div className="w-40"><TextField label="From" type="date" value={from} onChange={setFrom} /></div>
        <div className="w-40"><TextField label="To" type="date" value={to} onChange={setTo} error={bad && from && to ? "The end date is before the start." : undefined} /></div>
        <CampusFilter campuses={campuses} value={campus} onChange={setCampus} />
      </div>
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      {r.data?.totals ? <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Object.entries(r.data.totals).map(([k, v]) => <Stat key={k} label={humanise(k)} value={isMoney(k) ? rupees(Number(v)) : String(v)} />)}</div> : null}
      <Panel title={KINDS.find((k) => k.value === kind)?.label ?? "Report"} description={`${from} to ${to}`}>
        <DataTable caption="Report" loading={r.loading} rows={rows} rowKey={(x) => JSON.stringify(x)} empty={<EmptyNote>{bad ? "Choose a valid period." : "Nothing to report for this period."}</EmptyNote>}
          columns={keys.map((k) => ({ key: k, header: humanise(k), align: typeof rows[0]?.[k] === "number" ? ("right" as const) : undefined, render: (x: Record<string, unknown>) => cell(k, x[k]) }))} />
      </Panel>
    </>
  );
}

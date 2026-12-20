"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiFailure, type AuditRow, type DocumentsApi } from "./api";
import { Badge, Card, Empty, ErrorBanner, Field, INPUT, Skeleton } from "./kit";
import { friendlyError } from "./ui-logic";

const ACTIONS = ["view", "preview", "download", "upload_confirm", "upload_rejected", "update", "archive", "restore", "delete", "share", "share_revoke", "attachment_issue", "attachment_open", "reference_resolve", "expiry_reminder"];

export function AuditTab({ api }: { api: DocumentsApi }) {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({ action: "", outcome: "" });
  const load = useCallback(async () => {
    setError(null); setRows(null);
    try { setRows(await api.audit({ action: f.action || undefined, outcome: f.outcome || undefined })); } catch (e) { setError(e instanceof ApiFailure ? friendlyError(e.code) : "Could not load the log."); }
  }, [api, f]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount and when the filters change
  useEffect(() => { void load(); }, [load]);
  return (
    <Card title="Access and change log" description="Every open, download, share, refusal and administrative change. Entries cannot be edited or removed.">
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Field label="Action">{(id) => <select id={id} value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} className={INPUT}><option value="">All</option>{ACTIONS.map((a) => <option key={a} value={a}>{a.replace(/_/g, " ")}</option>)}</select>}</Field>
        <Field label="Outcome">{(id) => <select id={id} value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })} className={INPUT}><option value="">All</option><option value="allowed">Allowed</option><option value="denied">Refused</option></select>}</Field>
      </div>
      {error ? <ErrorBanner message={error} onRetry={load} /> : !rows ? <Skeleton /> : rows.length === 0 ? <Empty title="No entries" message="Nothing matches these filters." /> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-xs"><caption className="sr-only">Document access log</caption>
          <thead className="text-[11px] uppercase tracking-wide text-[#64748B]"><tr><th scope="col" className="py-2 pr-3">When</th><th scope="col" className="py-2 pr-3">Action</th><th scope="col" className="py-2 pr-3">Document</th><th scope="col" className="py-2 pr-3">By</th><th scope="col" className="py-2">Result</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className="border-t border-[#EEF2F6]"><td className="py-2 pr-3 whitespace-nowrap">{new Date(r.created_at).toLocaleString("en-IN")}</td><td className="py-2 pr-3">{r.action.replace(/_/g, " ")}</td>
              <td className="py-2 pr-3">{r.title ?? "—"}</td><td className="py-2 pr-3">{r.actor_role ?? "system"}</td>
              <td className="py-2"><Badge tone={r.outcome === "allowed" ? "ok" : "bad"}>{r.outcome === "allowed" ? "Allowed" : "Refused"}</Badge>{r.reason ? <span className="ml-2 text-[#64748B]">{r.reason.replace(/_/g, " ")}</span> : null}</td></tr>))}</tbody></table></div>
      )}
    </Card>
  );
}

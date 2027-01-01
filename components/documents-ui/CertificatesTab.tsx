"use client";

import { useCallback, useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { ApiFailure, type BulkResult, type CertRequest, type Clearance, type DocumentsApi, type IssuedCert } from "./api";
import { Badge, Button, Card, Drawer, Empty, ErrorBanner, Field, INPUT, Skeleton } from "./kit";
import { AUTO_CLEARANCE_DEPARTMENTS, CLEARANCE_STATUS_LABELS, DEPARTMENT_LABELS, REQUEST_STATUS_LABELS, friendlyError, nextCertificateActions, type Tone } from "./ui-logic";

const msg = (e: unknown) => (e instanceof ApiFailure ? friendlyError(e.code, e.detail) : "Something went wrong.");
const statusTone = (s: string): Tone => (s === "issued" ? "ok" : ["rejected", "cancelled", "expired", "revoked"].includes(s) ? "bad" : ["on_hold", "changes_requested", "awaiting_clearance"].includes(s) ? "warn" : "neutral");
const clearTone = (s: string): Tone => (s === "cleared" || s === "waived" || s === "not_applicable" ? "ok" : s === "disputed" ? "bad" : "warn");

export function CertificatesTab({ api, role, printBase = "/portal/principal/documents/print" }: { api: DocumentsApi; role: string; printBase?: string }) {
  const [view, setView] = useState<"requests" | "issued">("requests");
  const [status, setStatus] = useState("");
  const [requests, setRequests] = useState<CertRequest[] | null>(null);
  const [issued, setIssued] = useState<IssuedCert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<BulkResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const principal = role === "principal" || role === "super_admin";

  const load = useCallback(async () => {
    setError(null); setPicked(new Set());
    try {
      if (view === "requests") { setRequests(null); setRequests((await api.requests({ status: status || undefined, limit: 100 })).items); }
      else { setIssued(null); setIssued((await api.issued({ limit: 100 })).items); }
    } catch (e) { setError(msg(e)); }
  }, [api, view, status]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount and when the filters change
  useEffect(() => { void load(); }, [load]);

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const issueSelected = async () => {
    setBusy("bulk-issue"); setBulk(null);
    try { setBulk(await api.bulkIssue([...picked])); await load(); } catch (e) { setError(msg(e)); } finally { setBusy(null); }
  };

  return (
    <div className="space-y-4">
      <Card title="Certificates" description="Requests move through no-dues clearance and principal approval. Each issued certificate gets a unique serial and a public verification code."
        action={<div className="flex gap-2"><Button variant={view === "requests" ? "primary" : "ghost"} onClick={() => setView("requests")}>Requests</Button><Button variant={view === "issued" ? "primary" : "ghost"} onClick={() => setView("issued")}>Issued</Button>
          {view === "requests" ? <Button variant="ghost" onClick={() => setCreating(true)}>Bulk request</Button> : null}</div>}>
        {view === "requests" ? (
          <Field label="Status">{(id) => <select id={id} value={status} onChange={(e) => setStatus(e.target.value)} className={`${INPUT} max-w-xs`}><option value="">All</option>{Object.entries(REQUEST_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
        ) : null}
      </Card>

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {bulk ? <BulkSummary result={bulk} /> : null}

      {view === "requests" ? (
        requests === null && !error ? <Skeleton /> : (requests ?? []).length === 0 && !error ? <Empty title="No requests" message="Requests appear here when staff or families ask for a certificate." /> : (
          <div className="overflow-x-auto rounded-3xl border border-[#E1EAE6] bg-white">
            <table className="w-full min-w-[640px] text-left text-xs"><caption className="sr-only">Certificate requests</caption>
              <thead className="bg-[#F8FAFC] text-[11px] uppercase tracking-wide text-[#64748B]"><tr>{principal ? <th scope="col" className="w-8 px-4 py-3"><span className="sr-only">Select</span></th> : null}<th scope="col" className="px-4 py-3">Type</th><th scope="col" className="px-4 py-3">Year</th><th scope="col" className="px-4 py-3">Status</th><th scope="col" className="px-4 py-3">Requested</th><th scope="col" className="px-4 py-3"><span className="sr-only">Open</span></th></tr></thead>
              <tbody>{(requests ?? []).map((r) => (
                <tr key={r.id} className="border-t border-[#EEF2F6]">
                  {principal ? <td className="px-4 py-3">{["approved", "generated", "signed"].includes(r.status) ? <input type="checkbox" aria-label={`Select request ${r.type_code} ${r.id.slice(0, 6)}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /> : null}</td> : null}
                  <td className="px-4 py-3 font-semibold uppercase">{r.type_code.replace(/_/g, " ")}</td><td className="px-4 py-3">{r.academic_year_label}</td>
                  <td className="px-4 py-3"><Badge tone={statusTone(r.status)}>{REQUEST_STATUS_LABELS[r.status] ?? r.status}</Badge></td>
                  <td className="px-4 py-3 text-[#64748B]">{new Date(r.created_at).toLocaleDateString("en-IN")}</td>
                  <td className="px-4 py-3 text-right"><Button variant="ghost" onClick={() => setOpen(r.id)} aria-label={`Open request ${r.type_code}`}>Open</Button></td></tr>))}</tbody></table>
            {principal && picked.size > 0 ? <div className="flex items-center gap-3 border-t border-[#EEF2F6] px-4 py-3 text-xs"><span>{picked.size} selected</span><Button onClick={issueSelected} busy={busy === "bulk-issue"}>Issue selected</Button></div> : null}
          </div>
        )
      ) : issued === null && !error ? <Skeleton /> : (issued ?? []).length === 0 && !error ? <Empty title="Nothing issued yet" message="Issued certificates and their serial numbers appear here." /> : (
        <IssuedList api={api} items={issued ?? []} principal={principal} printBase={printBase} reload={load} />
      )}

      {open ? <RequestDrawer api={api} id={open} role={role} onClose={() => setOpen(null)} onChanged={load} /> : null}
      {creating ? <BulkCreateDrawer api={api} onClose={() => setCreating(false)} onDone={(r) => { setBulk(r); setCreating(false); void load(); }} /> : null}
    </div>
  );
}

function BulkSummary({ result }: { result: BulkResult }) {
  return (
    <div role="status" className="rounded-2xl border border-[#E1EAE6] bg-white p-4 text-xs">
      <p className="font-semibold">{result.items.filter((i) => i.ok).length} done, {result.failed} could not be processed.</p>
      {result.failed ? <ul className="mt-2 list-disc pl-5 text-[#B91C1C]">{result.items.filter((i) => !i.ok).map((i) => <li key={i.id}>{i.label ?? `${i.id.slice(0, 8)}…`}: {friendlyError(i.reason, i.reason ?? "failed")}</li>)}</ul> : null}
    </div>
  );
}

function IssuedList({ api, items, principal, printBase, reload }: { api: DocumentsApi; items: IssuedCert[]; principal: boolean; printBase: string; reload: () => void }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [revoking, setRevoking] = useState<IssuedCert | null>(null);
  const [reason, setReason] = useState(""); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const live = items.filter((i) => i.status === "issued");
  const revoke = async () => {
    if (!revoking) return; setBusy(true); setErr(null);
    try { await api.revoke(revoking.id, reason.trim()); setRevoking(null); setReason(""); reload(); } catch (e) { setErr(e instanceof Error ? e.message : msg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="overflow-x-auto rounded-3xl border border-[#E1EAE6] bg-white">
      <table className="w-full min-w-[640px] text-left text-xs"><caption className="sr-only">Issued certificates</caption>
        <thead className="bg-[#F8FAFC] text-[11px] uppercase tracking-wide text-[#64748B]"><tr><th scope="col" className="w-8 px-4 py-3"><span className="sr-only">Select</span></th><th scope="col" className="px-4 py-3">Serial</th><th scope="col" className="px-4 py-3">Type</th><th scope="col" className="px-4 py-3">Year</th><th scope="col" className="px-4 py-3">Status</th><th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{items.map((c) => (
          <tr key={c.id} className="border-t border-[#EEF2F6]">
            <td className="px-4 py-3">{c.status === "issued" ? <input type="checkbox" aria-label={`Select ${c.serial_no}`} checked={sel.has(c.id)} onChange={() => setSel((p) => { const n = new Set(p); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} /> : null}</td>
            <td className="px-4 py-3 font-mono">{c.serial_no ?? "—"}</td><td className="px-4 py-3 uppercase">{c.certificate_type}</td><td className="px-4 py-3">{c.academic_year_label}</td>
            <td className="px-4 py-3"><Badge tone={statusTone(c.status)}>{c.status === "revoked" ? "Revoked" : c.status === "issued" ? "Valid" : c.status}</Badge></td>
            <td className="px-4 py-3 text-right">{c.status === "issued" ? <span className="inline-flex gap-2"><a href={`/portal/print/transfer-certificate/${c.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full border border-[#CBD5E1] px-3 py-1.5 font-semibold hover:bg-[#F1F5F9]"><Printer className="h-3.5 w-3.5" aria-hidden="true" />Print</a>
              {principal ? <Button variant="danger" onClick={() => setRevoking(c)}>Revoke</Button> : null}</span> : null}</td></tr>))}</tbody></table>
      <div className="flex flex-wrap items-center gap-3 border-t border-[#EEF2F6] px-4 py-3 text-xs">
        <span>{sel.size} selected</span>
        <a aria-disabled={sel.size === 0} className={`inline-flex items-center gap-1 rounded-full bg-[#0F746C] px-4 py-2 font-semibold text-white ${sel.size === 0 ? "pointer-events-none opacity-50" : ""}`} href={`${printBase}?ids=${[...sel].join(",")}`} target="_blank" rel="noopener noreferrer"><Printer className="h-3.5 w-3.5" aria-hidden="true" />Print selected</a>
        <Button variant="ghost" onClick={() => setSel(new Set(live.map((c) => c.id)))}>Select all valid</Button>
      </div>
      {revoking ? (
        <Drawer title={`Revoke ${revoking.serial_no}`} onClose={() => setRevoking(null)}>
          <p className="mb-3 text-xs text-[#475569]">A revoked certificate stays on record but fails public verification and is hidden from the family. This cannot be undone; issue a replacement if one is needed.</p>
          {err ? <ErrorBanner message={err} /> : null}
          <Field label="Reason" hint="At least 3 characters. Recorded in the audit trail.">{(id, d) => <textarea id={id} aria-describedby={d} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className={INPUT} maxLength={500} />}</Field>
          <div className="mt-4 flex gap-2"><Button variant="danger" onClick={revoke} busy={busy} disabled={reason.trim().length < 3}>Revoke certificate</Button><Button variant="ghost" onClick={() => setRevoking(null)}>Keep it</Button></div>
        </Drawer>
      ) : null}
    </div>
  );
}

function RequestDrawer({ api, id, role, onClose, onChanged }: { api: DocumentsApi; id: string; role: string; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<{ request: CertRequest; clearances: Clearance[] } | null>(null);
  const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState<string | null>(null); const [note, setNote] = useState<string | null>(null);
  const [waive, setWaive] = useState<{ dept: string; reason: string } | null>(null);
  const load = useCallback(async () => { try { setD(await api.requestDetail(id)); setError(null); } catch (e) { setError(msg(e)); } }, [api, id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount and when the filters change
  useEffect(() => { void load(); }, [load]);
  const act = async (name: string, fn: () => Promise<unknown>, done: string) => { setBusy(name); setError(null); setNote(null); try { await fn(); setNote(done); await load(); onChanged(); } catch (e) { setError(msg(e)); } finally { setBusy(null); } };
  const actions = d ? nextCertificateActions(d.request.status, role) : [];
  return (
    <Drawer title={d ? `${d.request.type_code.replace(/_/g, " ")} · ${d.request.academic_year_label}` : "Request"} onClose={onClose}>
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}{note ? <p role="status" className="mb-3 rounded-xl bg-[#E2F8EF] px-3 py-2 text-xs text-[#0F746C]">{note}</p> : null}
      {!d && !error ? <Skeleton rows={4} /> : null}
      {d ? (
        <div className="space-y-5">
          <p className="text-xs"><Badge tone={statusTone(d.request.status)}>{REQUEST_STATUS_LABELS[d.request.status] ?? d.request.status}</Badge>{d.request.reason ? <span className="ml-2 text-[#64748B]">“{d.request.reason}”</span> : null}</p>
          <Card title="No-dues clearance" description="Fees and library are checked against their own records. Transport and hostel are recorded by hand until those modules are connected.">
            {d.clearances.length === 0 ? <p className="text-xs text-[#64748B]">No clearance has been requested.</p> : (
              <ul className="divide-y divide-[#EEF2F6] text-xs">{d.clearances.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span><strong>{DEPARTMENT_LABELS[c.department] ?? c.department}</strong> <Badge tone={clearTone(c.status)}>{CLEARANCE_STATUS_LABELS[c.status] ?? c.status}</Badge>{c.reason ? <span className="ml-2 text-[#64748B]">{c.reason}</span> : null}
                    {!AUTO_CLEARANCE_DEPARTMENTS.has(c.department) ? <span className="ml-2 text-[11px] text-[#92400E]">manual</span> : null}</span>
                  {c.status !== "cleared" && c.status !== "waived" && c.status !== "not_applicable" && ["super_admin", "principal", "admin_staff", "accountant"].includes(role) ? (
                    <span className="flex gap-2"><Button variant="ghost" busy={busy === `c${c.id}`} onClick={() => act(`c${c.id}`, () => api.decideClearance(id, { department: c.department, status: "cleared" }), "Marked cleared.")}>Mark cleared</Button>
                      {role === "principal" || role === "super_admin" ? <Button variant="ghost" onClick={() => setWaive({ dept: c.department, reason: "" })}>Waive</Button> : null}</span>) : null}
                </li>))}</ul>)}
            {actions.includes("request_clearances") ? <div className="mt-3"><Button variant="ghost" busy={busy === "req"} onClick={() => act("req", () => api.requestClearances(id), "Clearance requested from the departments.")}>Request no-dues clearance</Button></div> : null}
            {waive ? <div className="mt-3 space-y-2 rounded-2xl bg-[#FEF9C3] p-3"><Field label={`Why is ${DEPARTMENT_LABELS[waive.dept]} waived?`}>{(fid) => <input id={fid} value={waive.reason} onChange={(e) => setWaive({ ...waive, reason: e.target.value })} className={INPUT} />}</Field>
              <div className="flex gap-2"><Button disabled={waive.reason.trim().length < 3} busy={busy === "waive"} onClick={() => act("waive", () => api.decideClearance(id, { department: waive.dept, status: "waived", waiver_reason: waive.reason.trim() }).then(() => setWaive(null)), "Waived, with the reason recorded.")}>Confirm waiver</Button><Button variant="ghost" onClick={() => setWaive(null)}>Cancel</Button></div></div> : null}
          </Card>
          <div className="flex flex-wrap gap-2">
            {actions.includes("approve") ? <Button onClick={() => act("approve", () => api.approveRequest(id), "Approved.")} busy={busy === "approve"}>Approve</Button> : null}
            {actions.includes("issue") ? <Button onClick={() => act("issue", () => api.issueRequest(id).then((r) => { if (!r.certificate) throw new Error("none"); }), "Issued. The serial number is on the Issued tab.")} busy={busy === "issue"}>Issue certificate</Button> : null}
            {actions.includes("cancel") ? <Button variant="ghost" onClick={() => act("cancel", () => api.transition(id, "cancelled", "Cancelled from the documents screen"), "Request cancelled.")} busy={busy === "cancel"}>Cancel request</Button> : null}
          </div>
          {actions.length === 0 ? <p className="text-xs text-[#64748B]">Nothing more to do on this request from your role.</p> : null}
        </div>
      ) : null}
    </Drawer>
  );
}

function BulkCreateDrawer({ api, onClose, onDone }: { api: DocumentsApi; onClose: () => void; onDone: (r: BulkResult) => void }) {
  const [types, setTypes] = useState<{ code: string; label: string }[]>([]);
  const [f, setF] = useState({ type_code: "", year: `${new Date().getFullYear()}-${String((new Date().getFullYear() + 1) % 100).padStart(2, "0")}`, reason: "" });
  const [q, setQ] = useState(""); const [people, setPeople] = useState<{ id: string; full_name: string; admission_no: string }[]>([]);
  const [sel, setSel] = useState<Map<string, string>>(new Map());
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [typesLoaded, setTypesLoaded] = useState(false);
  const loadTypes = useCallback(() => {
    fetch("/api/v1/certificates/types", { credentials: "same-origin" }).then((r) => r.json()).then((j: { items?: { code: string; label: string; is_active?: boolean }[] }) => { const t = (j.items ?? []).filter((x) => x.is_active !== false); setTypes(t); if (t[0]) setF((p) => ({ ...p, type_code: p.type_code || t[0]!.code })); }).catch(() => setTypes([])).finally(() => setTypesLoaded(true));
  }, []);
  useEffect(() => { loadTypes(); }, [loadTypes]);
  const addStandardTypes = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/v1/certificates/types?seed=true", { method: "POST", credentials: "same-origin" });
      if (!r.ok) throw new Error(r.status === 403 ? "Only a person who can approve certificates can add the standard types." : "The standard types could not be added. Try again.");
      loadTypes();
    } catch (e) { setErr(e instanceof Error ? e.message : msg(e)); } finally { setBusy(false); }
  };
  useEffect(() => { const t = setTimeout(() => { fetch(`/api/v1/students?q=${encodeURIComponent(q)}&limit=30`, { credentials: "same-origin" }).then((r) => r.json()).then((j: { items?: { id: string; full_name: string; admission_no: string }[] }) => setPeople(j.items ?? [])).catch(() => setPeople([])); }, q ? 250 : 0); return () => clearTimeout(t); }, [q]);
  const submit = async () => {
    setBusy(true); setErr(null);
    try { const res = await api.bulkRequests({ type_code: f.type_code, academic_year_label: f.year, student_ids: [...sel.keys()], reason: f.reason || undefined, idempotency_prefix: `bulk-${f.type_code}-${f.year}` }); onDone({ ...res, items: res.items.map((i) => ({ ...i, label: sel.get(i.id) })) }); } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  return (
    <Drawer title="Request certificates for several students" onClose={onClose}>
      {err ? <ErrorBanner message={err} /> : null}
      {typesLoaded && types.length === 0 ? (
        <div className="mb-4 rounded-xl border border-[#E1EAE6] bg-[#F7FAF9] p-4 text-sm text-[#334155]">
          <p className="m-0 font-semibold">No certificate types are set up yet</p>
          <p className="mb-3 mt-1 text-xs text-[#64748B]">Add the standard list (Transfer, Bonafide, Conduct, Fee Payment and others). You can change them later.</p>
          <Button onClick={addStandardTypes} busy={busy}>Add standard certificate types</Button>
        </div>
      ) : null}
      <div className="space-y-4">
        <Field label="Certificate type">{(id) => <select id={id} value={f.type_code} onChange={(e) => setF({ ...f, type_code: e.target.value })} className={INPUT}>{types.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</select>}</Field>
        <Field label="Academic year" hint="For example 2026-27">{(id) => <input id={id} value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })} className={INPUT} maxLength={20} />}</Field>
        <Field label="Reason (optional)">{(id) => <input id={id} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} className={INPUT} maxLength={500} />}</Field>
        <Field label="Find students">{(id) => <input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or admission number" className={INPUT} />}</Field>
        <ul className="max-h-56 divide-y divide-[#EEF2F6] overflow-y-auto rounded-xl border border-[#E1EAE6] text-xs">{people.map((p) => (
          <li key={p.id}><label className="flex items-center gap-2 px-3 py-2"><input type="checkbox" checked={sel.has(p.id)} onChange={() => setSel((m) => { const n = new Map(m); if (n.has(p.id)) n.delete(p.id); else n.set(p.id, p.full_name); return n; })} />{p.full_name} <span className="text-[#64748B]">{p.admission_no}</span></label></li>))}
          {people.length === 0 ? <li className="px-3 py-3 text-[#64748B]">No students found.</li> : null}</ul>
        <p className="text-xs text-[#64748B]">{sel.size} selected (up to 200). Requests are submitted for review; running this again will not create duplicates.</p>
        <div className="flex gap-2"><Button onClick={submit} busy={busy} disabled={sel.size === 0 || !f.type_code || f.year.trim().length < 4}>{sel.size === 1 ? "Create 1 request" : `Create ${sel.size || ""} requests`.replace("  ", " ")}</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
      </div>
    </Drawer>
  );
}

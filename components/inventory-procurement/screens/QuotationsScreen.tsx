"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { BadgeCheck, Plus, Scale } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { formatInrFromPaise } from "@/lib/portal/format";
import { parseRupeesToPaise } from "@/lib/admin/format";
import { isOwnRequest } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Panel, SelectField, Status, TextAreaField, TextField, useAction, useNotice, useResource, day } from "../kit";
import { useVendors, vendorOptions } from "../lookups";
import { hrefFor } from "../nav";
import type { Caps, Comparison, Exception } from "../types";

type Q = Comparison["quotations"][number];

export function QuotationsScreen({ caps }: { caps: Caps }) {
  const params = useSearchParams();
  const [indentId, setIndentId] = useState(params.get("indent") ?? "");
  const indents = useResource((signal) => api.procurement.indents({ limit: 200 }, { signal }), []);
  const cmp = useResource((signal) => (indentId ? api.procurement.comparison(indentId, { signal }) : Promise.resolve(null)), [indentId]);
  const settings = useResource((signal) => api.procurement.settings({ signal }), []);
  const vendors = useVendors();
  const [adding, setAdding] = useState(false);
  const [evaluating, setEvaluating] = useState<Q | null>(null);
  const [selecting, setSelecting] = useState<Q | null>(null);
  const [requesting, setRequesting] = useState(false);
  const notice = useNotice();
  const eligible = (indents.data?.items ?? []).filter((i) => ["approved", "converted_to_po"].includes(i.status));
  const indent = eligible.find((i) => i.id === indentId);
  const c = cmp.data;
  const reloadAll = () => { cmp.reload(); };
  return (
    <>
      {notice.node}
      <div className="grid gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
        <SelectField label="Indent" value={indentId} onChange={setIndentId} placeholder="Choose an approved indent" options={eligible.map((i) => ({ value: i.id, label: `${i.indent_no} · ${i.department_name} · ${formatInrFromPaise(i.estimated_total_paise)}` }))} hint={indents.error || (eligible.length === 0 && !indents.loading ? "No approved indent yet. Approve an indent first." : undefined)} />
        <MinQuotations current={settings.data?.min_quotations} canEdit={caps.poApprove} onSaved={(m) => { notice.say(m); settings.reload(); cmp.reload(); }} />
      </div>

      {indentId ? (
        <Panel title={indent ? `Quotations for ${indent.indent_no}` : "Quotations"} description="Ranked by price. Evaluate each on price, quality and delivery; the cheapest is not always the best."
          action={caps.indent ? <Btn small onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add quotation</Btn> : undefined}>
          {cmp.error ? <PortalErrorState compact message={cmp.error} onRetry={cmp.reload} retrying={cmp.loading} /> : null}
          {c ? (
            <div className="space-y-4">
              <div role="status" className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm ${c.meets_minimum ? "border-emerald-200 bg-emerald-50 text-[#15803D]" : "border-amber-200 bg-amber-50 text-[#92600A]"}`}>
                <Scale className="h-4 w-4" aria-hidden="true" />
                {c.minimum_required === 0 ? "Your school does not require a minimum number of quotations." : c.meets_minimum ? `${c.distinct_vendors} vendors quoted; the minimum of ${c.minimum_required} is met.` : `${c.distinct_vendors} of ${c.minimum_required} required vendors have quoted. A purchase order needs ${c.minimum_required - c.distinct_vendors} more quotation${c.minimum_required - c.distinct_vendors === 1 ? "" : "s"}, or an approved exception.`}
              </div>
              <DataTable caption="Quotations" loading={cmp.loading} rows={c.quotations} rowKey={(q) => q.quotation_id} empty={<EmptyNote>No quotation yet. Add the quotations you received.</EmptyNote>}
                columns={[{ key: "r", header: "#", render: (q) => q.price_rank }, { key: "v", header: "Vendor", render: (q) => <span className="font-medium text-[#14283F]">{q.vendor_name}</span> }, { key: "p", header: "Quoted", align: "right", render: (q) => formatInrFromPaise(q.quoted_total_paise) },
                  { key: "d", header: "Delivery", align: "right", hideOnMobile: true, render: (q) => (q.delivery_days === null ? "—" : `${q.delivery_days} days`) },
                  { key: "e", header: "Scores (price/quality/delivery)", hideOnMobile: true, render: (q) => (q.evaluations ? `${q.avg_price_score}/${q.avg_quality_score}/${q.avg_delivery_score} · ${q.evaluations} evaluation${q.evaluations === 1 ? "" : "s"}` : "Not evaluated") },
                  { key: "f", header: "", render: (q) => <span className="flex flex-wrap gap-1">{q.is_lowest ? <Status value="approved" label="Lowest" /> : null}{q.is_selected ? <Status value="active" label="Selected" /> : null}</span> },
                  { key: "a", header: "", render: (q) => <span className="flex justify-end gap-1.5">{caps.indent ? <Btn small variant="secondary" onClick={() => setEvaluating(q)}>Evaluate</Btn> : null}{caps.indent && !q.is_selected ? <Btn small onClick={() => setSelecting(q)}><BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />Select</Btn> : null}</span> }]} />
              {c.quotations.some((q) => q.is_selected) ? <Link className="inline-flex text-sm font-medium text-[#167C80] hover:underline" href={`${hrefFor("procurement", "orders")}?indent=${indentId}`}>Create the purchase order from the selected quotation →</Link> : null}
            </div>
          ) : cmp.loading ? <p className="text-sm text-[#64748B]">Loading…</p> : null}
        </Panel>
      ) : null}

      <Exceptions caps={caps} indentId={indentId} onRequest={() => setRequesting(true)} reloadKey={notice.msg} />

      {adding && indentId ? <AddQuotation indentId={indentId} vendors={vendorOptions(vendors.data?.items)} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); notice.say(m); reloadAll(); }} /> : null}
      {evaluating ? <Evaluate q={evaluating} onClose={() => setEvaluating(null)} onDone={(m) => { setEvaluating(null); notice.say(m); reloadAll(); }} /> : null}
      {selecting && c ? <SelectQuotation q={selecting} lowest={c.quotations.find((x) => x.is_lowest)} onClose={() => setSelecting(null)} onDone={(m) => { setSelecting(null); notice.say(m); reloadAll(); }} /> : null}
      {requesting ? <RequestException indentId={indentId} vendors={vendorOptions(vendors.data?.items)} onClose={() => setRequesting(false)} onDone={(m) => { setRequesting(false); notice.say(m); }} /> : null}
    </>
  );
}

function MinQuotations({ current, canEdit, onSaved }: { current: number | undefined; canEdit: boolean; onSaved: (m: string) => void }) {
  const [v, setV] = useState<string | null>(null);
  const a = useAction();
  if (current === undefined) return null;
  const val = v ?? String(current);
  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-white p-3">
      <p className="text-xs font-semibold text-[#334155]">Minimum quotations per purchase</p>
      <div className="mt-1 flex items-center gap-2">
        <span className="text-lg font-semibold text-[#14283F]">{current}</span>
        {canEdit ? <><div className="w-20"><TextField label="Change to" value={val} onChange={setV} inputMode="numeric" /></div><Btn small busy={a.busy} disabled={v === null || v === String(current)} onClick={async () => { const n = Number(val); if (!Number.isInteger(n) || n < 0 || n > 10) { a.setError("Enter a whole number from 0 to 10."); return; } const ok = await a.run(() => api.procurement.setMinQuotations(n)); if (ok) { setV(null); onSaved(`Minimum is now ${n}.`); } }}>Save</Btn></> : null}
      </div>
      {a.error ? <p className="mt-1 text-xs text-[#DC2626]">{a.error}</p> : <p className="mt-1 text-xs text-[#64748B]">0 turns the rule off. Only a principal can change it.</p>}
    </div>
  );
}

function AddQuotation({ indentId, vendors, onClose, onDone }: { indentId: string; vendors: Array<{ value: string; label: string }>; onClose: () => void; onDone: (m: string) => void }) {
  const [d, setD] = useState({ vendor_id: "", quote_ref: "", total: "", valid_until: "", delivery_days: "" });
  const [err, setErr] = useState<Record<string, string>>({});
  const a = useAction();
  const set = (k: keyof typeof d) => (v: string) => setD((s) => ({ ...s, [k]: v }));
  async function submit() {
    const x: Record<string, string> = {}; const paise = parseRupeesToPaise(d.total);
    if (!d.vendor_id) x.vendor_id = "Choose the vendor.";
    if (paise === null) x.total = "Enter the quoted total like 12500 or 12500.50.";
    if (d.delivery_days.trim() && !(Number.isInteger(Number(d.delivery_days)) && Number(d.delivery_days) >= 0 && Number(d.delivery_days) <= 365)) x.delivery_days = "Enter whole days, 0 to 365.";
    setErr(x); if (Object.keys(x).length) return;
    const ok = await a.run(() => api.procurement.addQuotation(indentId, { vendor_id: d.vendor_id, quoted_total_paise: paise!, ...(d.quote_ref.trim() ? { quote_ref: d.quote_ref.trim() } : {}), ...(d.valid_until ? { valid_until: d.valid_until } : {}), ...(d.delivery_days.trim() ? { delivery_days: Number(d.delivery_days) } : {}) }));
    if (ok) onDone("Quotation added.");
  }
  return (
    <Modal title="Add quotation" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Add</Btn></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {a.error ? <div className="sm:col-span-2"><Banner tone="error">{a.error}</Banner></div> : null}
        <div className="sm:col-span-2"><SelectField label="Vendor" value={d.vendor_id} onChange={set("vendor_id")} options={vendors} placeholder="Choose a vendor" error={err.vendor_id} required /></div>
        <TextField label="Quoted total (₹)" value={d.total} onChange={set("total")} inputMode="decimal" error={err.total} required />
        <TextField label="Their quotation number" value={d.quote_ref} onChange={set("quote_ref")} maxLength={80} />
        <TextField label="Valid until" type="date" value={d.valid_until} onChange={set("valid_until")} />
        <TextField label="Delivery in (days)" value={d.delivery_days} onChange={set("delivery_days")} inputMode="numeric" error={err.delivery_days} />
      </div>
    </Modal>
  );
}

function Evaluate({ q, onClose, onDone }: { q: Q; onClose: () => void; onDone: (m: string) => void }) {
  const [s, setS] = useState({ price: "3", quality: "3", delivery: "3" }); const [remarks, setRemarks] = useState("");
  const a = useAction();
  const opts = ["1", "2", "3", "4", "5"].map((v) => ({ value: v, label: `${v}${v === "1" ? " (poor)" : v === "5" ? " (excellent)" : ""}` }));
  async function submit() {
    const ok = await a.run(() => api.procurement.evaluateQuotation(q.quotation_id, { price_score: Number(s.price), quality_score: Number(s.quality), delivery_score: Number(s.delivery), ...(remarks.trim() ? { remarks: remarks.trim() } : {}) }));
    if (ok) onDone(`Your evaluation of ${q.vendor_name} was saved.`);
  }
  return (
    <Modal title={`Evaluate ${q.vendor_name}`} size="sm" onClose={onClose} description="Scores from 1 to 5. Your evaluation replaces any earlier one of yours." footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Save evaluation</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <SelectField label="Price" value={s.price} onChange={(v) => setS((x) => ({ ...x, price: v }))} options={opts} />
        <SelectField label="Quality" value={s.quality} onChange={(v) => setS((x) => ({ ...x, quality: v }))} options={opts} />
        <SelectField label="Delivery" value={s.delivery} onChange={(v) => setS((x) => ({ ...x, delivery: v }))} options={opts} />
        <TextAreaField label="Remarks" value={remarks} onChange={setRemarks} rows={2} maxLength={500} />
      </div>
    </Modal>
  );
}

function SelectQuotation({ q, lowest, onClose, onDone }: { q: Q; lowest: Q | undefined; onClose: () => void; onDone: (m: string) => void }) {
  const [why, setWhy] = useState(""); const [err, setErr] = useState("");
  const a = useAction();
  const needs = !q.is_lowest;
  async function submit() {
    if (needs && why.trim().length < 15) { setErr("Explain in at least 15 characters why the lowest quotation was not chosen."); return; }
    setErr("");
    const ok = await a.run(() => api.procurement.selectQuotation(q.quotation_id, needs ? { justification: why.trim() } : {}));
    if (ok) onDone(`${q.vendor_name} selected.`);
  }
  return (
    <Modal title={`Select ${q.vendor_name}`} size="sm" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Select this quotation</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <p className="text-sm text-[#14283F]">Quoted {formatInrFromPaise(q.quoted_total_paise)}{q.delivery_days !== null ? `, delivery in ${q.delivery_days} days` : ""}.</p>
        {needs ? <>
          <Banner tone="warning">{lowest ? `${lowest.vendor_name} quoted ${formatInrFromPaise(lowest.quoted_total_paise)}, which is lower.` : "This is not the lowest quotation."} A written reason is kept on the record.</Banner>
          <TextAreaField label="Why this vendor?" value={why} onChange={setWhy} error={err} required rows={3} maxLength={500} />
        </> : null}
      </div>
    </Modal>
  );
}

function RequestException({ indentId, vendors, onClose, onDone }: { indentId: string; vendors: Array<{ value: string; label: string }>; onClose: () => void; onDone: (m: string) => void }) {
  const [vendorId, setVendorId] = useState(""); const [reason, setReason] = useState(""); const [err, setErr] = useState("");
  const a = useAction();
  async function submit() {
    if (reason.trim().length < 15) { setErr("Explain in at least 15 characters (for example: single-source item, urgent repair)."); return; }
    if (!indentId && !vendorId) { setErr("Choose the indent above, or a vendor, that this exception is for."); return; }
    setErr("");
    const ok = await a.run(() => api.procurement.requestException({ ...(indentId ? { indent_id: indentId } : {}), ...(vendorId ? { vendor_id: vendorId } : {}), reason: reason.trim() }));
    if (ok) onDone("Exception requested. A different principal decides it.");
  }
  return (
    <Modal title="Request an exception" size="sm" onClose={onClose} description="Buy without the minimum number of quotations. A different principal approves it and it can be used once." footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Send for approval</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        {!indentId ? <SelectField label="Vendor" value={vendorId} onChange={setVendorId} options={vendors} placeholder="Choose a vendor" /> : <p className="text-sm text-[#64748B]">For the indent selected above.</p>}
        <TextAreaField label="Reason" value={reason} onChange={setReason} error={err} required rows={3} maxLength={500} />
      </div>
    </Modal>
  );
}

function Exceptions({ caps, indentId, onRequest, reloadKey }: { caps: Caps; indentId: string; onRequest: () => void; reloadKey: string }) {
  const r = useResource((signal) => api.procurement.exceptions(undefined, { signal }), [reloadKey]);
  const [deciding, setDeciding] = useState<{ e: Exception; decision: "approve" | "reject" } | null>(null);
  const a = useAction(); const [note, setNote] = useState("");
  const rows = (r.data?.items ?? []).filter((e) => !indentId || e.indent_id === indentId || e.status === "pending");
  async function decide() {
    if (!deciding) return;
    const ok = await a.run(() => api.procurement.decideException(deciding.e.id, { decision: deciding.decision, ...(note.trim() ? { note: note.trim() } : {}) }));
    if (ok) { setDeciding(null); setNote(""); r.reload(); }
  }
  return (
    <Panel title="Exceptions to the quotation rule" description="Approved by a different principal; each can be used for one purchase order only." action={caps.indent ? <Btn small variant="secondary" onClick={onRequest}>Request an exception</Btn> : undefined}>
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <DataTable caption="Exceptions" loading={r.loading} rows={rows} rowKey={(e) => e.id} empty={<EmptyNote>No exceptions.</EmptyNote>}
        columns={[{ key: "w", header: "Requested", render: (e) => day(e.created_at) }, { key: "r", header: "Reason", render: (e) => e.reason }, { key: "s", header: "Status", render: (e) => <Status value={e.status === "approved" && e.used_by_po_id ? "closed" : e.status} label={e.status === "approved" && e.used_by_po_id ? "Used" : undefined} /> },
          { key: "a", header: "", render: (e) => e.status !== "pending" || !caps.poApprove ? null : isOwnRequest(e.requested_by, caps.userId) ? <span className="text-xs text-[#64748B]">Another principal decides</span> : <span className="flex justify-end gap-1.5"><Btn small onClick={() => setDeciding({ e, decision: "approve" })}>Approve</Btn><Btn small variant="secondary" onClick={() => setDeciding({ e, decision: "reject" })}>Reject</Btn></span> }]} />
      {deciding ? (
        <Modal title={deciding.decision === "approve" ? "Approve exception" : "Reject exception"} size="sm" onClose={() => setDeciding(null)} footer={<><Btn variant="secondary" onClick={() => setDeciding(null)}>Cancel</Btn><Btn variant={deciding.decision === "approve" ? "primary" : "danger"} busy={a.busy} onClick={() => void decide()}>{deciding.decision === "approve" ? "Approve" : "Reject"}</Btn></>}>
          <div className="space-y-3">{a.error ? <Banner tone="error">{a.error}</Banner> : null}<p className="text-sm text-[#14283F]">{deciding.e.reason}</p><TextAreaField label="Note (optional)" value={note} onChange={setNote} rows={2} maxLength={500} /></div>
        </Modal>
      ) : null}
    </Panel>
  );
}

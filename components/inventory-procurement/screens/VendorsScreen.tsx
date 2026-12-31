"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { labelFor } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, SearchBox, SelectField, Status, TextField, useAction, useNotice, useResource, useTable } from "../kit";
import { useVendors } from "../lookups";
import type { Caps, Vendor } from "../types";

const STATUSES = [{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }, { value: "blacklisted", label: "Blacklisted" }];
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export function VendorsScreen({ caps }: { caps: Caps }) {
  const r = useVendors();
  const [status, setStatus] = useState("");
  const [sel, setSel] = useState<Vendor | "new" | null>(null);
  const notice = useNotice();
  const t = useTable((r.data?.items ?? []) as unknown as Record<string, unknown>[], ["vendor_code", "name", "gstin", "contact_name"], 10, (v) => !status || v.status === status);
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  return (
    <>
      {notice.node}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3"><SearchBox value={t.query} onChange={t.setQuery} placeholder="Search code, name, GSTIN" /><div className="w-44"><SelectField label="Status" value={status} onChange={(v) => { setStatus(v); t.resetPage(); }} options={STATUSES} placeholder="All" /></div></div>
        {caps.indent ? <Btn onClick={() => setSel("new")}><Plus className="h-4 w-4" aria-hidden="true" />Add vendor</Btn> : null}
      </div>
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <DataTable caption="Vendors" loading={r.loading} rows={t.view.rows as unknown as Vendor[]} rowKey={(v) => v.id} onRowClick={setSel}
        empty={<EmptyNote>{(r.data?.items.length ?? 0) === 0 ? "No vendors yet. Add the suppliers you buy from; a vendor must be approved before you can order from them." : "No vendor matches."}</EmptyNote>}
        columns={[{ key: "c", header: "Code", render: (v) => v.vendor_code }, { key: "n", header: "Name", render: (v) => <span>{v.name}{v.contact_name ? <span className="block text-xs text-[#64748B]">{v.contact_name}</span> : null}</span> }, { key: "g", header: "GSTIN", hideOnMobile: true, render: (v) => v.gstin ?? "—" },
          { key: "p", header: "Pays in", align: "right", render: (v) => `${v.payment_terms_days} days` }, { key: "a", header: "Approved", render: (v) => <Status value={v.is_approved ? "approved" : "pending"} label={v.is_approved ? "Approved" : "Not approved"} /> }, { key: "s", header: "Status", render: (v) => <Status value={v.status} /> }]} />
      <Pager p={t.view} onPage={t.setPage} />
      {sel ? <VendorModal vendor={sel === "new" ? null : sel} caps={caps} onClose={() => setSel(null)} onSaved={(m) => { setSel(null); notice.say(m); r.reload(); }} /> : null}
    </>
  );
}

function pct(bps: unknown): string { return typeof bps === "number" ? `${(bps / 100).toFixed(1)}%` : "—"; }

function VendorModal({ vendor, caps, onClose, onSaved }: { vendor: Vendor | null; caps: Caps; onClose: () => void; onSaved: (m: string) => void }) {
  const [d, setD] = useState({ vendor_code: vendor?.vendor_code ?? "", name: vendor?.name ?? "", gstin: vendor?.gstin ?? "", pan_number: vendor?.pan_number ?? "", contact_name: vendor?.contact_name ?? "", contact_phone: vendor?.contact_phone ?? "", contact_email: vendor?.contact_email ?? "", payment_terms_days: String(vendor?.payment_terms_days ?? 30) });
  const [err, setErr] = useState<Record<string, string>>({});
  const a = useAction();
  const score = useResource((signal) => (vendor ? api.procurement.scorecard(vendor.id, { signal }) : Promise.resolve(null)), [vendor?.id]);
  const set = (k: keyof typeof d) => (v: string) => setD((s) => ({ ...s, [k]: v }));
  const finance = caps.invoiceMatch || caps.poApprove;
  async function save() {
    const x: Record<string, string> = {};
    if (!vendor && !/^[A-Za-z0-9._-]{1,30}$/.test(d.vendor_code.trim())) x.vendor_code = "Use letters, digits . _ - (up to 30).";
    if (!d.name.trim()) x.name = "Enter the vendor's name.";
    if (d.gstin.trim() && !GSTIN.test(d.gstin.trim().toUpperCase())) x.gstin = "A GSTIN has 15 characters, e.g. 29ABCDE1234F1Z5.";
    if (d.pan_number.trim() && !PAN.test(d.pan_number.trim().toUpperCase())) x.pan_number = "A PAN has 10 characters, e.g. ABCDE1234F.";
    if (d.contact_email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.contact_email.trim())) x.contact_email = "Enter a valid email address.";
    const terms = Number(d.payment_terms_days);
    if (!Number.isInteger(terms) || terms < 0 || terms > 365) x.payment_terms_days = "Enter 0 to 365 days.";
    setErr(x); if (Object.keys(x).length) return;
    const clean = (s: string) => s.trim() || undefined;
    const body = { name: d.name.trim(), gstin: clean(d.gstin.toUpperCase()), pan_number: clean(d.pan_number.toUpperCase()), contact_name: clean(d.contact_name), contact_phone: clean(d.contact_phone), contact_email: clean(d.contact_email), payment_terms_days: terms };
    const ok = await a.run(() => (vendor ? api.procurement.updateVendor(vendor.id, body) : api.procurement.createVendor({ vendor_code: d.vendor_code.trim(), ...body })));
    if (ok) onSaved(vendor ? `${d.name.trim()} updated.` : `${d.name.trim()} added. A principal or the accountant must approve it before it can be ordered from.`);
  }
  async function setField(patch: { is_approved?: boolean; status?: string }, msg: string) { if (!vendor) return; const ok = await a.run(() => api.procurement.updateVendor(vendor.id, patch)); if (ok) onSaved(msg); }
  const s = score.data as Record<string, unknown> | null;
  return (
    <Modal title={vendor ? vendor.name : "Add vendor"} size="lg" onClose={onClose} description={vendor ? `${vendor.vendor_code} · ${labelFor(vendor.status)}${vendor.is_approved ? " · approved" : " · not approved"}` : undefined}
      footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn>{caps.indent ? <Btn busy={a.busy} onClick={() => void save()}>{vendor ? "Save changes" : "Add vendor"}</Btn> : null}</>}>
      <div className="space-y-5">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Vendor code" value={d.vendor_code} onChange={set("vendor_code")} error={err.vendor_code} required disabled={!!vendor} maxLength={30} />
          <TextField label="Name" value={d.name} onChange={set("name")} error={err.name} required maxLength={160} />
          <TextField label="GSTIN" value={d.gstin} onChange={set("gstin")} error={err.gstin} maxLength={15} />
          <TextField label="PAN" value={d.pan_number} onChange={set("pan_number")} error={err.pan_number} maxLength={10} />
          <TextField label="Contact person" value={d.contact_name} onChange={set("contact_name")} maxLength={120} />
          <TextField label="Phone" value={d.contact_phone} onChange={set("contact_phone")} maxLength={30} inputMode="numeric" />
          <TextField label="Email" value={d.contact_email} onChange={set("contact_email")} error={err.contact_email} type="email" />
          <TextField label="Payment terms (days)" value={d.payment_terms_days} onChange={set("payment_terms_days")} error={err.payment_terms_days} inputMode="numeric" />
        </div>
        {vendor && finance ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E2E8F0] bg-slate-50/60 p-3">
            <span className="mr-auto text-sm text-[#14283F]">Vendor approval is a finance decision.</span>
            {!vendor.is_approved ? <Btn small busy={a.busy} onClick={() => void setField({ is_approved: true }, `${vendor.name} approved.`)}>Approve vendor</Btn> : <Btn small variant="secondary" busy={a.busy} onClick={() => void setField({ is_approved: false }, `${vendor.name} is no longer approved.`)}>Withdraw approval</Btn>}
            {vendor.status === "active" ? <Btn small variant="danger" busy={a.busy} onClick={() => void setField({ status: "suspended" }, `${vendor.name} suspended.`)}>Suspend</Btn> : <Btn small variant="secondary" busy={a.busy} onClick={() => void setField({ status: "active" }, `${vendor.name} is active again.`)}>Reinstate</Btn>}
          </div>
        ) : null}
        {vendor ? (
          <section aria-label="Vendor performance">
            <h4 className="mb-2 text-sm font-semibold text-[#14283F]">Performance</h4>
            {score.loading && !s ? <p className="text-sm text-[#64748B]">Loading…</p> : score.error ? <Banner tone="warning">{score.error}</Banner> : s ? (
              <>
                <dl className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-[#E2E8F0] p-3"><dt className="text-xs text-[#64748B]">On-time delivery</dt><dd className="text-lg font-semibold text-[#14283F]">{pct(s.on_time_delivery_rate_bps)}</dd><dd className="text-xs text-[#64748B]">{String(s.orders_measured ?? 0)} orders measured</dd></div>
                  <div className="rounded-lg border border-[#E2E8F0] p-3"><dt className="text-xs text-[#64748B]">Goods accepted</dt><dd className="text-lg font-semibold text-[#14283F]">{pct(s.acceptance_rate_bps)}</dd><dd className="text-xs text-[#64748B]">of what was delivered</dd></div>
                  <div className="rounded-lg border border-[#E2E8F0] p-3"><dt className="text-xs text-[#64748B]">Invoices disputed</dt><dd className="text-lg font-semibold text-[#14283F]">{pct(s.invoice_discrepancy_rate_bps)}</dd><dd className="text-xs text-[#64748B]">{String(s.invoices_judged ?? 0)} invoices judged</dd></div>
                </dl>
                {s.enough_data === false ? <p className="mt-2 text-xs text-[#64748B]">Early figures: at least 3 delivered orders and 3 judged invoices are needed before these are reliable.</p> : null}
              </>
            ) : null}
          </section>
        ) : null}
      </div>
    </Modal>
  );
}

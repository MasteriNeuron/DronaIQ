"use client";

import Link from "next/link";
import { useState } from "react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { formatInrFromPaise } from "@/lib/portal/format";
import { fmtQty, isOwnRequest, labelFor } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, SearchBox, SelectField, Status, TextAreaField, TextField, useAction, useNotice, useResource, useTable, day } from "../kit";
import type { Asset, CapitalizableLine, Caps } from "../types";
import { DocumentsPanel } from "./DocumentsPanel";

const CATEGORIES = ["it_hardware", "furniture", "lab_equipment", "av_smartboard", "electrical", "sports_equipment", "building_fixture", "other"].map((v) => ({ value: v, label: labelFor(v) }));
const STATUSES = ["active", "under_maintenance", "disposal_pending", "disposed", "missing"].map((v) => ({ value: v, label: labelFor(v) }));
const CONDITIONS = ["new", "good", "fair", "needs_repair", "damaged"].map((v) => ({ value: v, label: labelFor(v) }));
const MAINT = ["preventive", "repair", "amc_service"].map((v) => ({ value: v, label: labelFor(v) }));

/** Fixed-asset register: search, filter, provenance, transfer, maintenance and a two-person disposal. */
export function AssetRegisterScreen({ caps }: { caps: Caps }) {
  const [status, setStatus] = useState(""); const [category, setCategory] = useState("");
  const r = useResource((signal) => api.assets.list({ status: status || undefined, category: category || undefined }, { signal }), [status, category]);
  const [sel, setSel] = useState<Asset | null>(null);
  const notice = useNotice();
  const t = useTable((r.data?.items ?? []) as unknown as Record<string, unknown>[], ["asset_tag", "name", "serial_no", "location_label"], 10);
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  return (
    <>
      {notice.node}
      <div className="flex flex-wrap items-end gap-3">
        <SearchBox value={t.query} onChange={t.setQuery} placeholder="Search tag, name, serial number, place" />
        <div className="w-48"><SelectField label="Category" value={category} onChange={(v) => { setCategory(v); t.resetPage(); }} options={CATEGORIES} placeholder="All" /></div>
        <div className="w-48"><SelectField label="Status" value={status} onChange={(v) => { setStatus(v); t.resetPage(); }} options={STATUSES} placeholder="All" /></div>
      </div>
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <DataTable caption="Fixed asset register" loading={r.loading} rows={t.view.rows as unknown as Asset[]} rowKey={(a) => a.id} onRowClick={setSel}
        empty={<EmptyNote>{(r.data?.items.length ?? 0) === 0 ? <>No assets yet. Assets appear here when accepted goods are <Link className="font-medium text-[#167C80] hover:underline" href="/portal/principal/assets/capitalize">capitalised</Link>.</> : "No asset matches."}</EmptyNote>}
        columns={[{ key: "t", header: "Tag", render: (a) => a.asset_tag }, { key: "n", header: "Asset", render: (a) => <span>{a.name}<span className="block text-xs text-[#64748B]">{labelFor(a.category)}</span></span> }, { key: "l", header: "Where", hideOnMobile: true, render: (a) => a.location_label },
          { key: "c", header: "Cost", align: "right", render: (a) => formatInrFromPaise(a.purchase_cost_paise) }, { key: "k", header: "Condition", hideOnMobile: true, render: (a) => labelFor(a.condition) }, { key: "s", header: "Status", render: (a) => <Status value={a.status} /> }]} />
      <Pager p={t.view} onPage={t.setPage} />
      {sel ? <AssetDetail asset={sel} caps={caps} onClose={() => setSel(null)} onDone={(m) => { setSel(null); notice.say(m); r.reload(); }} /> : null}
    </>
  );
}

function AssetDetail({ asset, caps, onClose, onDone }: { asset: Asset; caps: Caps; onClose: () => void; onDone: (m: string) => void }) {
  const detail = useResource((signal) => api.assets.get(asset.id, { signal }), [asset.id]);
  const a = useAction();
  const [mode, setMode] = useState<"" | "transfer" | "maint" | "dispose">("");
  const [place, setPlace] = useState(""); const [note, setNote] = useState("");
  const [mType, setMType] = useState("repair"); const [mCost, setMCost] = useState(""); const [mNotes, setMNotes] = useState("");
  const [reason, setReason] = useState(""); const [formErr, setFormErr] = useState("");
  const live = detail.data ?? asset;
  const own = isOwnRequest(live.disposal_requested_by ?? null, caps.userId);
  const write = caps.invWrite;
  async function act(fn: () => Promise<unknown>, msg: string) { if (await a.run(fn)) onDone(msg); }
  function submitTransfer() { if (!place.trim()) { setFormErr("Enter where the asset is moving to."); return; } setFormErr(""); void act(() => api.assets.transfer(asset.id, { to_location: place.trim(), ...(note.trim() ? { handover_note: note.trim() } : {}) }), `${asset.asset_tag} moved to ${place.trim()}.`); }
  function submitMaint() {
    const paise = mCost.trim() === "" ? 0 : Math.round(Number(mCost) * 100);
    if (!Number.isFinite(paise) || paise < 0) { setFormErr("Enter the cost as a number, or leave it empty."); return; }
    setFormErr(""); void act(() => api.assets.logMaintenance(asset.id, { maintenance_type: mType, cost_paise: paise, status: "open", ...(mNotes.trim() ? { notes: mNotes.trim() } : {}) }), "Maintenance logged.");
  }
  function submitDispose() { if (reason.trim().length < 5) { setFormErr("Give a reason of at least 5 characters."); return; } setFormErr(""); void act(() => api.assets.requestDisposal(asset.id, { disposal_reason: reason.trim() }), "Disposal requested. A different principal must approve it."); }
  const maint = (detail.data?.maintenance ?? []) as Array<Record<string, unknown>>;
  return (
    <Modal title={`${asset.asset_tag} · ${asset.name}`} size="lg" onClose={onClose} description={`${labelFor(asset.category)} · ${live.location_label}`} footer={<Btn variant="secondary" onClick={onClose}>Close</Btn>}>
      <div className="space-y-5">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        {formErr ? <Banner tone="error">{formErr}</Banner> : null}
        <div className="flex flex-wrap items-center gap-3 text-sm"><Status value={live.status} /><span className="text-[#64748B]">Condition {labelFor(live.condition)} · cost <strong className="text-[#14283F]">{formatInrFromPaise(live.purchase_cost_paise)}</strong>{live.purchase_date ? ` · bought ${day(live.purchase_date)}` : ""}</span></div>
        <dl className="grid gap-3 rounded-lg border border-[#E2E8F0] p-3 text-sm sm:grid-cols-2">
          <div><dt className="text-xs text-[#64748B]">Serial number</dt><dd>{live.serial_no ?? "—"}</dd></div>
          <div><dt className="text-xs text-[#64748B]">Make and model</dt><dd>{live.brand_model ?? "—"}</dd></div>
          <div><dt className="text-xs text-[#64748B]">Where it came from</dt><dd>{live.goods_receipt_line_id ? "Goods receipt line " + live.goods_receipt_line_id.slice(0, 8) : "Entered directly"}{live.purchase_order_id ? ` · order ${live.purchase_order_id.slice(0, 8)}` : ""}</dd></div>
          <div><dt className="text-xs text-[#64748B]">Depreciation rate</dt><dd>{live.depreciation_rate_bps / 100}% a year</dd></div>
        </dl>
        {live.status === "disposal_pending" ? (
          <div className="space-y-2 rounded-lg border border-[#fde68a] bg-amber-50 p-3"><p className="text-sm text-[#92400e]">Disposal requested: {live.disposal_reason ?? "no reason recorded"}</p>
            {caps.poApprove ? (own ? <p className="text-xs text-[#92400e]">You requested this, so a different principal must decide.</p> : <div className="flex gap-2"><Btn busy={a.busy} onClick={() => void act(() => api.assets.decideDisposal(asset.id, { decision: "approve" }), `${asset.asset_tag} disposed.`)}>Approve disposal</Btn><Btn variant="secondary" busy={a.busy} onClick={() => void act(() => api.assets.decideDisposal(asset.id, { decision: "reject" }), "Disposal rejected.")}>Reject</Btn></div>) : <p className="text-xs text-[#92400e]">Waiting for a principal.</p>}</div>
        ) : null}
        {write && !["disposed", "disposal_pending"].includes(live.status) ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">{(["transfer", "maint", "dispose"] as const).map((m) => <Btn key={m} variant={mode === m ? "primary" : "secondary"} small onClick={() => { setMode(mode === m ? "" : m); setFormErr(""); }}>{m === "transfer" ? "Move" : m === "maint" ? "Log maintenance" : "Request disposal"}</Btn>)}</div>
            {mode === "transfer" ? <div className="space-y-3"><TextField label="Move to" value={place} onChange={setPlace} maxLength={160} required /><TextField label="Handover note" value={note} onChange={setNote} maxLength={500} /><Btn busy={a.busy} onClick={submitTransfer}>Record the move</Btn></div> : null}
            {mode === "maint" ? <div className="space-y-3"><div className="grid gap-3 sm:grid-cols-2"><SelectField label="Type" value={mType} onChange={setMType} options={MAINT} required /><TextField label="Cost (₹)" value={mCost} onChange={setMCost} inputMode="decimal" /></div><TextAreaField label="Notes" value={mNotes} onChange={setMNotes} rows={2} maxLength={1000} /><Btn busy={a.busy} onClick={submitMaint}>Log it</Btn></div> : null}
            {mode === "dispose" ? <div className="space-y-3"><TextAreaField label="Why dispose of it?" value={reason} onChange={setReason} rows={2} maxLength={500} required /><Btn busy={a.busy} onClick={submitDispose}>Request disposal</Btn></div> : null}
          </div>
        ) : null}
        <div><h4 className="mb-2 text-sm font-semibold text-[#14283F]">Maintenance history</h4>{detail.loading && !detail.data ? <p className="text-sm text-[#64748B]">Loading…</p> : maint.length === 0 ? <p className="text-sm text-[#64748B]">None logged.</p> : <ul className="space-y-1 text-sm">{maint.map((m, i) => <li key={String(m.id ?? i)} className="flex justify-between gap-3 rounded border border-[#E2E8F0] px-3 py-1.5"><span>{labelFor(String(m.maintenance_type ?? ""))} · {labelFor(String(m.status ?? ""))}</span><span className="text-[#64748B]">{day(String(m.reported_on ?? ""))}</span></li>)}</ul>}</div>
        <DocumentsPanel entityType="asset" entityId={asset.id} canEdit={write} />
      </div>
    </Modal>
  );
}

/** Accepted goods that are not yet fixed assets. One asset per accepted unit; running it again creates nothing new. */
export function CapitalizeScreen({ caps }: { caps: Caps }) {
  const r = useResource((signal) => api.assets.capitalizable({ signal }), []);
  const [sel, setSel] = useState<CapitalizableLine | null>(null);
  const notice = useNotice();
  const t = useTable((r.data?.items ?? []) as unknown as Record<string, unknown>[], ["item_name", "grn_no", "po_no", "vendor_name"], 10);
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  return (
    <>
      {notice.node}
      <p className="text-sm text-[#64748B]">Goods that were received and accepted but are not in the asset register yet. Capitalising creates one asset for each accepted unit, linked to the order, receipt and invoice.</p>
      <DataTable caption="Lines waiting to be capitalised" loading={r.loading} rows={t.view.rows as unknown as CapitalizableLine[]} rowKey={(l) => l.goods_receipt_line_id} onRowClick={caps.invWrite ? setSel : undefined}
        empty={<EmptyNote>Nothing waiting. Accepted goods already in the register do not show here.</EmptyNote>}
        columns={[{ key: "i", header: "Item", render: (l) => <span>{l.item_name}<span className="block text-xs text-[#64748B]">{l.grn_no} · {l.po_no}</span></span> }, { key: "v", header: "Vendor", hideOnMobile: true, render: (l) => l.vendor_name }, { key: "d", header: "Received", hideOnMobile: true, render: (l) => day(l.received_on) },
          { key: "u", header: "Units left", align: "right", render: (l) => `${fmtQty(l.accepted_units - l.capitalized_units)} of ${fmtQty(l.accepted_units)}` }, { key: "p", header: "Unit cost", align: "right", render: (l) => formatInrFromPaise(l.unit_price_paise) }, { key: "m", header: "Invoice", render: (l) => (l.matched_invoice_id ? <Status value="matched" /> : <span className="text-xs text-[#64748B]">Not matched</span>) }]} />
      <Pager p={t.view} onPage={t.setPage} />
      {sel ? <CapitalizeForm line={sel} onClose={() => setSel(null)} onDone={(m) => { setSel(null); notice.say(m); r.reload(); }} /> : null}
    </>
  );
}

function CapitalizeForm({ line, onClose, onDone }: { line: CapitalizableLine; onClose: () => void; onDone: (m: string) => void }) {
  const [category, setCategory] = useState(""); const [where, setWhere] = useState(""); const [name, setName] = useState(line.item_name);
  const [rate, setRate] = useState("10"); const [condition, setCondition] = useState("new");
  const [errors, setErrors] = useState<string[]>([]);
  const a = useAction();
  async function submit() {
    const e: string[] = [];
    if (!category) e.push("Choose the asset category.");
    if (!where.trim()) e.push("Enter where the assets will be kept.");
    const pct = Number(rate); if (!(pct >= 0 && pct <= 100)) e.push("Depreciation is 0 to 100 percent a year.");
    setErrors(e); if (e.length) return;
    const res = await a.run(() => api.assets.capitalize({ goods_receipt_line_id: line.goods_receipt_line_id, category, location_label: where.trim(), name: name.trim() || line.item_name, depreciation_rate_bps: Math.round(pct * 100), condition, ...(line.matched_invoice_id ? { vendor_invoice_id: line.matched_invoice_id } : {}) }));
    if (res) onDone(res.created > 0 ? `${res.created} asset${res.created === 1 ? "" : "s"} registered${res.assets?.[0] ? `, starting ${res.assets[0].asset_tag}` : ""}.` : "Already in the register. Nothing new was created.");
  }
  return (
    <Modal title="Capitalise accepted goods" size="md" onClose={onClose} description={`${line.item_name} · ${line.grn_no} · ${fmtQty(line.accepted_units - line.capitalized_units)} unit(s) left to register`} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Create assets</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        {errors.length ? <Banner tone="error"><ul className="list-disc pl-4">{errors.map((x) => <li key={x}>{x}</li>)}</ul></Banner> : null}
        <TextField label="Asset name" value={name} onChange={setName} maxLength={200} />
        <div className="grid gap-4 sm:grid-cols-2"><SelectField label="Category" value={category} onChange={setCategory} options={CATEGORIES} placeholder="Choose" required /><SelectField label="Condition" value={condition} onChange={setCondition} options={CONDITIONS} /></div>
        <div className="grid gap-4 sm:grid-cols-2"><TextField label="Kept at" value={where} onChange={setWhere} maxLength={160} required hint="Room, lab or store." /><TextField label="Depreciation % a year" value={rate} onChange={setRate} inputMode="decimal" /></div>
        <p className="text-xs text-[#64748B]">Cost per unit {formatInrFromPaise(line.unit_price_paise)}.{line.matched_invoice_id ? " The matched invoice will be linked." : " No matched invoice yet; you can still register the assets."}</p>
      </div>
    </Modal>
  );
}

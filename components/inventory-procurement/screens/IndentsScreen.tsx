"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { formatInrFromPaise } from "@/lib/portal/format";
import { parseRupeesToPaise } from "@/lib/admin/format";
import { fmtQty, isOwnRequest, labelFor, num } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { CampusField, useCampusChoice } from "../CampusField";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, SearchBox, SelectField, Status, TextAreaField, TextField, useAction, useNotice, useResource, useTable, day } from "../kit";
import { useBudgetLines, useItems } from "../lookups";
import { hrefFor } from "../nav";
import type { Caps, Indent } from "../types";
import { DocumentsPanel } from "./DocumentsPanel";

const STATUS = ["draft", "pending_approval", "approved", "rejected", "converted_to_po", "cancelled"].map((v) => ({ value: v, label: labelFor(v) }));

export function IndentsScreen({ caps }: { caps: Caps }) {
  const [status, setStatus] = useState("");
  const r = useResource((signal) => api.procurement.indents({ status: status || undefined, limit: 200 }, { signal }), [status]);
  const [sel, setSel] = useState<Indent | "new" | null>(null);
  const notice = useNotice();
  const t = useTable((r.data?.items ?? []) as unknown as Record<string, unknown>[], ["indent_no", "department_name", "purpose"], 10);
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  return (
    <>
      {notice.node}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3"><SearchBox value={t.query} onChange={t.setQuery} placeholder="Search indent, department, purpose" /><div className="w-52"><SelectField label="Status" value={status} onChange={(v) => { setStatus(v); t.resetPage(); }} options={STATUS} placeholder="All" /></div></div>
        {caps.indent ? <Btn onClick={() => setSel("new")}><Plus className="h-4 w-4" aria-hidden="true" />New indent</Btn> : null}
      </div>
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <DataTable caption="Purchase indents" loading={r.loading} rows={t.view.rows as unknown as Indent[]} rowKey={(i) => i.id} onRowClick={setSel}
        empty={<EmptyNote>{(r.data?.items.length ?? 0) === 0 ? "No indents yet. An indent is a request to buy; once approved it goes to quotations and then to a purchase order." : "No indent matches."}</EmptyNote>}
        columns={[{ key: "n", header: "Indent", render: (i) => i.indent_no }, { key: "d", header: "Department", render: (i) => <span>{i.department_name}<span className="block max-w-xs truncate text-xs text-[#64748B]">{i.purpose}</span></span> }, { key: "w", header: "Raised", hideOnMobile: true, render: (i) => day(i.created_at) },
          { key: "t", header: "Estimate", align: "right", render: (i) => formatInrFromPaise(i.estimated_total_paise) }, { key: "b", header: "Budget", hideOnMobile: true, render: (i) => labelFor(i.budget_check_status) }, { key: "s", header: "Status", render: (i) => <Status value={i.status} /> }]} />
      <Pager p={t.view} onPage={t.setPage} />
      {sel === "new" ? <IndentForm onClose={() => setSel(null)} onDone={(m) => { setSel(null); notice.say(m); r.reload(); }} /> : sel ? <IndentDetail indent={sel} caps={caps} onClose={() => setSel(null)} onDone={(m) => { setSel(null); notice.say(m); r.reload(); }} /> : null}
    </>
  );
}

function IndentDetail({ indent, caps, onClose, onDone }: { indent: Indent; caps: Caps; onClose: () => void; onDone: (m: string) => void }) {
  const [note, setNote] = useState(""); const [noteErr, setNoteErr] = useState("");
  const a = useAction();
  const own = isOwnRequest(indent.requested_by, caps.userId);
  async function decide(decision: "approve" | "reject") {
    if (decision === "reject" && note.trim().length < 3) { setNoteErr("Give a reason for rejecting."); return; }
    setNoteErr("");
    const ok = await a.run(() => api.procurement.decideIndent(indent.id, { decision, ...(note.trim() ? { note: note.trim() } : {}) }));
    if (ok) onDone(decision === "approve" ? `${indent.indent_no} approved. It can now go to quotations.` : `${indent.indent_no} rejected.`);
  }
  return (
    <Modal title={indent.indent_no} size="lg" onClose={onClose} description={`${indent.department_name} · raised ${day(indent.created_at)}`} footer={<Btn variant="secondary" onClick={onClose}>Close</Btn>}>
      <div className="space-y-5">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <div className="flex flex-wrap items-center gap-2 text-sm"><Status value={indent.status} /><span className="text-[#64748B]">Estimate {formatInrFromPaise(indent.estimated_total_paise)} · budget: {labelFor(indent.budget_check_status)}</span></div>
        {indent.budget_check_status === "shortfall_requires_approval" ? <Banner tone="warning">The estimate is more than the linked budget line has left. A principal can still approve it; the purchase order will then need a written override.</Banner> : null}
        <p className="text-sm text-[#14283F]">{indent.purpose}</p>
        {indent.approval_note ? <p className="text-sm text-[#64748B]">Decision note: {indent.approval_note}</p> : null}
        <DataTable caption="Indent lines" rows={indent.lines ?? []} rowKey={(l) => l.id} empty={null}
          columns={[{ key: "i", header: "Item", render: (l) => <span>{l.item_name}{l.item_code ? <span className="block text-xs text-[#64748B]">{l.item_code}</span> : null}</span> }, { key: "q", header: "Qty", align: "right", render: (l) => `${fmtQty(l.quantity)} ${l.unit}` }, { key: "p", header: "Est. price", align: "right", render: (l) => formatInrFromPaise(l.estimated_unit_price_paise) }, { key: "t", header: "Line total", align: "right", render: (l) => formatInrFromPaise(Math.round(num(l.quantity) * l.estimated_unit_price_paise)) }, { key: "s", header: "Stock item", hideOnMobile: true, render: (l) => l.inventory_item_id ? "Linked" : "—" }]} />
        {indent.status === "pending_approval" ? (
          caps.poApprove ? (own ? <Banner tone="warning">You raised this indent, so a different principal has to decide it.</Banner> : (
            <div className="space-y-3 rounded-lg border border-[#E2E8F0] bg-slate-50/60 p-3">
              <TextAreaField label="Note (required to reject)" value={note} onChange={setNote} error={noteErr} rows={2} maxLength={500} />
              <div className="flex gap-2"><Btn busy={a.busy} onClick={() => void decide("approve")}>Approve</Btn><Btn variant="danger" busy={a.busy} onClick={() => void decide("reject")}>Reject</Btn></div>
            </div>
          )) : <Banner tone="info">Waiting for a principal to approve.</Banner>
        ) : null}
        {indent.status === "approved" ? <Link href={`${hrefFor("procurement", "quotations")}?indent=${indent.id}`} className="inline-flex text-sm font-medium text-[#167C80] hover:underline">Compare quotations for this indent →</Link> : null}
        <DocumentsPanel entityType="indent" entityId={indent.id} canEdit={caps.indent || caps.invoiceMatch} />
      </div>
    </Modal>
  );
}

interface Line { name: string; code: string; qty: string; unit: string; price: string; itemId: string }
const emptyLine = (): Line => ({ name: "", code: "", qty: "", unit: "pcs", price: "", itemId: "" });

function IndentForm({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const campus = useCampusChoice();
  const items = useItems(); const budgets = useBudgetLines();
  const [dept, setDept] = useState(""); const [purpose, setPurpose] = useState(""); const [budgetId, setBudgetId] = useState("");
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [errors, setErrors] = useState<string[]>([]);
  const a = useAction();
  const upd = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const pick = (i: number, id: string) => {
    const it = items.data?.items.find((x) => x.id === id);
    upd(i, it ? { itemId: id, name: it.name, code: it.item_code, unit: it.unit, price: it.unit_cost_paise ? String(it.unit_cost_paise / 100) : lines[i]!.price } : { itemId: "" });
  };
  const total = lines.reduce((s, l) => s + Math.round(num(l.qty) * (parseRupeesToPaise(l.price) ?? 0)), 0);
  async function submit() {
    const e: string[] = [];
    if (!dept.trim()) e.push("Enter the department.");
    if (purpose.trim().length < 3) e.push("Say what the purchase is for.");
    if (campus.missing) e.push("Choose the campus this indent is for.");
    const out = lines.map((l, i) => {
      const paise = l.price.trim() === "" ? 0 : parseRupeesToPaise(l.price);
      if (!l.name.trim()) e.push(`Line ${i + 1}: enter the item name.`);
      if (!(Number(l.qty) > 0)) e.push(`Line ${i + 1}: enter a quantity above zero.`);
      if (paise === null) e.push(`Line ${i + 1}: enter the price like 125 or 125.50.`);
      return { item_name: l.name.trim(), ...(l.code.trim() ? { item_code: l.code.trim() } : {}), quantity: Number(l.qty), unit: l.unit.trim() || "pcs", estimated_unit_price_paise: paise ?? 0, ...(l.itemId ? { inventory_item_id: l.itemId } : {}) };
    });
    setErrors([...new Set(e)]); if (e.length) return;
    const res = await a.run(() => api.procurement.createIndent({ ...campus.payload, department_name: dept.trim(), purpose: purpose.trim(), ...(budgetId ? { budget_line_id: budgetId } : {}), lines: out }));
    if (res) onDone("Indent sent for approval. A principal other than you has to approve it.");
  }
  return (
    <Modal title="New indent" size="xl" onClose={onClose} description="A request to buy. It goes to a principal for approval, then to quotations." footer={<><span className="mr-auto text-sm text-[#64748B]">Estimate {formatInrFromPaise(total)}</span><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Send for approval</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        {errors.length ? <Banner tone="error"><ul className="list-disc pl-4">{errors.map((x) => <li key={x}>{x}</li>)}</ul></Banner> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Department" value={dept} onChange={setDept} required maxLength={120} />
          <CampusField choice={campus} />
          {(budgets.data?.length ?? 0) > 0 ? <SelectField label="Charge to budget line" value={budgetId} onChange={setBudgetId} options={(budgets.data ?? []).map((b) => ({ value: b.id, label: b.label }))} placeholder="Not linked" hint="Linking lets the system check the budget." /> : <div />}
          <div className="sm:col-span-2"><TextAreaField label="Purpose" value={purpose} onChange={setPurpose} required rows={2} maxLength={500} /></div>
        </div>
        <div className="space-y-3">
          {lines.map((l, i) => (
            <fieldset key={i} className="rounded-lg border border-[#E2E8F0] p-3">
              <legend className="px-1 text-xs font-semibold text-[#64748B]">Line {i + 1}</legend>
              <div className="grid gap-3 sm:grid-cols-6">
                <div className="sm:col-span-3"><SelectField label="Stock item (optional)" value={l.itemId} onChange={(v) => pick(i, v)} options={(items.data?.items ?? []).filter((x) => x.is_active).map((x) => ({ value: x.id, label: `${x.item_code} · ${x.name}` }))} placeholder="Not a stock item" hint="Linking stocks it in automatically when received." /></div>
                <div className="sm:col-span-3"><TextField label="Item name" value={l.name} onChange={(v) => upd(i, { name: v })} required maxLength={160} /></div>
                <TextField label="Code" value={l.code} onChange={(v) => upd(i, { code: v })} maxLength={40} />
                <TextField label="Quantity" value={l.qty} onChange={(v) => upd(i, { qty: v })} inputMode="decimal" required />
                <TextField label="Unit" value={l.unit} onChange={(v) => upd(i, { unit: v })} maxLength={20} />
                <div className="sm:col-span-2"><TextField label="Estimated price each (₹)" value={l.price} onChange={(v) => upd(i, { price: v })} inputMode="decimal" /></div>
                <div className="flex items-end"><Btn variant="ghost" small disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))} aria-label={`Remove line ${i + 1}`}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Remove</Btn></div>
              </div>
            </fieldset>
          ))}
          <Btn variant="secondary" small disabled={lines.length >= 100} onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add a line</Btn>
        </div>
      </div>
    </Modal>
  );
}

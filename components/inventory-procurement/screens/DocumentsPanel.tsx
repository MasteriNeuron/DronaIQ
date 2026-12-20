"use client";

import { useState } from "react";
import { Link2, Unlink } from "lucide-react";
import { api } from "../api";
import { Banner, Btn, EmptyNote, SelectField, TextField, useAction, useResource, when } from "../kit";
import { labelFor } from "@/lib/modules/inventory-procurement/ui-logic";

const KINDS = ["quotation", "purchase_order", "delivery_challan", "invoice", "inspection_report", "warranty", "photo", "other"].map((v) => ({ value: v, label: labelFor(v) }));

/**
 * Supporting documents for one record. Only a REFERENCE is stored (a storage key or a document id); no file is uploaded or read here,
 * and no other module is called. Whatever manages documents for the school can resolve the reference later.
 */
export function DocumentsPanel({ entityType, entityId, canEdit }: { entityType: "indent" | "quotation" | "purchase_order" | "grn" | "invoice" | "asset"; entityId: string; canEdit: boolean }) {
  const r = useResource((signal) => api.procurement.docs(entityType, entityId, { signal }), [entityType, entityId]);
  const [open, setOpen] = useState(false);
  const [d, setD] = useState({ doc_kind: "other", label: "", document_ref: "" });
  const [err, setErr] = useState<Record<string, string>>({});
  const a = useAction();
  async function add() {
    const x: Record<string, string> = {};
    if (!d.label.trim()) x.label = "Name the document.";
    if (d.document_ref.trim().length < 3) x.document_ref = "Enter its storage key or document id.";
    setErr(x); if (Object.keys(x).length) return;
    const ok = await a.run(() => api.procurement.linkDoc({ entity_type: entityType, entity_id: entityId, doc_kind: d.doc_kind, label: d.label.trim(), document_ref: d.document_ref.trim() }));
    if (ok) { setOpen(false); setD({ doc_kind: "other", label: "", document_ref: "" }); r.reload(); }
  }
  async function remove(id: string) { const ok = await a.run(() => api.procurement.unlinkDoc(id)); if (ok) r.reload(); }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-[#14283F]">Supporting documents</h4>
        {canEdit && !open ? <Btn small variant="secondary" onClick={() => setOpen(true)}><Link2 className="h-3.5 w-3.5" aria-hidden="true" />Link a document</Btn> : null}
      </div>
      {a.error ? <Banner tone="error">{a.error}</Banner> : null}
      {r.error ? <Banner tone="error">{r.error}</Banner> : null}
      {open ? (
        <div className="grid gap-3 rounded-lg border border-[#E2E8F0] bg-slate-50/60 p-3 sm:grid-cols-3">
          <SelectField label="Kind" value={d.doc_kind} onChange={(v) => setD((s) => ({ ...s, doc_kind: v }))} options={KINDS} />
          <TextField label="Name" value={d.label} onChange={(v) => setD((s) => ({ ...s, label: v }))} error={err.label} maxLength={160} required />
          <TextField label="Storage key or document id" value={d.document_ref} onChange={(v) => setD((s) => ({ ...s, document_ref: v }))} error={err.document_ref} maxLength={500} required />
          <p className="text-xs text-[#64748B] sm:col-span-3">Only the reference is saved. Nothing is uploaded here.</p>
          <div className="flex gap-2 sm:col-span-3"><Btn small busy={a.busy} onClick={() => void add()}>Link</Btn><Btn small variant="secondary" onClick={() => setOpen(false)}>Cancel</Btn></div>
        </div>
      ) : null}
      {(r.data?.items.length ?? 0) === 0 ? <EmptyNote>{r.loading ? "Loading…" : "No documents linked."}</EmptyNote> : (
        <ul className="divide-y divide-[#EEF2F6] rounded-lg border border-[#E2E8F0] text-sm">
          {r.data?.items.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0"><span className="font-medium text-[#14283F]">{x.label}</span> <span className="text-xs text-[#64748B]">· {labelFor(x.doc_kind)} · {when(x.created_at)}</span><span className="block truncate text-xs text-[#64748B]">{x.document_ref}</span></span>
              {canEdit ? <Btn small variant="ghost" aria-label={`Unlink ${x.label}`} onClick={() => void remove(x.id)}><Unlink className="h-3.5 w-3.5" aria-hidden="true" />Unlink</Btn> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

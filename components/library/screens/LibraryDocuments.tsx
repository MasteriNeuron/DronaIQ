"use client";

import { useRef, useState } from "react";
import { ExternalLink, Link2, Unlink, Upload } from "lucide-react";
import { api } from "../api";
import { Banner, Btn, EmptyNote, SelectField, TextField, useAction, useResource, when } from "@/components/inventory-procurement/kit";
import { labelFor } from "@/lib/modules/inventory-procurement/ui-logic";
import { createDocumentsApi } from "@/components/documents-ui/api";
import { validateUploadFile } from "@/components/documents-ui/ui-logic";

const KINDS = ["licence_agreement", "purchase_invoice", "delivery_challan", "damage_evidence", "dispute_evidence", "cover", "other"].map((v) => ({ value: v, label: labelFor(v) }));
const REF_RE = /^m25:doc:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const docs = createDocumentsApi();

/**
 * Supporting documents for one library record (a book, a licence, an acquisition, a loan or a dispute). The files live in Documents (Module 25),
 * which keeps them private, versions them and decides who may open them. This panel stores only a Documents reference; opening a file asks Documents
 * for a short-lived link, so no storage key or private address reaches this page.
 */
export function LibraryDocuments({ entityType, entityId, canEdit, campusCode }: { entityType: "book" | "license" | "acquisition" | "loan" | "dispute"; entityId: string; canEdit: boolean; campusCode: string }) {
  const r = useResource((signal) => api.docs(entityType, entityId, { signal }), [entityType, entityId]);
  const [open, setOpen] = useState(false);
  const [d, setD] = useState({ doc_kind: "other", label: "", ref: "" });
  const [err, setErr] = useState<Record<string, string>>({});
  const file = useRef<HTMLInputElement>(null);
  const a = useAction();

  async function add() {
    const x: Record<string, string> = {};
    const f = file.current?.files?.[0] ?? null;
    if (!d.label.trim()) x.label = "Name the document.";
    if (f) { const p = validateUploadFile(f); if (p) x.file = p; }
    else if (!REF_RE.test(d.ref.trim())) x.ref = "Choose a file to upload, or paste a Documents reference (m25:doc:…).";
    setErr(x); if (Object.keys(x).length) return;
    const ok = await a.run(async () => {
      let ref = d.ref.trim();
      if (f) {
        const created = await docs.create({ title: d.label.trim(), category: "library", subject_kind: "school", visibility: "office", campus_code: campusCode, entity_type: "other", entity_id: entityId });
        await docs.upload(created.document.id, f);
        ref = `m25:doc:${created.document.id}`;
      }
      return api.linkDoc({ entity_type: entityType, entity_id: entityId, doc_kind: d.doc_kind, label: d.label.trim(), document_ref: ref });
    });
    if (ok) { setOpen(false); setD({ doc_kind: "other", label: "", ref: "" }); if (file.current) file.current.value = ""; r.reload(); }
  }
  async function remove(id: string) { const ok = await a.run(() => api.unlinkDoc(id)); if (ok) r.reload(); }
  async function show(docId: string) {
    await a.run(async () => { const u = await docs.fileUrl(docId, "preview"); window.open(u.url, "_blank", "noopener,noreferrer"); return u; });
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-[#14283F]">Supporting documents</h4>
        {canEdit && !open ? <Btn small variant="secondary" onClick={() => setOpen(true)}><Link2 className="h-3.5 w-3.5" aria-hidden="true" />Add a document</Btn> : null}
      </div>
      {a.error ? <Banner tone="error">{a.error}</Banner> : null}
      {r.error ? <Banner tone="error">{r.error}</Banner> : null}
      {open ? (
        <div className="grid gap-3 rounded-lg border border-[#E2E8F0] bg-slate-50/60 p-3 sm:grid-cols-3">
          <SelectField label="Kind" value={d.doc_kind} onChange={(v) => setD((s) => ({ ...s, doc_kind: v }))} options={KINDS} />
          <TextField label="Name" value={d.label} onChange={(v) => setD((s) => ({ ...s, label: v }))} error={err.label} maxLength={160} required />
          <div>
            <label htmlFor="lib-doc-file" className="mb-1 block text-xs font-semibold text-[#334155]">File (PDF or image, up to 15 MB)</label>
            <input id="lib-doc-file" ref={file} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="block w-full text-sm" aria-invalid={err.file ? true : undefined} />
            {err.file ? <p className="mt-1 text-xs text-red-700" role="alert">{err.file}</p> : null}
          </div>
          <div className="sm:col-span-3"><TextField label="…or a Documents reference" value={d.ref} onChange={(v) => setD((s) => ({ ...s, ref: v }))} error={err.ref} maxLength={80} placeholder="m25:doc:…" hint="Use this to link a document that is already in Documents. You can only link one you may see." /></div>
          <div className="flex gap-2 sm:col-span-3"><Btn small busy={a.busy} onClick={() => void add()}><Upload className="h-3.5 w-3.5" aria-hidden="true" />Save</Btn><Btn small variant="secondary" onClick={() => setOpen(false)}>Cancel</Btn></div>
        </div>
      ) : null}
      {(r.data?.items.length ?? 0) === 0 ? <EmptyNote>{r.loading ? "Loading…" : "No documents linked."}</EmptyNote> : (
        <ul className="divide-y divide-[#EEF2F6] rounded-lg border border-[#E2E8F0] text-sm">
          {r.data?.items.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="font-medium text-[#14283F]">{x.label}</span> <span className="text-xs text-[#64748B]">· {labelFor(x.doc_kind)} · {when(x.created_at)}</span>
                <span className="block text-xs text-[#64748B]">
                  {x.available && x.document ? (x.document.title ?? "Document") : x.ref_kind === "legacy" ? "An older reference. It cannot be opened from here; upload the file again to attach it." : "Not available to you, or no longer in Documents."}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {x.available && x.can_download && x.document?.id ? <Btn small variant="ghost" aria-label={`Open ${x.label}`} onClick={() => void show(x.document!.id!)}><ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />Open</Btn> : null}
                {canEdit ? <Btn small variant="ghost" aria-label={`Unlink ${x.label}`} onClick={() => void remove(x.id)}><Unlink className="h-3.5 w-3.5" aria-hidden="true" />Unlink</Btn> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

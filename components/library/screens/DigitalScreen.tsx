"use client";

import { useState } from "react";
import { ExternalLink, Plus } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { addDays, todayIst } from "@/lib/modules/library/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, ScreenHeader, Status, TextField, useAction, useNotice, useResource, day } from "@/components/inventory-procurement/kit";
import { BookPicker, CampusFilter, useCampuses } from "../shared";
import type { Book, Caps, DigitalResource, Licence } from "../types";
import { LibraryDocuments } from "./LibraryDocuments";

const STATE_LABEL: Record<string, string> = { valid: "Valid", inactive: "Switched off", expired: "Expired", not_started: "Not started" };

/** Digital resources and who may open them. A resource opens only while a valid licence allows that reader; each opening is counted and logged. */
export function DigitalScreen({ caps, selfView = false }: { caps: Caps; selfView?: boolean }) {
  const campuses = useCampuses(); const [campus, setCampus] = useState("");
  const r = useResource((signal) => api.digital(campus || undefined, { signal }), [campus]);
  const [adding, setAdding] = useState<Book | "pick" | null>(null); const [docs, setDocs] = useState<{ lic: Licence; res: DigitalResource } | null>(null);
  const act = useAction(); const notice = useNotice();
  async function toggle(l: Licence) { const ok = await act.run(() => api.setLicenceActive(l.id, !l.active)); if (ok) { notice.say(l.active ? "The licence was switched off. Nobody can open the resource under it." : "The licence is on again."); r.reload(); } }
  async function open(b: DigitalResource) {
    const res = await act.run(() => api.openDigital(b.book_id));
    if (res) window.open(res.url, "_blank", "noopener,noreferrer");
  }
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  const rows = r.data?.items ?? [];
  return (
    <>
      <ScreenHeader title={selfView ? "Digital library" : "Digital resources & licences"} description={selfView ? "Open a resource while the school's licence allows it. Each opening is counted against your daily limit." : "Add the licence a resource is held under, switch it off, and see how often it was opened. A resource with no valid licence cannot be opened by anyone."}
        actions={<>
          {!selfView ? <CampusFilter campuses={campuses} value={campus} onChange={setCampus} /> : null}
          {caps.manage && !selfView ? <Btn onClick={() => setAdding("pick")}><Plus className="h-4 w-4" aria-hidden="true" />Add a licence</Btn> : null}
        </>} />
      {notice.node}{act.error ? <Banner tone="error">{act.error}</Banner> : null}{r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <DataTable caption="Digital resources" loading={r.loading} rows={rows} rowKey={(x) => x.book_id}
        empty={<EmptyNote>{selfView ? "No digital resources are available to you right now." : "No digital resources yet. Catalogue a resource, then add its licence."}</EmptyNote>}
        columns={[
          { key: "t", header: "Resource", render: (x) => <span>{x.title}<span className="block text-xs font-normal text-[#64748B]">{x.author}{x.campus_id ? ` · ${campuses.name(x.campus_id)}` : ""}</span></span> },
          { key: "l", header: "Licences", render: (x) => (x.licenses.length ? (
            <ul className="space-y-1">{x.licenses.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <Status value={l.state} label={STATE_LABEL[l.state]} /><span className="font-medium text-[#14283F]">{l.license_reference}</span>
                <span className="text-[#64748B]">{day(l.starts_on)}{l.ends_on ? ` → ${day(l.ends_on)}` : " → open-ended"} · {l.max_accesses_per_user_day}/day · {l.allowed_borrower_types.join(" & ")}{l.accesses_30d !== undefined ? ` · opened ${l.accesses_30d}× in 30 days` : ""}</span>
                {caps.manage && !selfView ? <><Btn small variant="ghost" onClick={() => void toggle(l)} disabled={act.busy}>{l.active ? "Switch off" : "Switch on"}</Btn><Btn small variant="ghost" onClick={() => setDocs({ lic: l, res: x })}>Documents</Btn></> : null}
              </li>))}</ul>) : <span className="text-xs text-[#B45309]">No licence: nobody can open this</span>) },
          { key: "a", header: "", render: (x) => (selfView && x.has_resource ? <Btn small onClick={() => void open(x)} disabled={act.busy}><ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />Open</Btn> : caps.manage && !selfView ? <Btn small variant="secondary" onClick={() => setAdding({ id: x.book_id, title: x.title, author: x.author } as Book)}>Add licence</Btn> : null) },
        ]} />
      {adding ? <LicenceForm initial={adding === "pick" ? null : adding} onClose={() => setAdding(null)} onDone={(m) => { setAdding(null); notice.say(m); r.reload(); }} /> : null}
      {docs ? <Modal title={`Documents for ${docs.lic.license_reference}`} size="lg" onClose={() => setDocs(null)}><LibraryDocuments entityType="license" entityId={docs.lic.id} canEdit={caps.manage} campusCode={campuses.choices?.items.find((c) => c.id === docs.res.campus_id)?.code ?? ""} /></Modal> : null}
    </>
  );
}

function LicenceForm({ initial, onClose, onDone }: { initial: Book | null; onClose: () => void; onDone: (m: string) => void }) {
  const [book, setBook] = useState<Book | null>(initial); const [d, setD] = useState({ ref: "", starts: todayIst(), ends: addDays(todayIst(), 365), perDay: "20", students: true, staff: true });
  const [err, setErr] = useState<Record<string, string>>({}); const a = useAction();
  async function save() {
    const x: Record<string, string> = {};
    if (!book) x.book = "Choose the resource.";
    if (!d.ref.trim()) x.ref = "Enter the licence reference from the agreement.";
    if (d.ends && d.ends < d.starts) x.ends = "The licence cannot end before it starts.";
    if (!/^\d+$/.test(d.perDay) || Number(d.perDay) < 1 || Number(d.perDay) > 500) x.perDay = "Between 1 and 500 openings per person per day.";
    if (!d.students && !d.staff) x.who = "Choose who may open it.";
    setErr(x); if (Object.keys(x).length) return;
    const ok = await a.run(() => api.saveLicence(book!.id, { license_reference: d.ref.trim(), starts_on: d.starts, ends_on: d.ends || null, max_accesses_per_user_day: Number(d.perDay), allowed_borrower_types: [...(d.students ? ["student"] : []), ...(d.staff ? ["staff"] : [])] }));
    if (ok) onDone(`The licence ${d.ref.trim()} was saved for “${book!.title}”.`);
  }
  return (
    <Modal title="Add a licence" description="A licence says who may open a digital resource, and until when." onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void save()}>Save licence</Btn></>}>
      <div className="space-y-3">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <BookPicker value={book} onChange={setBook} label="Digital resource" required />{err.book ? <p className="text-xs text-[#DC2626]">{err.book}</p> : null}
        <TextField label="Licence reference" value={d.ref} onChange={(v) => setD((s) => ({ ...s, ref: v }))} error={err.ref} required maxLength={120} hint="As written in the agreement." />
        <div className="grid gap-3 sm:grid-cols-2"><TextField label="Starts on" type="date" value={d.starts} onChange={(v) => setD((s) => ({ ...s, starts: v }))} required /><TextField label="Ends on" type="date" value={d.ends} onChange={(v) => setD((s) => ({ ...s, ends: v }))} error={err.ends} hint="Empty = no end date" /></div>
        <TextField label="Openings per person per day" value={d.perDay} onChange={(v) => setD((s) => ({ ...s, perDay: v }))} error={err.perDay} inputMode="numeric" />
        <fieldset><legend className="mb-1 text-xs font-semibold text-[#334155]">Who may open it</legend>
          <label className="mr-4 inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={d.students} onChange={(e) => setD((s) => ({ ...s, students: e.target.checked }))} />Students</label>
          <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={d.staff} onChange={(e) => setD((s) => ({ ...s, staff: e.target.checked }))} />Staff</label>
          {err.who ? <p className="mt-1 text-xs text-[#DC2626]">{err.who}</p> : null}</fieldset>
      </div>
    </Modal>
  );
}

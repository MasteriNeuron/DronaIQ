"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, ScanLine } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { BOOK_CATEGORY_OPTIONS, availabilityLabel } from "@/lib/modules/library/ui-logic";
import { labelFor, newIdempotencyKey } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, ScreenHeader, SearchBox, SelectField, Status, TextField, useAction, useNotice, useResource, when } from "@/components/inventory-procurement/kit";
import { CampusFilter, ServerPager, useCampuses, useDebounced, type Campuses } from "../shared";
import type { Book, Caps, Copy } from "../types";
import { LibraryDocuments } from "./LibraryDocuments";

const PAGE = 25;
const CATEGORY_FILTER = BOOK_CATEGORY_OPTIONS.map((c) => ({ value: c.value, label: c.label }));

export function CatalogueScreen({ caps }: { caps: Caps }) {
  const campuses = useCampuses();
  const [q, setQ] = useState(""); const dq = useDebounced(q);
  const [category, setCategory] = useState(""); const [campus, setCampus] = useState(""); const [offset, setOffset] = useState(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new filter starts again at the first page
  useEffect(() => { setOffset(0); }, [dq, category, campus]);
  const r = useResource((signal) => api.books({ q: dq.trim() || undefined, category: category || undefined, campus_id: campus || undefined, limit: PAGE + 1, offset }, { signal }), [dq, category, campus, offset]);
  const [open, setOpen] = useState<string | null>(null); const [adding, setAdding] = useState(false);
  const notice = useNotice();
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  const rows = (r.data?.items ?? []).slice(0, PAGE); const more = (r.data?.items.length ?? 0) > PAGE;
  return (
    <>
      <ScreenHeader title="Catalogue" description="Search by title, author, ISBN or shelf. Open a book to see its copies, barcodes, reservations and documents."
        actions={caps.manage ? <Btn onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />Add a book</Btn> : null} />
      {notice.node}
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <div className="flex flex-wrap items-end gap-3">
        <SearchBox value={q} onChange={setQ} placeholder="Search title, author, ISBN" />
        <div className="w-44"><SelectField label="Type" value={category} onChange={setCategory} options={CATEGORY_FILTER} placeholder="All types" /></div>
        <CampusFilter campuses={campuses} value={campus} onChange={setCampus} />
      </div>
      <DataTable caption="Catalogue" loading={r.loading} rows={rows} rowKey={(b) => b.id} onRowClick={(b) => setOpen(b.id)}
        empty={<EmptyNote>{dq || category || campus ? "No book matches these filters." : caps.manage ? "The catalogue is empty. Add the first book." : "The catalogue is empty."}</EmptyNote>}
        columns={[
          { key: "t", header: "Title", render: (b) => <span>{b.title}<span className="block text-xs font-normal text-[#64748B]">{b.author}{b.isbn ? ` · ${b.isbn}` : ""}</span></span> },
          { key: "c", header: "Type", hideOnMobile: true, render: (b) => labelFor(b.category) },
          { key: "s", header: "Shelf", hideOnMobile: true, render: (b) => b.shelf_location ?? "—" },
          { key: "k", header: "Campus", hideOnMobile: true, render: (b) => campuses.name(b.campus_id) },
          { key: "a", header: "Availability", render: (b) => <Status value={b.availability_status === "available" ? "available" : b.availability_status === "reference_only" ? "reference" : "issued"} label={availabilityLabel(b)} /> },
          { key: "d", header: "Digital", hideOnMobile: true, render: (b) => (b.has_digital_resource ? "Yes" : "—") },
        ]} />
      <ServerPager total={more ? offset + PAGE + 1 : offset + rows.length} offset={offset} limit={PAGE} onOffset={setOffset} />
      {adding ? <BookForm campuses={campuses} onClose={() => setAdding(false)} onSaved={(m) => { setAdding(false); notice.say(m); r.reload(); }} /> : null}
      {open ? <BookDrawer id={open} caps={caps} campuses={campuses} onClose={() => setOpen(null)} onChanged={r.reload} /> : null}
    </>
  );
}

/** The campus a new record is for: the one a single-campus person works at, a choice for several, and optional for the whole school. */
export function useCampusPick(campuses: Campuses) {
  const c = campuses.choices;
  const [value, setValue] = useState("");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- preselect the person's campus once the list has loaded
  useEffect(() => { if (c?.default_campus_id) setValue(c.default_campus_id); }, [c?.default_campus_id]);
  const must = c?.mode === "scoped" && (c?.items.length ?? 0) > 1;
  const fixed = c?.mode === "scoped" && (c?.items.length ?? 0) === 1;
  return { value, setValue, must, fixed, missing: must && !value, choices: c };
}
export function CampusPick({ pick, error }: { pick: ReturnType<typeof useCampusPick>; error?: string }) {
  const c = pick.choices;
  if (!c || c.items.length === 0) return null;
  if (pick.fixed) return <p className="text-sm text-[#475569]">Campus: <span className="font-medium text-[#14283F]">{c.items[0]!.name}</span></p>;
  return (
    <SelectField label="Campus" value={pick.value} onChange={pick.setValue} required={pick.must} error={error} options={c.items.map((x) => ({ value: x.id, label: x.status === "suspended" ? `${x.name} (suspended)` : x.name }))}
      placeholder={pick.must ? "Choose a campus" : "Whole school (no campus)"} hint={pick.must ? "You work at more than one campus; say which one this is for." : "Leave empty for a school-level collection."} />
  );
}

function BookForm({ campuses, onClose, onSaved }: { campuses: Campuses; onClose: () => void; onSaved: (m: string) => void }) {
  const [d, setD] = useState({ title: "", author: "", isbn: "", publisher: "", category: "fiction", language: "en", shelf_location: "", total_copies: "1", is_reference_only: false });
  const [err, setErr] = useState<Record<string, string>>({});
  const pick = useCampusPick(campuses); const a = useAction();
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((s) => ({ ...s, [k]: v }));
  async function save() {
    const x: Record<string, string> = {};
    if (!d.title.trim()) x.title = "Enter the title.";
    if (!d.author.trim()) x.author = "Enter the author.";
    if (!/^\d+$/.test(d.total_copies) || Number(d.total_copies) > 50000) x.total_copies = "Enter a whole number of copies (0 to 50,000).";
    if (d.isbn.trim() && !/^[0-9Xx-]{10,17}$/.test(d.isbn.trim())) x.isbn = "An ISBN has 10 or 13 digits.";
    if (pick.missing) x.campus = "Choose a campus.";
    setErr(x); if (Object.keys(x).length) return;
    const res = await a.run(() => api.createBook({
      title: d.title.trim(), author: d.author.trim(), isbn: d.isbn.trim() || null, publisher: d.publisher.trim() || null, category: d.category, language: d.language.trim() || "en",
      shelf_location: d.shelf_location.trim() || null, total_copies: Number(d.total_copies), is_reference_only: d.is_reference_only, ...(pick.value ? { campus_id: pick.value } : {}),
    }));
    if (res) onSaved(`“${res.title}” was added with ${res.total_copies} cop${res.total_copies === 1 ? "y" : "ies"}. Each copy has its own accession number.`);
  }
  return (
    <Modal title="Add a book" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void save()}>Add book</Btn></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {a.error ? <div className="sm:col-span-2"><Banner tone="error">{a.error}</Banner></div> : null}
        <div className="sm:col-span-2"><TextField label="Title" value={d.title} onChange={(v) => set("title", v)} error={err.title} required maxLength={300} /></div>
        <TextField label="Author" value={d.author} onChange={(v) => set("author", v)} error={err.author} required maxLength={200} />
        <TextField label="ISBN" value={d.isbn} onChange={(v) => set("isbn", v)} error={err.isbn} maxLength={17} hint="Optional" />
        <TextField label="Publisher" value={d.publisher} onChange={(v) => set("publisher", v)} maxLength={200} />
        <SelectField label="Type" value={d.category} onChange={(v) => set("category", v)} options={CATEGORY_FILTER} />
        <TextField label="Shelf" value={d.shelf_location} onChange={(v) => set("shelf_location", v)} maxLength={80} placeholder="e.g. B-12" />
        <TextField label="Copies" value={d.total_copies} onChange={(v) => set("total_copies", v)} error={err.total_copies} inputMode="numeric" hint="Each copy gets its own accession number." />
        <label className="flex items-center gap-2 text-sm text-[#14283F] sm:col-span-2"><input type="checkbox" checked={d.is_reference_only} onChange={(e) => set("is_reference_only", e.target.checked)} />Reference only (read in the library, not lent)</label>
        <div className="sm:col-span-2"><CampusPick pick={pick} error={err.campus} /></div>
      </div>
    </Modal>
  );
}

type Tab = "details" | "copies" | "documents";
function BookDrawer({ id, caps, campuses, onClose, onChanged }: { id: string; caps: Caps; campuses: Campuses; onClose: () => void; onChanged: () => void }) {
  const r = useResource((signal) => api.bookDetail(id, { signal }), [id]);
  const [tab, setTab] = useState<Tab>("details");
  const d = r.data; const b = d?.book;
  const tabs: Array<[Tab, string]> = [["details", "Details"], ...(caps.manage ? [["copies", "Copies & barcodes"] as [Tab, string]] : []), ["documents", "Documents"]];
  const campusCode = d?.campus?.code ?? "";
  return (
    <Modal title={b?.title ?? "Book"} description={b ? `${b.author} · ${labelFor(b.category as string)}` : undefined} size="xl" onClose={onClose}>
      {r.error ? <Banner tone="error">{r.error}</Banner> : null}
      {!d || !b ? <p className="text-sm text-[#64748B]" role="status">Loading…</p> : (
        <div className="space-y-4">
          <div role="tablist" aria-label="Book sections" className="flex gap-1 border-b border-[#E2E8F0]">
            {tabs.map(([k, label]) => <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? "border-[#167C80] text-[#167C80]" : "border-transparent text-[#64748B] hover:text-[#14283F]"}`}>{label}</button>)}
          </div>
          {tab === "details" ? <Details d={d} caps={caps} campuses={campuses} onChanged={() => { r.reload(); onChanged(); }} /> : null}
          {tab === "copies" ? <Copies bookId={id} caps={caps} onChanged={() => { r.reload(); onChanged(); }} /> : null}
          {tab === "documents" ? <LibraryDocuments entityType="book" entityId={id} canEdit={caps.manage} campusCode={campusCode} /> : null}
        </div>
      )}
    </Modal>
  );
}

function Details({ d, caps, campuses, onChanged }: { d: NonNullable<ReturnType<typeof useResource<import("../types").BookDetail>>["data"]>; caps: Caps; campuses: Campuses; onChanged: () => void }) {
  const b = d.book as Book & { publisher?: string | null; language?: string; replacement_cost_paise?: number | null };
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ title: b.title, author: b.author, publisher: b.publisher ?? "", shelf_location: b.shelf_location ?? "", isbn: b.isbn ?? "", is_reference_only: b.is_reference_only });
  const [target, setTarget] = useState("");
  const a = useAction(); const notice = useNotice();
  const statuses = Object.entries(d.copies_by_status);
  async function save() { const ok = await a.run(() => api.updateBook(b.id, { title: f.title.trim(), author: f.author.trim(), publisher: f.publisher.trim() || null, shelf_location: f.shelf_location.trim() || null, isbn: f.isbn.trim() || null, is_reference_only: f.is_reference_only })); if (ok) { setEdit(false); onChanged(); } }
  async function assign() { const ok = await a.run(() => api.setBookCampus(b.id, target)); if (ok) { notice.say("The book and its copies now belong to that campus."); onChanged(); } }
  const canAssign = caps.approve && !b.campus_id && (campuses.choices?.items.length ?? 0) > 0;
  return (
    <div className="space-y-4">
      {notice.node}{a.error ? <Banner tone="error">{a.error}</Banner> : null}
      <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
        {[["Author", b.author], ["Publisher", b.publisher || "—"], ["ISBN", b.isbn || "—"], ["Shelf", b.shelf_location || "—"], ["Campus", d.campus?.name ?? "Whole school"], ["Language", b.language ?? "—"],
          ["Copies", `${b.available_copies} available of ${b.total_copies}`], ["On loan", String(d.active_loans)], ["Waiting to borrow", String(d.queue_length)], ["Digital resource", b.has_digital_resource ? "Yes" : "No"]]
          .map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-[#64748B]">{k}</dt><dd className="text-right font-medium text-[#14283F]">{v}</dd></div>)}
      </dl>
      {statuses.length ? <p className="text-xs text-[#64748B]">By status: {statuses.map(([k, n]) => `${n} ${k.replace(/_/g, " ")}`).join(" · ")}</p> : null}
      {caps.manage ? (
        edit ? (
          <div className="grid gap-3 rounded-lg border border-[#E2E8F0] bg-slate-50/60 p-3 sm:grid-cols-2">
            <TextField label="Title" value={f.title} onChange={(v) => setF((s) => ({ ...s, title: v }))} required />
            <TextField label="Author" value={f.author} onChange={(v) => setF((s) => ({ ...s, author: v }))} required />
            <TextField label="Publisher" value={f.publisher} onChange={(v) => setF((s) => ({ ...s, publisher: v }))} />
            <TextField label="Shelf" value={f.shelf_location} onChange={(v) => setF((s) => ({ ...s, shelf_location: v }))} />
            <TextField label="ISBN" value={f.isbn} onChange={(v) => setF((s) => ({ ...s, isbn: v }))} />
            <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" checked={f.is_reference_only} onChange={(e) => setF((s) => ({ ...s, is_reference_only: e.target.checked }))} />Reference only</label>
            <div className="flex gap-2 sm:col-span-2"><Btn small busy={a.busy} onClick={() => void save()} disabled={!f.title.trim() || !f.author.trim()}>Save changes</Btn><Btn small variant="secondary" onClick={() => setEdit(false)}>Cancel</Btn></div>
          </div>
        ) : <Btn small variant="secondary" onClick={() => setEdit(true)}>Edit details</Btn>
      ) : null}
      {canAssign ? (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
          <p className="w-full text-xs text-[#92600A]">This is a school-level book. Give it to one campus so that campus&apos;s library can lend it. It can be done once.</p>
          <div className="min-w-[12rem] flex-1"><SelectField label="Campus" value={target} onChange={setTarget} options={(campuses.choices?.items ?? []).filter((c) => c.status !== "suspended").map((c) => ({ value: c.id, label: c.name }))} placeholder="Choose a campus" /></div>
          <Btn small busy={a.busy} disabled={!target} onClick={() => void assign()}>Assign to campus</Btn>
        </div>
      ) : null}
      {!b.is_reference_only && (caps.self || !caps.manage) ? <ReserveBox bookId={b.id} title={b.title} /> : null}
    </div>
  );
}

/** A student, parent or teacher asks for the book; the library holds the next free copy for them and tells them when it is ready. */
export function ReserveBox({ bookId, title }: { bookId: string; title: string }) {
  const me = useResource((signal) => api.me({ signal }), []);
  const mine = useResource((signal) => api.reservations({ book_id: bookId, limit: 20 }, { signal }), [bookId]);
  const [who, setWho] = useState(""); const a = useAction(); const notice = useNotice();
  const people = [...(me.data?.students ?? []).map((s) => ({ key: `student:${s.id}`, label: s.name })), ...(me.data?.staff ? [{ key: `staff:${me.data.staff.id}`, label: me.data.staff.name }] : [])];
  const chosen = who || (people.length === 1 ? people[0]!.key : "");
  const active = (mine.data?.items ?? []).filter((x) => x.status === "queued" || x.status === "ready_for_pickup");
  async function reserve() {
    const [type, id] = chosen.split(":");
    const res = await a.run(() => api.reserve({ book_id: bookId, borrower_type: type, student_id: type === "student" ? id : null, staff_id: type === "staff" ? id : null }, newIdempotencyKey("reserve")));
    if (res) { notice.say(`“${title}” is reserved. You will be told when it is ready to collect.`); mine.reload(); }
  }
  if (me.error) return <Banner tone="warning">{me.error}</Banner>;
  if (!me.loading && people.length === 0) return <p className="text-xs text-[#64748B]">There is no verified borrower on your account, so this book cannot be reserved from here. Ask the library office.</p>;
  return (
    <div className="space-y-2 rounded-lg border border-[#E2E8F0] p-3">
      {notice.node}{a.error ? <Banner tone="error">{a.error}</Banner> : null}
      {active.length ? <p className="text-sm text-[#14283F]">{active.map((x) => `${x.borrower_name ?? "You"}: ${x.status === "ready_for_pickup" ? "ready to collect" : `place ${x.queue_position ?? "—"} in the queue`}`).join(" · ")}</p> : <p className="text-sm text-[#475569]">Want “{title}”? Reserve it and the library will hold a copy for you.</p>}
      <div className="flex flex-wrap items-end gap-2">
        {people.length > 1 ? <div className="min-w-[12rem]"><SelectField label="Reserve for" value={who} onChange={setWho} options={people.map((p) => ({ value: p.key, label: p.label }))} placeholder="Choose" /></div> : null}
        <Btn busy={a.busy} disabled={!chosen} onClick={() => void reserve()}>Reserve</Btn>
      </div>
    </div>
  );
}

function Copies({ bookId, caps, onChanged }: { bookId: string; caps: Caps; onChanged: () => void }) {
  const r = useResource((signal) => api.copies(bookId, { signal }), [bookId]);
  const [adding, setAdding] = useState(false); const [status, setStatus] = useState<Copy | null>(null); const [count, setCount] = useState(false);
  const notice = useNotice();
  const rows = r.data?.items ?? [];
  const after = (m: string) => { notice.say(m); r.reload(); onChanged(); };
  return (
    <div className="space-y-3">
      {notice.node}{r.error ? <Banner tone="error">{r.error}</Banner> : null}
      <div className="flex flex-wrap gap-2">
        {caps.manage ? <Btn small variant="secondary" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add a copy</Btn> : null}
        {caps.manage ? <Btn small variant="secondary" onClick={() => setCount(true)}><ScanLine className="h-3.5 w-3.5" aria-hidden="true" />Count the shelf</Btn> : null}
      </div>
      <DataTable caption="Copies" loading={r.loading} rows={rows} rowKey={(c) => c.id} empty={<EmptyNote>This book has no physical copies. Add a copy, or catalogue it as a digital resource.</EmptyNote>}
        columns={[
          { key: "a", header: "Accession", render: (c) => <span className="font-mono text-xs">{c.accession_no}</span> },
          { key: "b", header: "Barcode", hideOnMobile: true, render: (c) => <span className="font-mono text-xs">{c.barcode ?? "—"}</span> },
          { key: "s", header: "Status", render: (c) => <Status value={c.status} /> },
          { key: "l", header: "On loan", render: (c) => (c.loan ? `due ${c.loan.due_on}` : "—") },
          { key: "v", header: "Last checked", hideOnMobile: true, render: (c) => when(c.last_verified_at) },
          { key: "x", header: "", render: (c) => (caps.manage && !c.loan ? <Btn small variant="ghost" onClick={() => setStatus(c)}>Change status</Btn> : null) },
        ]} />
      {adding ? <AddCopy bookId={bookId} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); after("The copy was added."); }} /> : null}
      {status ? <CopyStatus bookId={bookId} copy={status} onClose={() => setStatus(null)} onSaved={() => { setStatus(null); after("The copy's status was changed."); }} /> : null}
      {count ? <Stocktake bookId={bookId} onClose={() => setCount(false)} onDone={() => { r.reload(); onChanged(); }} /> : null}
    </div>
  );
}

function AddCopy({ bookId, onClose, onSaved }: { bookId: string; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState({ accession_no: "", barcode: "", shelf_location: "" }); const [err, setErr] = useState(""); const a = useAction();
  async function save() {
    if (!d.accession_no.trim()) { setErr("Enter the accession number written in the book."); return; }
    setErr("");
    const ok = await a.run(() => api.addCopy(bookId, { accession_no: d.accession_no.trim(), barcode: d.barcode.trim() || null, shelf_location: d.shelf_location.trim() || null }));
    if (ok) onSaved();
  }
  return (
    <Modal title="Add a copy" size="sm" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void save()}>Add copy</Btn></>}>
      <div className="space-y-3">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <TextField label="Accession number" value={d.accession_no} onChange={(v) => setD((s) => ({ ...s, accession_no: v }))} error={err} required maxLength={60} />
        <TextField label="Barcode" value={d.barcode} onChange={(v) => setD((s) => ({ ...s, barcode: v }))} maxLength={60} hint="Scan the sticker, or leave empty to use the accession number." />
        <TextField label="Shelf" value={d.shelf_location} onChange={(v) => setD((s) => ({ ...s, shelf_location: v }))} maxLength={80} />
      </div>
    </Modal>
  );
}

const COPY_STATUS = ["available", "lost", "damaged", "missing", "retired"].map((v) => ({ value: v, label: labelFor(v) }));
function CopyStatus({ bookId, copy, onClose, onSaved }: { bookId: string; copy: Copy; onClose: () => void; onSaved: () => void }) {
  const [status, setStatus] = useState(copy.status === "available" ? "damaged" : "available"); const [reason, setReason] = useState(""); const [err, setErr] = useState(""); const a = useAction();
  async function save() {
    if (reason.trim().length < 3) { setErr("Say why, in a few words. It is kept in the audit trail."); return; }
    setErr(""); const ok = await a.run(() => api.setCopyStatus(bookId, copy.id, { status, reason: reason.trim() })); if (ok) onSaved();
  }
  return (
    <Modal title={`Change status of ${copy.accession_no}`} size="sm" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void save()}>Save</Btn></>}>
      <div className="space-y-3">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <SelectField label="New status" value={status} onChange={setStatus} options={COPY_STATUS} />
        <TextField label="Reason" value={reason} onChange={setReason} error={err} required maxLength={400} />
      </div>
    </Modal>
  );
}

function Stocktake({ bookId, onClose, onDone }: { bookId: string; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState(""); const a = useAction(); const [res, setRes] = useState<Record<string, unknown> | null>(null);
  const list = useMemo(() => [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))], [text]);
  async function run() { const x = await a.run(() => api.stocktake(bookId, list)); if (x) { setRes(x); onDone(); } }
  return (
    <Modal title="Count the shelf" description="Scan or type every accession number you find on the shelf for this book. Copies that are not on the list and not on loan are flagged for checking." onClose={onClose}
      footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn busy={a.busy} onClick={() => void run()} disabled={list.length === 0}>Record count ({list.length})</Btn></>}>
      <div className="space-y-3">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <label htmlFor="shelf-count" className="block text-xs font-semibold text-[#334155]">Accession numbers</label>
        <textarea id="shelf-count" className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 font-mono text-xs" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="One per line, or separated by commas" />
        {res ? <Banner tone="info">Count recorded. {JSON.stringify(res).length > 2 ? "Any differences are listed under Audit & stock." : ""}</Banner> : null}
      </div>
    </Modal>
  );
}


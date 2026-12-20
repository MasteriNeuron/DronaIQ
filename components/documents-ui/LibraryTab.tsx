"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Download, Eye, FilePlus2, Search, Upload } from "lucide-react";
import { ApiFailure, type Doc, type DocDetail, type DocumentsApi } from "./api";
import { Badge, Button, Card, Drawer, Empty, ErrorBanner, Field, INPUT, Skeleton } from "./kit";
import { CATEGORY_LABELS, VISIBILITY_LABELS, expiryBadge, formatBytes, friendlyError, todayInIndia, validateUploadFile } from "./ui-logic";
import { DOC_CATEGORIES } from "@/lib/modules/documents/schemas";

type Person = { id: string; name: string; sub?: string };
const msg = (e: unknown) => (e instanceof ApiFailure ? (e.code === "invalid_file" || e.code === "network" || e.code === "storage_rejected" ? (e.detail ?? e.code) : friendlyError(e.code, e.detail)) : "Something went wrong.");

export function LibraryTab({ api, mode, canManage, today = todayInIndia() }: { api: DocumentsApi; mode: "office" | "family"; canManage: boolean; today?: string }) {
  const [filters, setFilters] = useState({ q: "", category: "", status: "active", expiring: "" });
  const [state, setState] = useState<{ loading: boolean; error: string | null; items: Doc[]; total: number }>({ loading: true, error: null, items: [], total: 0 });
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const r = await api.list({ q: filters.q.trim() || undefined, category: filters.category || undefined, status: filters.status, expiring_within_days: filters.expiring || undefined, limit: 100 });
      if (mine === seq.current) setState({ loading: false, error: null, items: r.items, total: r.total });
    } catch (e) { if (mine === seq.current) setState({ loading: false, error: msg(e), items: [], total: 0 }); }
  }, [api, filters]);
  useEffect(() => { const t = setTimeout(() => void load(), filters.q ? 250 : 0); return () => clearTimeout(t); }, [load, filters.q]);

  return (
    <div className="space-y-4">
      <Card title={mode === "family" ? "Documents shared with you" : "Document library"} description={mode === "family" ? "Only documents the school has made available to you appear here." : "Private by default. Every open and download is logged."}
        action={canManage ? <Button onClick={() => setAdding(true)}><FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />Add document</Button> : undefined}>
        <form className="grid gap-3 sm:grid-cols-4" role="search" onSubmit={(e) => e.preventDefault()}>
          <Field label="Search">{(id) => <div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#94A3B8]" aria-hidden="true" /><input id={id} value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Title or tag" className={`${INPUT} pl-9`} /></div>}</Field>
          <Field label="Category">{(id) => <select id={id} value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} className={INPUT}><option value="">All categories</option>{DOC_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}</select>}</Field>
          <Field label="Expiry">{(id) => <select id={id} value={filters.expiring} onChange={(e) => setFilters({ ...filters, expiring: e.target.value })} className={INPUT}><option value="">Any</option><option value="30">Within 30 days</option><option value="90">Within 90 days</option><option value="0">Expired or today</option></select>}</Field>
          <Field label="Show">{(id) => <select id={id} value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className={INPUT}><option value="active">Active</option><option value="archived">Archived</option></select>}</Field>
        </form>
      </Card>

      {state.error ? <ErrorBanner message={state.error} onRetry={load} /> : null}
      {state.loading ? <Skeleton /> : state.items.length === 0 && !state.error ? (
        <Empty title={filters.q || filters.category || filters.expiring ? "No documents match" : "No documents yet"} message={mode === "family" ? "When the school shares a document with you it will show up here." : "Add the first document, or change the filters."}
          action={canManage && !filters.q ? <Button onClick={() => setAdding(true)}>Add document</Button> : undefined} />
      ) : (
        <div className="overflow-x-auto rounded-3xl border border-[#E1EAE6] bg-white">
          <table className="w-full min-w-[640px] text-left text-xs">
            <caption className="sr-only">Documents</caption>
            <thead className="bg-[#F8FAFC] text-[11px] uppercase tracking-wide text-[#64748B]"><tr><th scope="col" className="px-4 py-3">Title</th><th scope="col" className="px-4 py-3">Category</th><th scope="col" className="px-4 py-3">File</th><th scope="col" className="px-4 py-3">Expiry</th><th scope="col" className="px-4 py-3"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{state.items.map((d) => {
              const ex = expiryBadge(d.expires_on, today);
              return (
                <tr key={d.id} className="border-t border-[#EEF2F6] hover:bg-[#F8FAFC]">
                  <td className="px-4 py-3 font-semibold text-[#202B45]">{d.title}{d.certificate_id ? <span className="ml-2"><Badge tone="ok">Certificate</Badge></span> : null}</td>
                  <td className="px-4 py-3">{CATEGORY_LABELS[d.category] ?? d.category}</td>
                  <td className="px-4 py-3 text-[#64748B]">{d.current ? `v${d.current.version_no} · ${formatBytes(d.current.size_bytes)}` : <Badge tone="warn">No file yet</Badge>}</td>
                  <td className="px-4 py-3">{ex ? <Badge tone={ex.tone}>{ex.label}</Badge> : <span className="text-[#94A3B8]">—</span>}</td>
                  <td className="px-4 py-3 text-right"><Button variant="ghost" onClick={() => setOpen(d.id)} aria-label={`Open ${d.title}`}>Open</Button></td>
                </tr>
              );
            })}</tbody>
          </table>
          <p className="border-t border-[#EEF2F6] px-4 py-2 text-[11px] text-[#64748B]">{state.total} document{state.total === 1 ? "" : "s"}</p>
        </div>
      )}

      {open ? <DocumentDrawer api={api} id={open} mode={mode} today={today} onClose={() => setOpen(null)} onChanged={load} /> : null}
      {adding ? <AddDocumentDrawer api={api} mode={mode} onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); void load(); setOpen(id); }} /> : null}
    </div>
  );
}

function DocumentDrawer({ api, id, mode, today, onClose, onChanged }: { api: DocumentsApi; id: string; mode: "office" | "family"; today: string; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<DocDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [newExpiry, setNewExpiry] = useState("");

  const load = useCallback(async () => { try { setD(await api.detail(id)); setError(null); } catch (e) { setError(msg(e)); } }, [api, id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount and when the filters change
  useEffect(() => { void load(); }, [load]);

  const act = async (name: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(name); setError(null); setNote(null);
    try { await fn(); if (done) setNote(done); await load(); onChanged(); } catch (e) { setError(msg(e)); } finally { setBusy(null); }
  };
  const openFile = (purpose: "preview" | "download", version?: number) => act(`${purpose}${version ?? ""}`, async () => {
    const r = await api.fileUrl(id, purpose, version);
    window.open(r.url, "_blank", "noopener,noreferrer");
  });
  const replace = () => {
    const f = fileRef.current?.files?.[0];
    if (!f) { setError("Choose a file first."); return; }
    void act("upload", async () => { await api.upload(id, f, { newExpiresOn: newExpiry || null }); if (fileRef.current) fileRef.current.value = ""; setNewExpiry(""); }, "New version is live. The previous one is kept in the history.");
  };

  const doc = d?.document;
  const ex = doc ? expiryBadge(doc.expires_on, today) : null;
  return (
    <Drawer title={doc?.title ?? "Document"} onClose={onClose}>
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {note ? <p role="status" className="mb-3 rounded-xl bg-[#E2F8EF] px-3 py-2 text-xs text-[#0F746C]">{note}</p> : null}
      {!d && !error ? <Skeleton rows={5} /> : null}
      {d && doc ? (
        <div className="space-y-5">
          {d.access.certificate_revoked ? <p role="alert" className="rounded-xl bg-[#FEE2E2] px-3 py-2 text-xs font-semibold text-[#B91C1C]">This certificate has been revoked. It is not valid and must not be relied on.</p> : null}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            <dt className="text-[#64748B]">Category</dt><dd className="font-semibold">{CATEGORY_LABELS[doc.category] ?? doc.category}</dd>
            <dt className="text-[#64748B]">Visible to</dt><dd className="font-semibold">{VISIBILITY_LABELS[doc.visibility] ?? doc.visibility}</dd>
            <dt className="text-[#64748B]">Reference</dt><dd className="break-all font-mono text-[11px]">{doc.ref}</dd>
            {doc.tags.length ? <><dt className="text-[#64748B]">Tags</dt><dd>{doc.tags.join(", ")}</dd></> : null}
            {ex ? <><dt className="text-[#64748B]">Expiry</dt><dd><Badge tone={ex.tone}>{ex.label}</Badge></dd></> : null}
          </dl>

          {doc.current ? (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => openFile("preview")} busy={busy === "preview"} disabled={!d.access.can_download}><Eye className="h-3.5 w-3.5" aria-hidden="true" />Preview</Button>
              <Button variant="ghost" onClick={() => openFile("download")} busy={busy === "download"} disabled={!d.access.can_download}><Download className="h-3.5 w-3.5" aria-hidden="true" />Download</Button>
            </div>
          ) : <p className="text-xs text-[#64748B]">No file has been uploaded yet.</p>}
          {!d.access.can_download && doc.current ? <p className="text-xs text-[#64748B]">You can see this record but not open the file.</p> : null}

          {d.access.can_manage && !doc.certificate_id && doc.status === "active" ? (
            <Card title={doc.current ? "Upload a new version" : "Upload the file"} description="PDF, PNG, JPEG or WebP, up to 15 MB. Earlier versions are kept.">
              <div className="space-y-3">
                <Field label="File">{(fid) => <input id={fid} ref={fileRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className={INPUT} />}</Field>
                <Field label="New expiry date (optional)" hint="Set this when the new file renews the document.">{(fid) => <input id={fid} type="date" value={newExpiry} onChange={(e) => setNewExpiry(e.target.value)} className={INPUT} />}</Field>
                <Button onClick={replace} busy={busy === "upload"}><Upload className="h-3.5 w-3.5" aria-hidden="true" />{doc.current ? "Upload new version" : "Upload"}</Button>
              </div>
            </Card>
          ) : null}

          {d.access.can_manage && d.versions.length ? (
            <Card title="Version history">
              <ul className="divide-y divide-[#EEF2F6] text-xs">{d.versions.map((v) => (
                <li key={v.version_no} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span><strong>v{v.version_no}</strong> · {formatBytes(v.size_bytes)} · {new Date(v.created_at).toLocaleDateString("en-IN")} <Badge tone={v.status === "active" ? "ok" : "neutral"}>{v.status === "active" ? "Current" : "Replaced"}</Badge></span>
                  <Button variant="ghost" onClick={() => openFile("download", v.version_no)} busy={busy === `download${v.version_no}`}>Download</Button>
                </li>))}</ul>
            </Card>
          ) : null}

          {d.access.can_share && mode === "office" ? <ShareCard api={api} detail={d} busy={busy} act={act} /> : null}

          {d.access.can_manage ? (
            <div className="flex flex-wrap gap-2 border-t border-[#EEF2F6] pt-4">
              {doc.status === "active" ? <Button variant="ghost" onClick={() => act("archive", () => api.setStatus(id, "archived"))} busy={busy === "archive"} disabled={Boolean(doc.certificate_id)}>Archive</Button> : <Button variant="ghost" onClick={() => act("restore", () => api.setStatus(id, "active"))} busy={busy === "restore"}>Restore</Button>}
            </div>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  );
}

function ShareCard({ api, detail, busy, act }: { api: DocumentsApi; detail: DocDetail; busy: string | null; act: (n: string, f: () => Promise<unknown>, d?: string) => Promise<void> }) {
  const [to, setTo] = useState(""), [days, setDays] = useState(14), [dl, setDl] = useState(true);
  const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(to.trim());
  return (
    <Card title="Share with a colleague" description="Gives one named person access for a limited time. Guardians are reached through the student's record, not shared individually.">
      <div className="space-y-3">
        <Field label="Their user ID" hint="Copy it from the staff directory." error={to && !valid ? "That is not a valid user ID." : null}>{(id, d) => <input id={id} aria-describedby={d} value={to} onChange={(e) => setTo(e.target.value)} className={INPUT} spellCheck={false} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Access for (days)">{(id) => <input id={id} type="number" min={1} max={365} value={days} onChange={(e) => setDays(Math.min(365, Math.max(1, Number(e.target.value) || 1)))} className={INPUT} />}</Field>
          <label className="flex items-end gap-2 pb-2 text-xs"><input type="checkbox" checked={dl} onChange={(e) => setDl(e.target.checked)} />Allow download</label>
        </div>
        <Button onClick={() => act("share", () => api.share(detail.document.id, { grantee_user_id: to.trim(), can_download: dl, ttl_days: days }).then(() => setTo("")), "Shared.")} busy={busy === "share"} disabled={!valid}>Share</Button>
      </div>
      {detail.shares.length ? (
        <ul className="mt-4 divide-y divide-[#EEF2F6] text-xs">{detail.shares.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-2 py-2"><span className="min-w-0 break-all">{s.grantee_user_id.slice(0, 8)}… · until {new Date(s.expires_at).toLocaleDateString("en-IN")} · {s.can_download ? "can download" : "view only"}</span>
            <Button variant="ghost" onClick={() => act(`rv${s.id}`, () => api.revokeShare(detail.document.id, s.id), "Access withdrawn.")} busy={busy === `rv${s.id}`}>Withdraw</Button></li>))}</ul>
      ) : null}
    </Card>
  );
}

function AddDocumentDrawer({ api, mode, onClose, onDone }: { api: DocumentsApi; mode: "office" | "family"; onClose: () => void; onDone: (id: string) => void }) {
  const [f, setF] = useState({ title: "", category: mode === "family" ? "identity" : "general", subject_kind: mode === "family" ? "student" : "school", subject_id: "", visibility: mode === "family" ? "office" : "private", expires_on: "", tags: "" });
  const [people, setPeople] = useState<Person[]>([]);
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount and when the filters change
    if (f.subject_kind !== "student" && f.subject_kind !== "staff") { setPeople([]); return; }
    const url = mode === "family" ? "/api/v1/guardians/me/children" : f.subject_kind === "student" ? `/api/v1/students?q=${encodeURIComponent(q)}&limit=20` : `/api/v1/staff?q=${encodeURIComponent(q)}&limit=20`;
    const t = setTimeout(() => { fetch(url, { credentials: "same-origin" }).then((r) => r.json()).then((j: { items?: { id: string; full_name: string; admission_no?: string; employee_code?: string }[] }) => setPeople((j.items ?? []).map((p) => ({ id: p.id, name: p.full_name, sub: p.admission_no ?? p.employee_code })))).catch(() => setPeople([])); }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [f.subject_kind, q, mode]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    const fe: Record<string, string> = {};
    if (!f.title.trim()) fe.title = "Give the document a title.";
    if ((f.subject_kind === "student" || f.subject_kind === "staff") && !f.subject_id) fe.subject = "Choose who this is about.";
    if (file) { const p = validateUploadFile(file); if (p) fe.file = p; } else fe.file = "Choose the file to upload.";
    setFieldErr(fe); if (Object.keys(fe).length) return;
    setBusy(true); setErr(null);
    try {
      const created = await api.create({ title: f.title.trim(), category: f.category, subject_kind: f.subject_kind, subject_id: f.subject_id || null, visibility: f.visibility, expires_on: f.expires_on || null, tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10), idempotency_key: `ui-${crypto.randomUUID()}` });
      try { await api.upload(created.document.id, file!); } catch (ue) { setErr(`The record was created but the file did not upload: ${msg(ue)} Open it from the list to try again.`); onDone(created.document.id); return; }
      onDone(created.document.id);
    } catch (ex) { setErr(msg(ex)); } finally { setBusy(false); }
  };

  return (
    <Drawer title="Add a document" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {err ? <ErrorBanner message={err} /> : null}
        <Field label="Title" error={fieldErr.title}>{(id, d) => <input id={id} aria-describedby={d} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={INPUT} maxLength={200} />}</Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category">{(id) => <select id={id} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className={INPUT}>{DOC_CATEGORIES.filter((c) => c !== "certificate" && (mode === "office" || ["identity", "medical", "transfer", "general"].includes(c))).map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}</select>}</Field>
          {mode === "office" ? <Field label="About">{(id) => <select id={id} value={f.subject_kind} onChange={(e) => setF({ ...f, subject_kind: e.target.value, subject_id: "", visibility: "private" })} className={INPUT}><option value="school">The school</option><option value="student">A student</option><option value="staff">A staff member</option><option value="vendor">A vendor</option><option value="asset">An asset</option><option value="procurement">A purchase</option></select>}</Field> : null}
        </div>
        {f.subject_kind === "student" || f.subject_kind === "staff" ? (
          <Field label={f.subject_kind === "student" ? "Student" : "Staff member"} error={fieldErr.subject}>{(id, d) => (
            <div className="space-y-2">
              {mode === "office" ? <input aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or number" className={INPUT} /> : null}
              <select id={id} aria-describedby={d} value={f.subject_id} onChange={(e) => setF({ ...f, subject_id: e.target.value })} className={INPUT}><option value="">Choose…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.sub ? ` (${p.sub})` : ""}</option>)}</select>
            </div>)}</Field>
        ) : null}
        {mode === "office" ? (
          <Field label="Who can see it" hint="Private is the default. Family visibility lets verified guardians of the student open it.">{(id) => (
            <select id={id} value={f.visibility} onChange={(e) => setF({ ...f, visibility: e.target.value })} className={INPUT}>
              <option value="private">{VISIBILITY_LABELS.private}</option><option value="office">{VISIBILITY_LABELS.office}</option>
              {f.subject_kind === "student" || f.subject_kind === "staff" ? <option value="subject">{VISIBILITY_LABELS.subject}</option> : null}
              {f.subject_kind === "student" ? <option value="guardian">{VISIBILITY_LABELS.guardian}</option> : null}
            </select>)}</Field>
        ) : <p className="rounded-xl bg-[#F1F5F9] px-3 py-2 text-xs text-[#475569]">Your upload goes to the school office. You and the office can see it.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Expiry date (optional)">{(id) => <input id={id} type="date" value={f.expires_on} onChange={(e) => setF({ ...f, expires_on: e.target.value })} className={INPUT} />}</Field>
          <Field label="Tags (comma separated)">{(id) => <input id={id} value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} className={INPUT} />}</Field>
        </div>
        <Field label="File" hint="PDF, PNG, JPEG or WebP, up to 15 MB." error={fieldErr.file}>{(id, d) => <input id={id} aria-describedby={d} ref={fileRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className={INPUT} />}</Field>
        <div className="flex gap-2"><Button onClick={() => undefined} type="submit" busy={busy}>Save and upload</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
      </form>
    </Drawer>
  );
}

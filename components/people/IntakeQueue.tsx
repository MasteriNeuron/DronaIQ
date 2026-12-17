"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Badge, Card, btnGhost, btnGold, btnPrimary, inputCls } from "@/components/admin/ui";

/**
 * Student details sent by families, and the two checks before they become student records:
 *   1. the class teacher (or office) checks and may correct them -> "Checked by teacher"
 *   2. the principal or office, a different person, approves with the admission number -> in the student register.
 * Used in the staff console (People) and the teacher workspace. Every call goes to /api/v1/student-intake.
 */
type Status = "submitted" | "verified" | "approved" | "rejected";
type Sub = { id: string; section_id: string; status: Status; data: Record<string, Record<string, string> | string | boolean>; verified_by: string | null; reject_reason: string | null; created_at: string };
type Res<T> = { ok: true; data: T } | { ok: false; error: string; message?: string };

const LABEL: Record<Status, string> = { submitted: "New", verified: "Checked by teacher", approved: "In student register", rejected: "Not accepted" };
const TONE: Record<Status, "neutral" | "warn" | "ok" | "bad"> = { submitted: "warn", verified: "neutral", approved: "ok", rejected: "bad" };
const FIELD: Record<string, string> = {
  "student.full_name": "Student name", "student.dob": "Date of birth", "student.gender": "Gender", "student.blood_group": "Blood group", "student.category": "Category",
  "student.previous_school": "Previous school", "student.medical_notes": "Health notes", "father.name": "Father", "father.phone": "Father's mobile", "father.email": "Father's email",
  "father.occupation": "Father's occupation", "mother.name": "Mother", "mother.phone": "Mother's mobile", "mother.email": "Mother's email", "mother.occupation": "Mother's occupation",
  "guardian.name": "Guardian", "guardian.relationship": "Guardian relation", "guardian.phone": "Guardian's mobile", "guardian.email": "Guardian's email", "primary": "Call first",
  "address.line1": "House and street", "address.area": "Area", "address.city": "City", "address.state": "State", "address.pin": "PIN",
};
const MESSAGES: Record<string, string> = { forbidden: "Your role can't do this.", not_verified: "The class teacher must check these details first.", same_person: "A second person must approve what you checked.", conflict: "That admission number is already used, or this form was already handled." };

function useApi(tenantId: string) {
  return useCallback(async <T,>(path: string, init?: RequestInit): Promise<Res<T>> => {
    try {
      const r = await fetch(path, { ...init, cache: "no-store", headers: { "Content-Type": "application/json", "x-tenant-id": tenantId } });
      const b = await r.json().catch(() => ({})) as { error?: string; message?: string; issues?: { path: string; message: string }[] };
      if (r.ok) return { ok: true, data: b as T };
      const issue = b.issues?.[0];
      return { ok: false, error: b.error ?? "server_error", message: b.message ?? (issue ? `${FIELD[issue.path] ?? issue.path}: ${issue.message}` : MESSAGES[b.error ?? ""] ?? "Something went wrong. Please try again.") };
    } catch { return { ok: false, error: "offline", message: "You seem to be offline." }; }
  }, [tenantId]);
}

const SHOW: Record<string, string> = { male: "Boy", female: "Girl", other: "Other", father: "Father", mother: "Mother", guardian: "Guardian", general: "General", obc: "OBC", sc: "SC", st: "ST", ews: "EWS" };
const flat = (d: Sub["data"]) => {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(d)) {
    if (k === "consent") continue;
    if (v && typeof v === "object") for (const [k2, v2] of Object.entries(v)) { if (v2) out.push([`${k}.${k2}`, String(v2)]); }
    else if (v) out.push([k, String(v)]);
  }
  return out;
};

export function IntakeQueue({ tenantId, canApprove, title = "Student details from families" }: { tenantId: string; canApprove: boolean; title?: string }) {
  const api = useApi(tenantId);
  const [sections, setSections] = useState<{ id: string; label: string }[]>([]);
  const [rows, setRows] = useState<Sub[] | null>(null);
  const [filter, setFilter] = useState<Status | "all">(canApprove ? "verified" : "submitted");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState<{ section: string; url: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, q] = await Promise.all([api<{ items: { id: string; label: string }[] }>("/api/v1/student-intake/sections"), api<{ items: Sub[] }>(`/api/v1/student-intake${filter === "all" ? "" : `?status=${filter}`}`)]);
    if (s.ok) setSections(s.data.items);
    setRows(q.ok ? q.data.items : []);
    if (!q.ok) setMsg({ ok: false, text: q.message ?? "Could not load." });
  }, [api, filter]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount and when the filter changes
  useEffect(() => { void load(); }, [load]);
  const label = useMemo(() => new Map(sections.map((s) => [s.id, s.label])), [sections]);

  async function makeLink(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const sid = String(new FormData(e.currentTarget).get("section") ?? "");
    const r = await api<{ url: string }>("/api/v1/student-intake/links", { method: "POST", body: JSON.stringify({ section_id: sid }) });
    if (r.ok) { setLink({ section: label.get(sid) ?? "", url: r.data.url }); setMsg(null); } else setMsg({ ok: false, text: r.message ?? "Could not make the link." });
  }

  async function act(id: string, action: "verify" | "reject" | "approve", body: object, done: string) {
    const r = await api(`/api/v1/student-intake/${id}/${action}`, { method: "POST", body: JSON.stringify(body) });
    setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.message ?? "Could not save." });
    if (r.ok) { setOpen(null); await load(); }
  }

  const share = link ? `Dear parents, please fill in your child's details for ${link.section}. It takes about five minutes: ${link.url}` : "";

  return (
    <div className="space-y-4">
      <Card title="Ask families for student details">
        {sections.length === 0 ? <p className="text-sm text-adm-mute">You are not the class teacher of any section yet. The principal can assign you in Students &amp; Staff → Staff.</p> : (
          <form onSubmit={makeLink} className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-medium text-adm-ink">Section
              <select name="section" required className={`${inputCls} mt-1 min-w-[12rem]`} defaultValue="">
                <option value="" disabled>Choose a section</option>
                {sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
            <button type="submit" className={btnPrimary}>Make a form link</button>
          </form>
        )}
        {link ? (
          <div className="mt-4 space-y-2 rounded-xl border border-adm-gold/50 bg-amber-50/60 p-4" role="status">
            <p className="text-sm font-semibold text-adm-navy">Form link for {link.section} (works for 30 days)</p>
            <code className="block truncate rounded-md border border-adm-line bg-white px-2 py-1.5 text-xs">{link.url}</code>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnGhost} onClick={() => void navigator.clipboard?.writeText(link.url)}>Copy link</button>
              <a className={btnGold} href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
            </div>
            <p className="text-xs text-adm-mute">Send it to the class WhatsApp group. Each family fills one form per child. Nothing is saved to the student register until you check it and the office approves it.</p>
          </div>
        ) : null}
      </Card>

      {msg ? <p role={msg.ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p> : null}

      <Card title={title} action={<a className={btnGhost} href={`/api/v1/student-intake/export${filter === "all" ? "" : `?status=${filter}`}`}>Download for Excel</a>}>
        <div role="tablist" aria-label="Show" className="mb-3 flex flex-wrap gap-2">
          {(["submitted", "verified", "approved", "rejected", "all"] as const).map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
              className={`rounded-full px-3 py-1 text-sm font-semibold ${filter === f ? "bg-adm-navy text-white" : "border border-adm-line bg-white text-adm-ink hover:bg-adm-canvas"}`}>{f === "all" ? "All" : LABEL[f]}</button>
          ))}
        </div>
        {rows === null ? <p className="text-sm text-adm-mute">Loading…</p> : rows.length === 0 ? <p className="text-sm text-adm-mute">Nothing here.</p> : (
          <ul className="divide-y divide-adm-line">
            {rows.map((r) => {
              const st = r.data.student as Record<string, string>;
              const isOpen = open === r.id;
              return (
                <li key={r.id} className="py-3">
                  <button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)}>
                    <span className="font-medium text-adm-ink">{st?.full_name ?? "Unnamed"}</span>
                    <span className="text-sm text-adm-mute">{label.get(r.section_id) ?? ""}</span>
                    <Badge tone={TONE[r.status]}>{LABEL[r.status]}</Badge>
                    <span className="ml-auto text-xs text-adm-mute">{new Date(r.created_at).toLocaleDateString("en-IN")}</span>
                  </button>
                  {isOpen ? <Detail row={r} canApprove={canApprove} act={act} /> : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Detail({ row, canApprove, act }: { row: Sub; canApprove: boolean; act: (id: string, a: "verify" | "reject" | "approve", b: object, done: string) => Promise<void> }) {
  const [edit, setEdit] = useState(false);
  const fields = flat(row.data);
  const editable = row.status === "submitted" || row.status === "verified";

  function collect(f: FormData) {
    const out: Record<string, unknown> = { consent: true };
    for (const [k, v] of f.entries()) {
      const val = String(v).trim();
      const [a, b] = k.split(".");
      if (b) out[a!] = { ...((out[a!] as object) ?? {}), ...(val ? { [b]: val } : {}) };
      else if (val) out[a!] = val;
    }
    for (const p of ["father", "mother", "guardian"]) out[p] ??= {};
    return out;
  }
  const all = Object.keys(FIELD);

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-adm-line bg-adm-canvas p-4">
      {edit ? (
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void act(row.id, "verify", { data: collect(new FormData(e.currentTarget)) }, "Corrected and marked as checked."); }}>
          {all.map((k) => {
            const cur = fields.find(([f]) => f === k)?.[1] ?? "";
            return <label key={k} className="block text-xs font-medium text-adm-mute">{FIELD[k]}<input name={k} defaultValue={cur} className={`${inputCls} mt-1`} /></label>;
          })}
          <div className="flex gap-2 sm:col-span-2"><button type="submit" className={btnPrimary}>Save and mark as checked</button><button type="button" className={btnGhost} onClick={() => setEdit(false)}>Cancel</button></div>
        </form>
      ) : (
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {fields.map(([k, v]) => <div key={k}><dt className="text-xs text-adm-mute">{FIELD[k] ?? k}</dt><dd className="break-words text-adm-ink">{k === "student.gender" || k === "primary" || k === "student.category" ? SHOW[v] ?? v : v}</dd></div>)}
        </dl>
      )}
      {row.reject_reason ? <p className="text-sm text-red-700">Reason: {row.reject_reason}</p> : null}
      {!edit && editable ? (
        <div className="flex flex-wrap items-center gap-2">
          {row.status === "submitted" ? <button type="button" className={btnPrimary} onClick={() => void act(row.id, "verify", {}, "Marked as checked. The office can now approve it.")}>Details are correct</button> : null}
          <button type="button" className={btnGhost} onClick={() => setEdit(true)}>Correct something</button>
          <button type="button" className={btnGhost} onClick={() => { const reason = window.prompt("Why is this form not accepted? (the family is not told automatically)"); if (reason && reason.trim().length >= 3) void act(row.id, "reject", { reason }, "Marked as not accepted."); }}>Not accepted</button>
        </div>
      ) : null}
      {!edit && canApprove && row.status === "verified" ? (
        <form className="flex flex-wrap items-end gap-2 border-t border-adm-line pt-3" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget); const roll = String(f.get("roll") ?? "").trim();
          void act(row.id, "approve", { admission_no: String(f.get("adm") ?? "").trim(), roll_no: roll ? Number(roll) : null }, "Approved. The student is now in the register.");
        }}>
          <label className="text-xs font-medium text-adm-mute">Admission no.<input name="adm" required maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9/_\-]*" className={`${inputCls} mt-1 w-40`} /></label>
          <label className="text-xs font-medium text-adm-mute">Roll no. <span className="font-normal">(optional)</span><input name="roll" inputMode="numeric" maxLength={4} className={`${inputCls} mt-1 w-24`} /></label>
          <button type="submit" className={btnGold}>Approve and add to register</button>
        </form>
      ) : null}
    </div>
  );
}

"use client";
import { useMemo, useState } from "react";
import { Card, Field, btnPrimary, inputCls } from "@/components/admin/ui";
import type { RaiseOptions } from "@/lib/modules/workflows/options";

/**
 * One form for every request kind a person may raise in this portal. It only collects choices; the API validates them,
 * checks they belong to the school and that the person may raise this kind, and the decision is always someone else's.
 */
const LABEL: Record<string, string> = { guardian_verification: "Verify a guardian", student_transfer: "Transfer a student", promotion: "Promote a section", substitution: "Substitute teacher" };

export function RaiseRequestForm({ tenantId, kinds, options }: { tenantId: string; kinds: readonly string[]; options: RaiseOptions }) {
  const usable = kinds.filter((k) => k in LABEL);
  const [kind, setKind] = useState(usable[0] ?? "");
  const [v, setV] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const absentSlots = useMemo(() => options.slots.filter((s) => s.staffId === v.absentStaffId), [options.slots, v.absentStaffId]);
  if (!usable.length) return null;

  function input(): Record<string, unknown> {
    switch (kind) {
      case "guardian_verification": return { studentGuardianId: v.studentGuardianId, method: v.method ?? "document", evidenceNote: v.note ?? "" };
      case "student_transfer": {
        const base = { transferKind: v.transferKind ?? "section_change", studentId: v.studentId, reason: v.note ?? "", effectiveOn: v.date };
        return v.transferKind === "outgoing" ? { ...base, destinationSchool: v.destination } : v.transferKind === "campus_change" ? { ...base, toCampusId: v.toCampusId } : { ...base, toSectionId: v.toSectionId };
      }
      case "promotion": return { fromSectionId: v.fromSectionId, toSessionId: v.toSessionId, reason: v.note ?? "" };
      default: return { timetableSlotId: v.slotId, substitutionDate: v.date, absentStaffId: v.absentStaffId, substituteStaffId: v.substituteStaffId, reason: v.note ?? "" };
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const r = await fetch("/api/v1/approvals", { method: "POST", headers: { "content-type": "application/json", "x-tenant-id": tenantId }, body: JSON.stringify({ kind, input: input() }) });
    const b = (await r.json().catch(() => ({}))) as { message?: string; error?: string };
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: "Request sent. It now waits for someone who can decide it." }); setV({}); }
    else setMsg({ ok: false, text: b.message ?? (b.error === "invalid_request" ? "Please fill in every field." : b.error === "forbidden" ? "Your role cannot raise this request." : "That could not be sent.") });
  }

  const sel = (key: string, opts: { id: string; label: string }[], placeholder: string) => (
    <select required className={inputCls} value={v[key] ?? ""} onChange={set(key)}>
      <option value="">{placeholder}</option>
      {opts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );

  return (
    <Card title="Raise a request">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Request">
          <select className={inputCls} value={kind} onChange={(e) => { setKind(e.target.value); setV({}); setMsg(null); }}>
            {usable.map((k) => <option key={k} value={k}>{LABEL[k]}</option>)}
          </select>
        </Field>
        {kind === "guardian_verification" ? (<>
          <Field label="Guardian and student">{sel("studentGuardianId", options.guardianLinks, "Choose…")}</Field>
          <Field label="How it was checked">
            <select className={inputCls} value={v.method ?? "document"} onChange={set("method")}>
              <option value="document">Document seen</option><option value="in_person">In person</option><option value="phone_call">Phone call to the number on record</option><option value="school_record">School records</option>
            </select>
          </Field>
        </>) : null}
        {kind === "student_transfer" ? (<>
          <Field label="Student">{sel("studentId", options.students.map((s) => ({ id: s.id, label: s.meta ? `${s.label} (${s.meta})` : s.label })), "Choose a student…")}</Field>
          <Field label="Type">
            <select className={inputCls} value={v.transferKind ?? "section_change"} onChange={set("transferKind")}>
              <option value="section_change">Change section</option>{options.campuses.length > 1 ? <option value="campus_change">Change campus</option> : null}<option value="outgoing">Leaving the school</option>
            </select>
          </Field>
          {(v.transferKind ?? "section_change") === "section_change" ? <Field label="New section">{sel("toSectionId", options.sections, "Choose…")}</Field> : null}
          {v.transferKind === "campus_change" ? <Field label="New campus">{sel("toCampusId", options.campuses, "Choose…")}</Field> : null}
          {v.transferKind === "outgoing" ? <Field label="Moving to (school name)"><input required className={inputCls} maxLength={200} value={v.destination ?? ""} onChange={set("destination")} /></Field> : null}
          <Field label="From"><input required type="date" className={inputCls} value={v.date ?? ""} onChange={set("date")} /></Field>
        </>) : null}
        {kind === "promotion" ? (<>
          <Field label="Section">{sel("fromSectionId", options.sections, "Choose…")}</Field>
          <Field label="Into session">{sel("toSessionId", options.sessions, "Choose…")}</Field>
        </>) : null}
        {kind === "substitution" ? (<>
          <Field label="Absent teacher">{sel("absentStaffId", options.staff, "Choose…")}</Field>
          <Field label="Period">{sel("slotId", absentSlots, v.absentStaffId ? (absentSlots.length ? "Choose…" : "No periods on the timetable") : "Choose the teacher first")}</Field>
          <Field label="Date"><input required type="date" className={inputCls} value={v.date ?? ""} onChange={set("date")} /></Field>
          <Field label="Substitute">{sel("substituteStaffId", options.staff.filter((s) => s.id !== v.absentStaffId), "Choose…")}</Field>
        </>) : null}
        <div className="sm:col-span-2">
          <Field label={kind === "guardian_verification" ? "What was checked" : "Reason"}><textarea required minLength={3} maxLength={1000} rows={2} className={inputCls} value={v.note ?? ""} onChange={set("note")} /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button className={btnPrimary} disabled={busy}>{busy ? "Sending…" : "Send request"}</button>
          {msg ? <p role="status" className={`text-sm ${msg.ok ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</p> : null}
        </div>
      </form>
    </Card>
  );
}

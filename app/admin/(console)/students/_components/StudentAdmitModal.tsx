"use client";

import { useState, type FormEvent } from "react";
import {
  APAAR_STATUSES,
  BLOOD_GROUPS,
  CATEGORIES,
  GUARDIAN_RELATIONSHIPS,
  apiRequest,
  validateStudentPayload,
  type AcademicClassItem,
  type AcademicSectionItem,
  type AcademicSessionItem,
  type ApaarStatus,
  type BloodGroup,
  type GuardianDirectoryItem,
  type GuardianRelationship,
  type StudentCategory,
  type StudentGender,
} from "../_lib/api";
import { FeedbackBanner, Field, ModalShell } from "./StudentsUI";
import { istToday } from "@/lib/admin/format";

export function StudentAdmitModal({
  tenantId,
  sessions,
  classes,
  sections,
  onClose,
  onCreated,
}: {
  tenantId: string;
  sessions: AcademicSessionItem[];
  classes: AcademicClassItem[];
  sections: AcademicSectionItem[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const activeSession = sessions.find((s) => s.is_active || s.status === "active") ?? sessions[0];
  const classMap = new Map(classes.map((c) => [c.id, c.name]));

  // Student fields
  const [admissionNo, setAdmissionNo] = useState("");
  const [fullName, setFullName] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState<StudentGender | "">("");
  const [bloodGroup, setBloodGroup] = useState<BloodGroup | "">("");
  const [category, setCategory] = useState<StudentCategory | "">("");
  const [rte, setRte] = useState(false);
  const [pen, setPen] = useState("");
  const [apaarStatus, setApaarStatus] = useState<ApaarStatus>("not_attempted");
  const [apaarId, setApaarId] = useState("");
  const [admissionDate, setAdmissionDate] = useState(() => istToday());

  // Guardian fields
  const [guardianSearch, setGuardianSearch] = useState("");
  const [guardianHits, setGuardianHits] = useState<GuardianDirectoryItem[]>([]);
  const [existingGuardianId, setExistingGuardianId] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [guardianPhone, setGuardianPhone] = useState("");
  const [guardianEmail, setGuardianEmail] = useState("");
  const [guardianRelation, setGuardianRelation] = useState<GuardianRelationship>("father");

  // Enrollment fields
  const [sessionId, setSessionId] = useState(activeSession?.id ?? "");
  const [sectionId, setSectionId] = useState("");
  const [rollNo, setRollNo] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchExistingGuardian = async () => {
    if (!guardianSearch.trim()) return;
    const res = await apiRequest<{ items: GuardianDirectoryItem[] }>(
      tenantId,
      `/api/v1/guardians?q=${encodeURIComponent(guardianSearch.trim())}&limit=8`,
    );
    if (res.ok) setGuardianHits(res.data.items ?? []);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const valErr = validateStudentPayload({
      admission_no: admissionNo,
      full_name: fullName,
      pen_number: pen || null,
      apaar_status: apaarStatus,
      apaar_id: apaarId || null,
      isCreate: true,
    });
    if (valErr) {
      setError(valErr);
      return;
    }
    if (!existingGuardianId && (!guardianName.trim() || (!guardianPhone.trim() && !guardianEmail.trim()))) {
      setError("Provide a primary guardian name along with a phone number or email (or select an existing sibling guardian).");
      return;
    }

    setBusy(true);
    const payload: Record<string, unknown> = {
      student: {
        admission_no: admissionNo.trim(),
        full_name: fullName.trim(),
        dob: dob || null,
        gender: gender || null,
        blood_group: bloodGroup || null,
        category: category || null,
        rte_beneficiary: rte,
        pen_number: pen.trim() || null,
        apaar_status: apaarStatus,
        apaar_id: apaarStatus === "generated" || apaarStatus === "verified" ? apaarId.trim() || null : null,
        admission_date: admissionDate || null,
        medical_notes: null,
        address_json: {},
      },
      guardian: existingGuardianId
        ? {
            id: existingGuardianId,
            relationship: guardianRelation,
            can_pickup: true,
            receives_alerts: true,
          }
        : {
            full_name: guardianName.trim(),
            ...(guardianPhone.trim() ? { phone: guardianPhone.trim() } : {}),
            ...(guardianEmail.trim() ? { email: guardianEmail.trim() } : {}),
            relationship: guardianRelation,
            can_pickup: true,
            receives_alerts: true,
          },
    };

    if (sessionId && sectionId) {
      payload.enrollment = {
        academic_session_id: sessionId,
        section_id: sectionId,
        roll_no: rollNo ? Number(rollNo) : null,
      };
    }

    const res = await apiRequest(tenantId, "/api/v1/students", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onCreated();
    onClose();
  };

  return (
    <ModalShell
      title="Admit New Student"
      subtitle="Atomically creates the student record, links primary or sibling guardian, and allocates initial class section."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error ? <FeedbackBanner tone="error" text={error} onClose={() => setError(null)} /> : null}

        <div className="space-y-3">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">1. Student Details</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Admission Number" required hint="Letters, digits, / - _ only">
              <input className="m3-input font-mono" value={admissionNo} onChange={(e) => setAdmissionNo(e.target.value)} placeholder="e.g. 2026/0142" required />
            </Field>
            <Field label="Student Full Name" required>
              <input className="m3-input" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Aarav Sharma" required />
            </Field>
            <Field label="Date of Birth">
              <input type="date" className="m3-input" value={dob} onChange={(e) => setDob(e.target.value)} />
            </Field>
            <Field label="Admission Date">
              <input type="date" className="m3-input" value={admissionDate} onChange={(e) => setAdmissionDate(e.target.value)} />
            </Field>
            <Field label="Gender">
              <select className="m3-input" value={gender} onChange={(e) => setGender(e.target.value as StudentGender | "")}>
                <option value="">Not specified</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Blood Group">
              <select className="m3-input" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value as BloodGroup | "")}>
                <option value="">Not specified</option>
                {BLOOD_GROUPS.map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Category">
              <select className="m3-input" value={category} onChange={(e) => setCategory(e.target.value as StudentCategory | "")}>
                <option value="">Not specified</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.toUpperCase()}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="UDISE+ PEN (11 digits)">
              <input className="m3-input font-mono" maxLength={11} value={pen} onChange={(e) => setPen(e.target.value.replace(/\D/g, ""))} placeholder="Optional" />
            </Field>
            <Field label="APAAR Status (Voluntary)">
              <select className="m3-input" value={apaarStatus} onChange={(e) => setApaarStatus(e.target.value as ApaarStatus)}>
                {APAAR_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="APAAR ID (12 digits)">
              <input
                className="m3-input font-mono"
                maxLength={12}
                value={apaarId}
                onChange={(e) => setApaarId(e.target.value.replace(/\D/g, ""))}
                disabled={apaarStatus !== "generated" && apaarStatus !== "verified"}
                placeholder="Only if generated/verified"
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={rte} onChange={(e) => setRte(e.target.checked)} className="h-4 w-4 accent-[#0A2142]" />
            RTE 25% Beneficiary
          </label>
        </div>

        <div className="space-y-3 border-t border-slate-200/80 pt-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">2. Primary Guardian (or Reuse Sibling Guardian)</p>
          <div className="flex gap-2">
            <input
              className="m3-input"
              value={guardianSearch}
              onChange={(e) => setGuardianSearch(e.target.value)}
              placeholder="Search existing guardian by name or phone…"
            />
            <button type="button" onClick={searchExistingGuardian} className="m3-btn m3-btn-ghost shrink-0">
              Lookup
            </button>
          </div>
          {guardianHits.length > 0 ? (
            <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs">
              {guardianHits.map((g) => (
                <label key={g.id} className="flex cursor-pointer items-center gap-2">
                  <input type="radio" name="admit_guardian" checked={existingGuardianId === g.id} onChange={() => setExistingGuardianId(g.id)} />
                  <span className="font-semibold text-[#0A2142]">{g.full_name}</span>
                  <span className="text-slate-500">{g.phone ?? g.email ?? ""}</span>
                </label>
              ))}
              {existingGuardianId ? (
                <button type="button" onClick={() => setExistingGuardianId("")} className="text-[11px] font-semibold text-[#0A2142] underline">
                  Enter a new guardian instead
                </button>
              ) : null}
            </div>
          ) : null}

          {!existingGuardianId ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Guardian Full Name" required>
                <input className="m3-input" value={guardianName} onChange={(e) => setGuardianName(e.target.value)} required />
              </Field>
              <Field label="Relationship">
                <select className="m3-input" value={guardianRelation} onChange={(e) => setGuardianRelation(e.target.value as GuardianRelationship)}>
                  {GUARDIAN_RELATIONSHIPS.map((r) => (
                    <option key={r} value={r}>
                      {r.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Guardian Phone" hint="Phone or email required">
                <input className="m3-input" value={guardianPhone} onChange={(e) => setGuardianPhone(e.target.value)} placeholder="+91 98765 43210" />
              </Field>
              <Field label="Guardian Email">
                <input type="email" className="m3-input" value={guardianEmail} onChange={(e) => setGuardianEmail(e.target.value)} />
              </Field>
            </div>
          ) : (
            <Field label="Relationship to Student">
              <select className="m3-input" value={guardianRelation} onChange={(e) => setGuardianRelation(e.target.value as GuardianRelationship)}>
                {GUARDIAN_RELATIONSHIPS.map((r) => (
                  <option key={r} value={r}>
                    {r.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>

        <div className="space-y-3 border-t border-slate-200/80 pt-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">3. Initial Class & Section Allocation (Optional)</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Academic Session">
              <select className="m3-input" value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
                <option value="">Skip for now</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Class & Section">
              <select className="m3-input" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                <option value="">Select section…</option>
                {sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {`${classMap.get(sec.class_id) ?? "Class"} – ${sec.name}`}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Roll No.">
              <input type="number" min={1} max={9999} className="m3-input" value={rollNo} onChange={(e) => setRollNo(e.target.value)} placeholder="Auto / Optional" />
            </Field>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200/80 pt-4">
          <button type="button" onClick={onClose} className="m3-btn m3-btn-ghost">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="m3-btn m3-btn-primary">
            {busy ? "Admitting…" : "Complete Student Admission"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

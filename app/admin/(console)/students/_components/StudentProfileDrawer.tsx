"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { StudentModulePermissions } from "../_lib/access";
import {
  APAAR_STATUSES,
  BLOOD_GROUPS,
  CATEGORIES,
  GUARDIAN_RELATIONSHIPS,
  STUDENT_STATUSES,
  apiRequest,
  formatDateShort,
  formatStudentInitials,
  validateStudentPayload,
  type AcademicClassItem,
  type AcademicSectionItem,
  type AcademicSessionItem,
  type ApaarStatus,
  type BloodGroup,
  type CredentialItem,
  type EnrollmentStatus,
  type GuardianDirectoryItem,
  type GuardianRelationship,
  type StudentCategory,
  type StudentDetail,
  type StudentGender,
  type StudentStatus,
} from "../_lib/api";
import { ApaarBadge, EmptyBox, FeedbackBanner, Field, StatusPill, StudentStatusPill } from "./StudentsUI";

type DrawerTab = "profile" | "academics" | "guardians" | "cards";

export function StudentProfileDrawer({
  tenantId,
  studentId,
  perms,
  sessions,
  classes,
  sections,
  onClose,
  onUpdated,
}: {
  tenantId: string;
  studentId: string;
  perms: StudentModulePermissions;
  sessions: AcademicSessionItem[];
  classes: AcademicClassItem[];
  sections: AcademicSectionItem[];
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [tab, setTab] = useState<DrawerTab>("profile");
  const [loading, setLoading] = useState(true);
  const [student, setStudent] = useState<StudentDetail | null>(null);
  const [cards, setCards] = useState<CredentialItem[]>([]);
  const [cardsLoading, setCardsLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Profile edit form state
  const [fullName, setFullName] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState<StudentGender | "">("");
  const [bloodGroup, setBloodGroup] = useState<BloodGroup | "">("");
  const [category, setCategory] = useState<StudentCategory | "">("");
  const [rte, setRte] = useState(false);
  const [pen, setPen] = useState("");
  const [apaarStatus, setApaarStatus] = useState<ApaarStatus>("not_attempted");
  const [apaarId, setApaarId] = useState("");
  const [admissionDate, setAdmissionDate] = useState("");
  const [status, setStatus] = useState<StudentStatus>("active");
  const [medicalNotes, setMedicalNotes] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("");
  const [pincode, setPincode] = useState("");

  // Enrollment allocation state
  const [enrollSessionId, setEnrollSessionId] = useState("");
  const [enrollSectionId, setEnrollSectionId] = useState("");
  const [enrollRollNo, setEnrollRollNo] = useState("");
  const [enrollStatus, setEnrollStatus] = useState<EnrollmentStatus>("enrolled");

  // Link guardian state
  const [guardianSearch, setGuardianSearch] = useState("");
  const [guardianResults, setGuardianResults] = useState<GuardianDirectoryItem[]>([]);
  const [selectedGuardianId, setSelectedGuardianId] = useState("");
  const [gName, setGName] = useState("");
  const [gPhone, setGPhone] = useState("");
  const [gEmail, setGEmail] = useState("");
  const [gOccupation, setGOccupation] = useState("");
  const [gRelation, setGRelation] = useState<GuardianRelationship>("father");
  const [gPrimary, setGPrimary] = useState(false);
  const [gPickup, setGPickup] = useState(true);
  const [gAlerts, setGAlerts] = useState(true);

  const hydrateForm = useCallback((s: StudentDetail) => {
    setFullName(s.full_name ?? "");
    setDob(s.dob ?? "");
    setGender(s.gender ?? "");
    setBloodGroup(s.blood_group ?? "");
    setCategory(s.category ?? "");
    setRte(Boolean(s.rte_beneficiary));
    setPen(s.pen_number ?? "");
    setApaarStatus(s.apaar_status ?? "not_attempted");
    setApaarId(s.apaar_id ?? "");
    setAdmissionDate(s.admission_date ?? "");
    setStatus(s.status ?? "active");
    setMedicalNotes(s.medical_notes ?? "");
    setAddressLine(s.address_json?.line1 ?? "");
    setCity(s.address_json?.city ?? "");
    setPincode(s.address_json?.pincode ?? "");
  }, []);

  const loadStudent = useCallback(async () => {
    setLoading(true);
    const res = await apiRequest<StudentDetail>(tenantId, `/api/v1/students/${encodeURIComponent(studentId)}`);
    if (res.ok) {
      setStudent(res.data);
      hydrateForm(res.data);
    } else {
      setBanner({ tone: "error", text: res.error });
    }
    setLoading(false);
  }, [tenantId, studentId, hydrateForm]);

  const loadCards = useCallback(async () => {
    if (!perms.canManageCards) return;
    setCardsLoading(true);
    const res = await apiRequest<{ items: CredentialItem[] }>(
      tenantId,
      `/api/v1/credentials?subject_type=student&subject_id=${encodeURIComponent(studentId)}`,
    );
    if (res.ok) setCards(res.data.items ?? []);
    setCardsLoading(false);
  }, [tenantId, studentId, perms.canManageCards]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadStudent();
        void loadCards();
      }
    });
    return () => {
      active = false;
    };
  }, [loadStudent, loadCards]);

  useEffect(() => {
    const activeSession = sessions.find((s) => s.is_active || s.status === "active") ?? sessions[0];
    if (activeSession && !enrollSessionId) {
      let alive = true;
      void Promise.resolve().then(() => {
        if (alive) setEnrollSessionId(activeSession.id);
      });
      return () => {
        alive = false;
      };
    }
    return undefined;
  }, [sessions, enrollSessionId]);

  const sessionMap = new Map(sessions.map((s) => [s.id, s.name]));
  const classMap = new Map(classes.map((c) => [c.id, c.name]));
  const sectionLabelMap = new Map(
    sections.map((sec) => [sec.id, `${classMap.get(sec.class_id) ?? "Class"} – ${sec.name}`]),
  );

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!perms.canWrite) return;
    const err = validateStudentPayload({
      full_name: fullName,
      pen_number: pen || null,
      apaar_status: apaarStatus,
      apaar_id: apaarId || null,
    });
    if (err) {
      setBanner({ tone: "error", text: err });
      return;
    }
    setBusy(true);
    setBanner(null);
    const address: Record<string, string> = {};
    if (addressLine.trim()) address.line1 = addressLine.trim();
    if (city.trim()) address.city = city.trim();
    if (pincode.trim()) address.pincode = pincode.trim();

    const payload = {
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
      status,
      medical_notes: medicalNotes.trim() || null,
      address_json: address,
    };

    const res = await apiRequest<StudentDetail>(tenantId, `/api/v1/students/${encodeURIComponent(studentId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: "Student profile and lifecycle record updated." });
    await loadStudent();
    onUpdated();
  };

  const handleEnroll = async (e: FormEvent) => {
    e.preventDefault();
    if (!perms.canWrite || !enrollSessionId || !enrollSectionId) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, `/api/v1/students/${encodeURIComponent(studentId)}/enrollments`, {
      method: "POST",
      body: JSON.stringify({
        academic_session_id: enrollSessionId,
        section_id: enrollSectionId,
        roll_no: enrollRollNo ? Number(enrollRollNo) : null,
        enrollment_status: enrollStatus,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: "Enrollment and section allocation recorded." });
    setEnrollRollNo("");
    await loadStudent();
    onUpdated();
  };

  const handleSearchGuardians = async () => {
    if (!guardianSearch.trim()) return;
    const res = await apiRequest<{ items: GuardianDirectoryItem[] }>(
      tenantId,
      `/api/v1/guardians?q=${encodeURIComponent(guardianSearch.trim())}&limit=10`,
    );
    if (res.ok) setGuardianResults(res.data.items ?? []);
  };

  const handleLinkGuardian = async (e: FormEvent) => {
    e.preventDefault();
    if (!perms.canWrite) return;
    setBusy(true);
    setBanner(null);
    const body = selectedGuardianId
      ? {
          id: selectedGuardianId,
          relationship: gRelation,
          is_primary: gPrimary,
          can_pickup: gPickup,
          receives_alerts: gAlerts,
        }
      : {
          full_name: gName.trim(),
          ...(gPhone.trim() ? { phone: gPhone.trim() } : {}),
          ...(gEmail.trim() ? { email: gEmail.trim() } : {}),
          ...(gOccupation.trim() ? { occupation: gOccupation.trim() } : {}),
          relationship: gRelation,
          is_primary: gPrimary,
          can_pickup: gPickup,
          receives_alerts: gAlerts,
        };
    const res = await apiRequest(tenantId, `/api/v1/students/${encodeURIComponent(studentId)}/guardians`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: "Guardian linked to student record." });
    setSelectedGuardianId("");
    setGName("");
    setGPhone("");
    setGEmail("");
    setGOccupation("");
    await loadStudent();
  };

  const handleIssueCard = async () => {
    if (!perms.canManageCards) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, "/api/v1/credentials", {
      method: "POST",
      body: JSON.stringify({ subject_type: "student", subject_id: studentId }),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: "Student ID card issued." });
    await loadCards();
  };

  const handleCardStatus = async (cardId: string, nextStatus: "revoked" | "lost") => {
    if (!perms.canManageCards) return;
    setBusy(true);
    const res = await apiRequest(tenantId, `/api/v1/credentials/${encodeURIComponent(cardId)}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: `Card marked as ${nextStatus}.` });
    await loadCards();
  };

  return (
    <div className="m3-drawer-backdrop" role="dialog" aria-modal="true" aria-label="Student 360 Profile">
      <div className="m3-drawer-panel">
        {/* Top Header */}
        <div className="border-b border-slate-200/80 bg-[#0A2142] px-6 py-5 text-white">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D49B27]/50 bg-[#D49B27]/20 font-display text-base font-bold text-[#f3d284]">
                {student ? formatStudentInitials(student.full_name) : "ST"}
              </div>
              <div>
                <h2 className="font-display text-lg font-bold tracking-tight text-white">
                  {student ? student.full_name : "Loading student profile…"}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                  {student ? (
                    <>
                      <span className="font-mono text-[#f3d284]">{student.admission_no}</span>
                      <span>•</span>
                      <span>
                        {student.class_label ? `${student.class_label}${student.section ? ` – ${student.section}` : ""}` : "Unallocated"}
                      </span>
                      {student.enrollment?.roll_no ? (
                        <>
                          <span>•</span>
                          <span>Roll #{student.enrollment.roll_no}</span>
                        </>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>
            </div>
            <button type="button" onClick={onClose} className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/20">
              Close ✕
            </button>
          </div>

          {student ? (
            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              <StudentStatusPill status={student.status} />
              <ApaarBadge status={student.apaar_status} />
              {student.rte_beneficiary ? <StatusPill label="RTE Beneficiary" tone="gold" /> : null}
              {student.pen_number ? <StatusPill label={`PEN: ${student.pen_number}`} tone="sky" /> : null}
            </div>
          ) : null}
        </div>

        {/* Drawer Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200/80 bg-white px-6 py-2.5" role="tablist">
          {(
            [
              ["profile", "Profile & Lifecycle"],
              ["academics", `Academic History (${student?.enrollments?.length ?? 0})`],
              ["guardians", `Guardians (${student?.guardians?.length ?? 0})`],
              ["cards", "ID Cards & Print"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === id ? "bg-[#0A2142] text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Drawer Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {banner ? <FeedbackBanner tone={banner.tone} text={banner.text} onClose={() => setBanner(null)} /> : null}

          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Loading student record…
            </div>
          ) : !student ? (
            <EmptyBox title="Student not found" description="This student record could not be loaded or is outside your assigned section scope." />
          ) : tab === "profile" ? (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="rounded-xl border border-slate-200/80 bg-white p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Identity & Lifecycle</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field label="Full Name" required>
                    <input className="m3-input" value={fullName} onChange={(e) => setFullName(e.target.value)} disabled={!perms.canWrite} required />
                  </Field>
                  <Field label="Lifecycle Status">
                    <select className="m3-input" value={status} onChange={(e) => setStatus(e.target.value as StudentStatus)} disabled={!perms.canWrite}>
                      {STUDENT_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s.charAt(0).toUpperCase() + s.slice(1)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Date of Birth">
                    <input type="date" className="m3-input" value={dob} onChange={(e) => setDob(e.target.value)} disabled={!perms.canWrite} />
                  </Field>
                  <Field label="Admission Date">
                    <input type="date" className="m3-input" value={admissionDate} onChange={(e) => setAdmissionDate(e.target.value)} disabled={!perms.canWrite} />
                  </Field>
                  <Field label="Gender">
                    <select className="m3-input" value={gender} onChange={(e) => setGender(e.target.value as StudentGender | "")} disabled={!perms.canWrite}>
                      <option value="">Not specified</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                      <option value="other">Other</option>
                    </select>
                  </Field>
                  <Field label="Blood Group">
                    <select className="m3-input" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value as BloodGroup | "")} disabled={!perms.canWrite}>
                      <option value="">Not specified</option>
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Category">
                    <select className="m3-input" value={category} onChange={(e) => setCategory(e.target.value as StudentCategory | "")} disabled={!perms.canWrite}>
                      <option value="">Not specified</option>
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div className="flex items-end pb-1">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <input type="checkbox" checked={rte} onChange={(e) => setRte(e.target.checked)} disabled={!perms.canWrite} className="h-4 w-4 accent-[#0A2142]" />
                      RTE 25% Beneficiary
                    </label>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-white p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">UDISE+ PEN & APAAR (DPDP-Compliant)</h3>
                <p className="mt-1 text-[11px] text-slate-500">
                  Aadhaar numbers are never stored. APAAR is voluntary and its 12-digit ID is accepted only when status is Generated or Verified.
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <Field label="PEN Number (11 digits)">
                    <input className="m3-input font-mono" maxLength={11} value={pen} onChange={(e) => setPen(e.target.value.replace(/\D/g, ""))} disabled={!perms.canWrite} placeholder="11-digit UDISE+ PEN" />
                  </Field>
                  <Field label="APAAR Status">
                    <select className="m3-input" value={apaarStatus} onChange={(e) => setApaarStatus(e.target.value as ApaarStatus)} disabled={!perms.canWrite}>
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
                      disabled={!perms.canWrite || (apaarStatus !== "generated" && apaarStatus !== "verified")}
                      placeholder="12-digit APAAR ID"
                    />
                  </Field>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-white p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Residential Address & Medical Notes</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-3">
                    <Field label="Street Address">
                      <input className="m3-input" value={addressLine} onChange={(e) => setAddressLine(e.target.value)} disabled={!perms.canWrite} />
                    </Field>
                  </div>
                  <Field label="City">
                    <input className="m3-input" value={city} onChange={(e) => setCity(e.target.value)} disabled={!perms.canWrite} />
                  </Field>
                  <Field label="PIN Code">
                    <input className="m3-input" value={pincode} onChange={(e) => setPincode(e.target.value)} disabled={!perms.canWrite} />
                  </Field>
                </div>
                <div className="mt-3">
                  <Field label="Medical / Allergy Notes (restricted to authorized staff)">
                    <textarea className="m3-input min-h-[72px]" value={medicalNotes} onChange={(e) => setMedicalNotes(e.target.value)} disabled={!perms.canWrite} placeholder="Allergies, asthma inhaler, dietary or emergency notes…" />
                  </Field>
                </div>
              </div>

              {perms.canWrite ? (
                <div className="flex justify-end gap-2">
                  <button type="submit" disabled={busy} className="m3-btn m3-btn-primary">
                    {busy ? "Saving…" : "Save Student Changes"}
                  </button>
                </div>
              ) : null}
            </form>
          ) : tab === "academics" ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200/80 bg-white p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Session & Section History</h3>
                {student.enrollments.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-500">No session enrollments recorded yet.</p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {student.enrollments.map((enr) => (
                      <div key={enr.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
                        <div>
                          <p className="text-sm font-semibold text-[#0A2142]">
                            {sectionLabelMap.get(enr.section_id) ?? "Assigned Section"}
                          </p>
                          <p className="text-xs text-slate-500">
                            Session: {sessionMap.get(enr.academic_session_id) ?? enr.academic_session_id.slice(0, 8)}
                            {enr.roll_no ? ` • Roll #${enr.roll_no}` : ""}
                          </p>
                        </div>
                        <StatusPill label={enr.enrollment_status} tone={enr.enrollment_status === "enrolled" ? "emerald" : enr.enrollment_status === "promoted" ? "sky" : "amber"} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {perms.canWrite ? (
                <form onSubmit={handleEnroll} className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Allocate Class, Section & Session</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Academic Session" required>
                      <select className="m3-input" value={enrollSessionId} onChange={(e) => setEnrollSessionId(e.target.value)} required>
                        <option value="">Select session…</option>
                        {sessions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} {s.is_active || s.status === "active" ? "(Active)" : ""}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Class & Section" required>
                      <select className="m3-input" value={enrollSectionId} onChange={(e) => setEnrollSectionId(e.target.value)} required>
                        <option value="">Select section…</option>
                        {sections.map((sec) => (
                          <option key={sec.id} value={sec.id}>
                            {sectionLabelMap.get(sec.id)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Roll Number">
                      <input type="number" min={1} max={9999} className="m3-input" value={enrollRollNo} onChange={(e) => setEnrollRollNo(e.target.value)} placeholder="Optional" />
                    </Field>
                    <Field label="Enrollment Status">
                      <select className="m3-input" value={enrollStatus} onChange={(e) => setEnrollStatus(e.target.value as EnrollmentStatus)}>
                        <option value="enrolled">Enrolled</option>
                        <option value="promoted">Promoted</option>
                        <option value="detained">Detained</option>
                        <option value="transferred">Transferred</option>
                        <option value="withdrawn">Withdrawn</option>
                      </select>
                    </Field>
                  </div>
                  <div className="flex justify-end">
                    <button type="submit" disabled={busy} className="m3-btn m3-btn-primary">
                      {busy ? "Saving…" : "Assign Enrollment"}
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : tab === "guardians" ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200/80 bg-white p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Linked Parents & Guardians</h3>
                {student.guardians.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-500">No guardians linked yet.</p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {student.guardians.map((g) => (
                      <div key={g.guardian_id} className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-[#0A2142]">{g.full_name}</p>
                            <p className="text-xs text-slate-500">
                              {g.relationship.replace(/_/g, " ")}
                              {g.phone ? ` • ${g.phone}` : ""}
                              {g.email ? ` • ${g.email}` : ""}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {g.is_primary ? <StatusPill label="Primary" tone="gold" /> : null}
                            {g.can_pickup ? <StatusPill label="Pickup OK" tone="emerald" /> : <StatusPill label="No Pickup" tone="rose" />}
                            {g.receives_alerts ? <StatusPill label="Alerts On" tone="sky" /> : null}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {perms.canWrite ? (
                <form onSubmit={handleLinkGuardian} className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Link Existing Sibling Guardian or Add New</h3>
                  <div className="flex gap-2">
                    <input
                      className="m3-input"
                      value={guardianSearch}
                      onChange={(e) => setGuardianSearch(e.target.value)}
                      placeholder="Search existing guardian by name or phone to reuse…"
                    />
                    <button type="button" onClick={handleSearchGuardians} className="m3-btn m3-btn-ghost shrink-0">
                      Search
                    </button>
                  </div>
                  {guardianResults.length > 0 ? (
                    <div className="space-y-1.5 rounded-lg border border-amber-200/80 bg-amber-50/50 p-2.5">
                      <p className="text-[11px] font-semibold text-amber-900">Select an existing guardian (avoids duplicates):</p>
                      {guardianResults.map((gr) => (
                        <label key={gr.id} className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                          <input
                            type="radio"
                            name="existing_guardian"
                            checked={selectedGuardianId === gr.id}
                            onChange={() => setSelectedGuardianId(gr.id)}
                          />
                          <span className="font-semibold">{gr.full_name}</span>
                          <span className="text-slate-500">{gr.phone ?? gr.email ?? ""}</span>
                        </label>
                      ))}
                      {selectedGuardianId ? (
                        <button type="button" onClick={() => setSelectedGuardianId("")} className="text-[11px] font-semibold text-[#0A2142] underline">
                          Clear selection (enter new guardian instead)
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  {!selectedGuardianId ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Guardian Full Name" required>
                        <input className="m3-input" value={gName} onChange={(e) => setGName(e.target.value)} required />
                      </Field>
                      <Field label="Phone">
                        <input className="m3-input" value={gPhone} onChange={(e) => setGPhone(e.target.value)} placeholder="+91 98765 43210" />
                      </Field>
                      <Field label="Email">
                        <input type="email" className="m3-input" value={gEmail} onChange={(e) => setGEmail(e.target.value)} />
                      </Field>
                      <Field label="Occupation">
                        <input className="m3-input" value={gOccupation} onChange={(e) => setGOccupation(e.target.value)} />
                      </Field>
                    </div>
                  ) : null}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Relationship">
                      <select className="m3-input" value={gRelation} onChange={(e) => setGRelation(e.target.value as GuardianRelationship)}>
                        {GUARDIAN_RELATIONSHIPS.map((r) => (
                          <option key={r} value={r}>
                            {r.replace(/_/g, " ")}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <div className="flex flex-wrap items-center gap-3 pt-4 text-xs font-medium text-slate-700">
                      <label className="flex items-center gap-1.5">
                        <input type="checkbox" checked={gPrimary} onChange={(e) => setGPrimary(e.target.checked)} /> Primary
                      </label>
                      <label className="flex items-center gap-1.5">
                        <input type="checkbox" checked={gPickup} onChange={(e) => setGPickup(e.target.checked)} /> Pickup
                      </label>
                      <label className="flex items-center gap-1.5">
                        <input type="checkbox" checked={gAlerts} onChange={(e) => setGAlerts(e.target.checked)} /> Alerts
                      </label>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button type="submit" disabled={busy} className="m3-btn m3-btn-primary">
                      {busy ? "Linking…" : "Link Guardian"}
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-4">
                <div>
                  <h3 className="text-sm font-bold text-[#0A2142]">Printable Student ID Card</h3>
                  <p className="text-xs text-slate-500">Opens PVC / CR80 print-ready front & back layout in a new tab.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/portal/print/cards/student/${encodeURIComponent(student.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="m3-btn m3-btn-gold"
                  >
                    Print ID Card ↗
                  </a>
                  {perms.canManageCards ? (
                    <button type="button" onClick={handleIssueCard} disabled={busy} className="m3-btn m3-btn-primary">
                      {busy ? "Issuing…" : "Issue New Card"}
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-white p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Issued Credentials History</h3>
                {!perms.canManageCards ? (
                  <p className="mt-2 text-xs text-slate-500">Card issuance history requires credentials management permission.</p>
                ) : cardsLoading ? (
                  <p className="mt-2 text-xs text-slate-500">Loading credentials…</p>
                ) : cards.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No ID cards issued for this student yet.</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {cards.map((c) => (
                      <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
                        <div>
                          <p className="text-xs font-semibold text-[#0A2142]">{c.card_number ?? `Card ${c.id.slice(0, 8)}`}</p>
                          <p className="text-[11px] text-slate-500">
                            Issued: {formatDateShort(c.issued_at)} • Valid until: {formatDateShort(c.valid_to)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusPill label={c.status} tone={c.status === "active" ? "emerald" : "rose"} />
                          {c.status === "active" ? (
                            <>
                              <button type="button" onClick={() => handleCardStatus(c.id, "lost")} className="m3-btn m3-btn-ghost px-2 py-1 text-[11px]">
                                Mark Lost
                              </button>
                              <button type="button" onClick={() => handleCardStatus(c.id, "revoked")} className="m3-btn m3-btn-danger px-2 py-1 text-[11px]">
                                Revoke
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { StudentModulePermissions } from "../_lib/access";
import {
  CERTIFICATE_TYPES,
  apiRequest,
  formatDateShort,
  type CertificateRecord,
  type CertificateType,
  type StudentDetail,
  type StudentListItem,
} from "../_lib/api";
import { CertificateTypePill, EmptyBox, FeedbackBanner, Field, GlassPanel, KpiTile, ModalShell, StatusPill } from "./StudentsUI";

export function DocumentsCertificatesClient({
  tenantId,
  perms,
}: {
  tenantId: string;
  perms: StudentModulePermissions;
}) {
  const [certs, setCerts] = useState<CertificateRecord[]>([]);
  const [students, setStudents] = useState<StudentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [banner, setBanner] = useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Create modal state
  const [showCreate, setShowCreate] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [certType, setCertType] = useState<CertificateType>("bonafide");
  const [academicYear, setAcademicYear] = useState("2026-27");
  const [fullName, setFullName] = useState("");
  const [admissionNo, setAdmissionNo] = useState("");
  const [classLabel, setClassLabel] = useState("");
  const [fatherName, setFatherName] = useState("");
  const [motherName, setMotherName] = useState("");
  const [conduct, setConduct] = useState("Good");
  const [reasonLeaving, setReasonLeaving] = useState("");
  const [feeCleared, setFeeCleared] = useState(true);
  const [libraryCleared, setLibraryCleared] = useState(true);
  const [issueImmediately, setIssueImmediately] = useState(false);

  // Reject / Revoke modal
  const [reasonModal, setReasonModal] = useState<{ id: string; mode: "reject" | "revoke" } | null>(null);
  const [reasonText, setReasonText] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    const sp = new URLSearchParams({ limit: "100" });
    if (statusFilter) sp.set("status", statusFilter);
    if (typeFilter) sp.set("certificate_type", typeFilter);

    const [cRes, sRes] = await Promise.all([
      perms.canManageCertificates || perms.canApproveCertificates
        ? apiRequest<{ items: CertificateRecord[] }>(tenantId, `/api/v1/certificates?${sp.toString()}`)
        : Promise.resolve({ ok: true as const, data: { items: [] as CertificateRecord[] } }),
      apiRequest<{ items: StudentListItem[] }>(tenantId, "/api/v1/students?limit=200"),
    ]);
    if (cRes.ok) {
      setCerts(cRes.data.items ?? []);
    } else {
      setBanner({ tone: "error", text: cRes.error });
    }
    if (sRes.ok) setStudents(sRes.data.items ?? []);
    setLoading(false);
  }, [tenantId, statusFilter, typeFilter, perms.canManageCertificates, perms.canApproveCertificates]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const handleSelectStudent = async (id: string) => {
    setSelectedStudentId(id);
    if (!id) return;
    const res = await apiRequest<StudentDetail>(tenantId, `/api/v1/students/${encodeURIComponent(id)}`);
    if (!res.ok) return;
    const st = res.data;
    setFullName(st.full_name ?? "");
    setAdmissionNo(st.admission_no ?? "");
    setClassLabel(st.class_label ? `${st.class_label}${st.section ? ` – ${st.section}` : ""}` : "");
    const father = st.guardians.find((g) => g.relationship === "father");
    const mother = st.guardians.find((g) => g.relationship === "mother");
    setFatherName(father?.full_name ?? "");
    setMotherName(mother?.full_name ?? "");
  };

  const handleCreateCertificate = async (e: FormEvent) => {
    e.preventDefault();
    if (!perms.canManageCertificates) return;
    setBusy(true);
    setBanner(null);
    const payload = {
      certificate_type: certType,
      academic_year_label: academicYear.trim(),
      ...(selectedStudentId ? { student_ref_id: selectedStudentId } : {}),
      recipient_snapshot_json: {
        full_name: fullName.trim(),
        admission_no: admissionNo.trim(),
        class_label: classLabel.trim() || "Unassigned",
        academic_year: academicYear.trim(),
        ...(fatherName.trim() ? { father_name: fatherName.trim() } : {}),
        ...(motherName.trim() ? { mother_name: motherName.trim() } : {}),
        ...(conduct.trim() ? { conduct: conduct.trim() } : {}),
        ...(certType === "tc" && reasonLeaving.trim() ? { reason_for_leaving: reasonLeaving.trim() } : {}),
      },
      clearances_json: certType === "tc" ? { fee_cleared: feeCleared, library_cleared: libraryCleared } : {},
      status: "pending_approval",
      ...(perms.canApproveCertificates && issueImmediately ? { issue_immediately: true } : {}),
    };
    const res = await apiRequest(tenantId, "/api/v1/certificates", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setShowCreate(false);
    setBanner({
      tone: "ok",
      text: issueImmediately && perms.canApproveCertificates ? "Certificate issued with serial & verification code." : "Certificate request submitted for Principal approval.",
    });
    await loadData();
  };

  const handleApprove = async (id: string) => {
    if (!perms.canApproveCertificates) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, `/api/v1/certificates/${encodeURIComponent(id)}/approve`, { method: "POST" });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: "Certificate approved and issued with tamper-evident verification hash." });
    await loadData();
  };

  const handleDuplicate = async (id: string) => {
    if (!perms.canManageCertificates) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, `/api/v1/certificates/${encodeURIComponent(id)}/duplicate`, { method: "POST" });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: "Duplicate certificate copy generated." });
    await loadData();
  };

  const handleReasonSubmit = async () => {
    if (!reasonModal || reasonText.trim().length < 3) return;
    setBusy(true);
    setBanner(null);
    const endpoint =
      reasonModal.mode === "reject"
        ? `/api/v1/certificates/${encodeURIComponent(reasonModal.id)}/reject`
        : `/api/v1/certificates/${encodeURIComponent(reasonModal.id)}/revoke`;
    const body = reasonModal.mode === "reject" ? { rejection_reason: reasonText.trim() } : { revoked_reason: reasonText.trim() };
    const res = await apiRequest(tenantId, endpoint, { method: "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setReasonModal(null);
    setReasonText("");
    setBanner({ tone: "ok", text: `Certificate ${reasonModal.mode === "reject" ? "rejected" : "revoked"}.` });
    await loadData();
  };

  const stats = useMemo(
    () => ({
      total: certs.length,
      pending: certs.filter((c) => c.status === "pending_approval").length,
      issued: certs.filter((c) => c.status === "issued").length,
      tcCount: certs.filter((c) => c.certificate_type === "tc").length,
    }),
    [certs],
  );

  return (
    <div className="space-y-5">
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Certificates Registry" value={stats.total} hint="All student certificates" accent="#0A2142" />
        <KpiTile label="Pending Approval" value={stats.pending} hint="Awaiting Principal sign-off" accent="#D49B27" />
        <KpiTile label="Officially Issued" value={stats.issued} hint="With QR / verification code" accent="#059669" />
        <KpiTile label="Transfer Certificates" value={stats.tcCount} hint="Fee & library clearance tracked" accent="#0284C7" />
      </div>

      {banner ? <FeedbackBanner tone={banner.tone} text={banner.text} onClose={() => setBanner(null)} /> : null}

      <GlassPanel
        title="Student Certificates & Official Records"
        subtitle="Request, approve, duplicate, revoke, and print Transfer Certificates (TC), Bonafide, Character, Study, Achievement, and Migration certificates."
        action={
          perms.canManageCertificates ? (
            <button type="button" onClick={() => setShowCreate(true)} className="m3-btn m3-btn-gold">
              + Request Certificate
            </button>
          ) : null
        }
      >
        {!perms.canManageCertificates && !perms.canApproveCertificates ? (
          <EmptyBox
            title="Restricted to Office & Principal"
            description="Your role does not hold certificates:manage permission. Contact the school office to issue student certificates."
          />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap gap-2.5">
              <select className="m3-input w-auto text-xs" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter by certificate type">
                <option value="">All Types</option>
                {CERTIFICATE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.toUpperCase()}
                  </option>
                ))}
              </select>
              <select className="m3-input w-auto text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by certificate status">
                <option value="">All Statuses</option>
                <option value="pending_approval">Pending Approval</option>
                <option value="issued">Issued</option>
                <option value="draft">Draft</option>
                <option value="rejected">Rejected</option>
                <option value="revoked">Revoked</option>
              </select>
            </div>

            {loading ? (
              <p className="py-8 text-center text-xs text-slate-500">Loading certificates…</p>
            ) : certs.length === 0 ? (
              <EmptyBox
                title="No certificates found"
                description="Use Request Certificate to prepare a Transfer Certificate, Bonafide, or Character certificate for any student."
              />
            ) : (
              <div className="m3-table-wrap">
                <table className="m3-table">
                  <thead>
                    <tr>
                      <th>Student & Admission No.</th>
                      <th>Type</th>
                      <th>Serial / Verification</th>
                      <th>Status</th>
                      <th>Issued</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {certs.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <p className="font-semibold text-[#0A2142]">{c.recipient_snapshot_json.full_name}</p>
                          <p className="text-[11px] text-slate-500">
                            {c.recipient_snapshot_json.admission_no} • {c.recipient_snapshot_json.class_label} ({c.academic_year_label})
                          </p>
                        </td>
                        <td>
                          <CertificateTypePill type={c.certificate_type} />
                        </td>
                        <td className="font-mono text-xs text-slate-700">
                          <div>{c.serial_no ?? "Pending serial"}</div>
                          {c.verification_code ? <div className="text-[11px] text-slate-500">{c.verification_code}</div> : null}
                        </td>
                        <td>
                          <StatusPill
                            label={c.status.replace(/_/g, " ")}
                            tone={
                              c.status === "issued"
                                ? "emerald"
                                : c.status === "pending_approval"
                                  ? "amber"
                                  : c.status === "revoked" || c.status === "rejected"
                                    ? "rose"
                                    : "slate"
                            }
                          />
                        </td>
                        <td className="text-xs text-slate-600">{formatDateShort(c.issued_at ?? c.created_at)}</td>
                        <td className="text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {c.status === "pending_approval" && perms.canApproveCertificates ? (
                              <>
                                <button type="button" onClick={() => handleApprove(c.id)} disabled={busy} className="m3-btn m3-btn-primary px-2.5 py-1 text-xs">
                                  Approve & Issue
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReasonModal({ id: c.id, mode: "reject" });
                                    setReasonText("");
                                  }}
                                  className="m3-btn m3-btn-danger px-2.5 py-1 text-xs"
                                >
                                  Reject
                                </button>
                              </>
                            ) : null}
                            {c.status === "issued" && c.certificate_type === "tc" ? (
                              <a
                                href={`/portal/print/transfer-certificate/${encodeURIComponent(c.id)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="m3-btn m3-btn-gold px-2.5 py-1 text-xs"
                              >
                                Print TC ↗
                              </a>
                            ) : null}
                            {c.status === "issued" && perms.canManageCertificates ? (
                              <button type="button" onClick={() => handleDuplicate(c.id)} disabled={busy} className="m3-btn m3-btn-ghost px-2.5 py-1 text-xs">
                                Duplicate
                              </button>
                            ) : null}
                            {c.status === "issued" && perms.canApproveCertificates ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setReasonModal({ id: c.id, mode: "revoke" });
                                  setReasonText("");
                                }}
                                className="m3-btn m3-btn-danger px-2.5 py-1 text-xs"
                              >
                                Revoke
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </GlassPanel>

      {/* Transparent M25 Student Document Vault status */}
      <GlassPanel
        title="Student Document Vault (M25 Integration)"
        subtitle="Birth certificates, prior school marksheets, transfer proofs, and medical records."
      >
        <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 px-4 py-3 text-xs text-slate-700">
          Student document file uploads (birth certificate, prior marksheets, immunization records) require the M25 Student Document Vault API (<code>/api/v1/students/[id]/documents</code>), which is not yet merged onto this branch. Certificate generation, approval, revocation, and printable Transfer Certificates above are live and connected.
        </div>
      </GlassPanel>

      {showCreate ? (
        <ModalShell
          title="Request Student Certificate"
          subtitle="Select a student to auto-fill verified SIS fields, or enter snapshot values."
          onClose={() => setShowCreate(false)}
        >
          <form onSubmit={handleCreateCertificate} className="space-y-4">
            <Field label="Auto-fill from Student Directory">
              <select className="m3-input" value={selectedStudentId} onChange={(e) => void handleSelectStudent(e.target.value)}>
                <option value="">Select student…</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.admission_no})
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Certificate Type" required>
                <select className="m3-input" value={certType} onChange={(e) => setCertType(e.target.value as CertificateType)}>
                  {CERTIFICATE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t === "tc" ? "Transfer Certificate (TC)" : t.charAt(0).toUpperCase() + t.slice(1)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Academic Year" required>
                <input className="m3-input" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} required placeholder="2026-27" />
              </Field>
              <Field label="Student Full Name" required>
                <input className="m3-input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
              </Field>
              <Field label="Admission No." required>
                <input className="m3-input font-mono" value={admissionNo} onChange={(e) => setAdmissionNo(e.target.value)} required />
              </Field>
              <Field label="Class & Section" required>
                <input className="m3-input" value={classLabel} onChange={(e) => setClassLabel(e.target.value)} required />
              </Field>
              <Field label="Conduct">
                <input className="m3-input" value={conduct} onChange={(e) => setConduct(e.target.value)} />
              </Field>
              <Field label="Father's Name">
                <input className="m3-input" value={fatherName} onChange={(e) => setFatherName(e.target.value)} />
              </Field>
              <Field label="Mother's Name">
                <input className="m3-input" value={motherName} onChange={(e) => setMotherName(e.target.value)} />
              </Field>
            </div>
            {certType === "tc" ? (
              <div className="space-y-3 rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5">
                <Field label="Reason for Leaving">
                  <input className="m3-input" value={reasonLeaving} onChange={(e) => setReasonLeaving(e.target.value)} placeholder="e.g. Parent transfer to another city" />
                </Field>
                <div className="flex flex-wrap gap-4 text-xs font-semibold text-slate-700">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={feeCleared} onChange={(e) => setFeeCleared(e.target.checked)} /> Fee Dues Cleared
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={libraryCleared} onChange={(e) => setLibraryCleared(e.target.checked)} /> Library Books Cleared
                  </label>
                </div>
              </div>
            ) : null}
            {perms.canApproveCertificates ? (
              <label className="flex items-center gap-2 text-xs font-semibold text-[#0A2142]">
                <input type="checkbox" checked={issueImmediately} onChange={(e) => setIssueImmediately(e.target.checked)} />
                Approve & issue immediately (Principal shortcut)
              </label>
            ) : null}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="m3-btn m3-btn-ghost">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="m3-btn m3-btn-primary">
                {busy ? "Submitting…" : "Create Certificate"}
              </button>
            </div>
          </form>
        </ModalShell>
      ) : null}

      {reasonModal ? (
        <ModalShell
          title={reasonModal.mode === "reject" ? "Reject Certificate Request" : "Revoke Issued Certificate"}
          subtitle="Provide an audit reason (minimum 3 characters)."
          onClose={() => setReasonModal(null)}
        >
          <div className="space-y-4">
            <Field label="Reason" required>
              <textarea className="m3-input min-h-[80px]" value={reasonText} onChange={(e) => setReasonText(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReasonModal(null)} className="m3-btn m3-btn-ghost">
                Cancel
              </button>
              <button type="button" onClick={handleReasonSubmit} disabled={busy || reasonText.trim().length < 3} className="m3-btn m3-btn-danger">
                Confirm
              </button>
            </div>
          </div>
        </ModalShell>
      ) : null}
    </div>
  );
}

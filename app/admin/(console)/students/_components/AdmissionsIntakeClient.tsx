"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { StudentModulePermissions } from "../_lib/access";
import {
  apiRequest,
  downloadApiFile,
  formatDateShort,
  type AcademicClassItem,
  type AcademicSectionItem,
  type IntakeLinkItem,
  type IntakeSubmissionItem,
} from "../_lib/api";
import { EmptyBox, FeedbackBanner, Field, GlassPanel, KpiTile, ModalShell, StatusPill } from "./StudentsUI";

export function AdmissionsIntakeClient({
  tenantId,
  schoolName,
  perms,
}: {
  tenantId: string;
  schoolName: string;
  perms: StudentModulePermissions;
}) {
  const [classes, setClasses] = useState<AcademicClassItem[]>([]);
  const [sections, setSections] = useState<AcademicSectionItem[]>([]);
  const [submissions, setSubmissions] = useState<IntakeSubmissionItem[]>([]);
  const [links, setLinks] = useState<IntakeLinkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>("submitted");
  const [sectionFilter, setSectionFilter] = useState<string>("");
  const [linkSectionId, setLinkSectionId] = useState<string>("");
  const [issuedLink, setIssuedLink] = useState<{ url: string; expires_at: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Action modals
  const [approveTarget, setApproveTarget] = useState<IntakeSubmissionItem | null>(null);
  const [approveAdmNo, setApproveAdmNo] = useState("");
  const [approveRollNo, setApproveRollNo] = useState("");

  const [rejectTarget, setRejectTarget] = useState<IntakeSubmissionItem | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState(false);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes]);
  const sectionLabelMap = useMemo(
    () => new Map(sections.map((s) => [s.id, `${classMap.get(s.class_id) ?? "Class"} – ${s.name}`])),
    [sections, classMap],
  );

  const loadMeta = useCallback(async () => {
    const [cls, sec] = await Promise.all([
      apiRequest<{ items: AcademicClassItem[] }>(tenantId, "/api/v1/academics/classes?limit=200"),
      apiRequest<{ items: AcademicSectionItem[] }>(tenantId, "/api/v1/academics/sections?limit=200"),
    ]);
    if (cls.ok) setClasses(cls.data.items ?? []);
    if (sec.ok) setSections(sec.data.items ?? []);
  }, [tenantId]);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    const sp = new URLSearchParams();
    if (statusFilter) sp.set("status", statusFilter);
    if (sectionFilter) sp.set("section_id", sectionFilter);
    const qs = sp.toString() ? `?${sp.toString()}` : "";
    const res = await apiRequest<{ items: IntakeSubmissionItem[] }>(tenantId, `/api/v1/student-intake${qs}`);
    if (res.ok) {
      setSubmissions(res.data.items ?? []);
    } else {
      setBanner({ tone: "error", text: res.error });
    }
    setLoading(false);
  }, [tenantId, statusFilter, sectionFilter]);

  const loadLinks = useCallback(async () => {
    if (!linkSectionId || !perms.canVerifyIntake) {
      setLinks([]);
      return;
    }
    const res = await apiRequest<{ items: IntakeLinkItem[] }>(
      tenantId,
      `/api/v1/student-intake/links?section_id=${encodeURIComponent(linkSectionId)}`,
    );
    if (res.ok) setLinks(res.data.items ?? []);
  }, [tenantId, linkSectionId, perms.canVerifyIntake]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadMeta();
    });
    return () => {
      active = false;
    };
  }, [loadMeta]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadQueue();
    });
    return () => {
      active = false;
    };
  }, [loadQueue]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadLinks();
    });
    return () => {
      active = false;
    };
  }, [loadLinks]);

  const createFormLink = async () => {
    if (!linkSectionId || !perms.canVerifyIntake) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest<{ url: string; expires_at: string }>(tenantId, "/api/v1/student-intake/links", {
      method: "POST",
      body: JSON.stringify({ section_id: linkSectionId }),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setIssuedLink(res.data);
    setBanner({ tone: "ok", text: "Parent registration form link generated. Copy or share it now — the token is shown once." });
    await loadLinks();
  };

  const closeSectionLinks = async () => {
    if (!linkSectionId || !perms.canVerifyIntake) return;
    setBusy(true);
    const res = await apiRequest(tenantId, `/api/v1/student-intake/links?section_id=${encodeURIComponent(linkSectionId)}`, {
      method: "DELETE",
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setIssuedLink(null);
    setBanner({ tone: "ok", text: "All open parent registration links for this section have been closed." });
    await loadLinks();
  };

  const handleVerify = async (item: IntakeSubmissionItem) => {
    if (!perms.canVerifyIntake) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, `/api/v1/student-intake/${encodeURIComponent(item.id)}/verify`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setBanner({ tone: "ok", text: "Check 1 completed. Record is now ready for second-person admission approval." });
    await loadQueue();
  };

  const handleApprove = async () => {
    if (!approveTarget || !perms.canApproveIntake || !approveAdmNo.trim()) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, `/api/v1/student-intake/${encodeURIComponent(approveTarget.id)}/approve`, {
      method: "POST",
      body: JSON.stringify({
        admission_no: approveAdmNo.trim(),
        roll_no: approveRollNo ? Number(approveRollNo) : null,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setApproveTarget(null);
    setApproveAdmNo("");
    setApproveRollNo("");
    setBanner({ tone: "ok", text: "Check 2 approved! Student has been officially enrolled in the SIS directory." });
    await loadQueue();
  };

  const handleReject = async () => {
    if (!rejectTarget || rejectReason.trim().length < 3) return;
    setBusy(true);
    setBanner(null);
    const res = await apiRequest(tenantId, `/api/v1/student-intake/${encodeURIComponent(rejectTarget.id)}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason: rejectReason.trim() }),
    });
    setBusy(false);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.error });
      return;
    }
    setRejectTarget(null);
    setRejectReason("");
    setBanner({ tone: "ok", text: "Registration submission rejected." });
    await loadQueue();
  };

  const counts = useMemo(
    () => ({
      total: submissions.length,
      submitted: submissions.filter((s) => s.status === "submitted").length,
      verified: submissions.filter((s) => s.status === "verified").length,
      approved: submissions.filter((s) => s.status === "approved").length,
    }),
    [submissions],
  );

  return (
    <div className="space-y-5">
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Loaded Submissions" value={counts.total} hint="Filtered registration records" accent="#0A2142" />
        <KpiTile label="Awaiting Check 1" value={counts.submitted} hint="Class teacher or office review" accent="#D49B27" />
        <KpiTile label="Awaiting Check 2" value={counts.verified} hint="Second-person admission approval" accent="#0284C7" />
        <KpiTile label="Approved & Enrolled" value={counts.approved} hint="Synced into Student Directory" accent="#059669" />
      </div>

      {banner ? <FeedbackBanner tone={banner.tone} text={banner.text} onClose={() => setBanner(null)} /> : null}

      {/* Parent Form Link Generator */}
      {perms.canVerifyIntake ? (
        <GlassPanel
          title="Parent Registration Form Links"
          subtitle="Generate a secure section-specific registration link for families to submit student details directly."
          action={
            <button
              type="button"
              onClick={() => {
                void downloadApiFile(tenantId, "/api/v1/student-intake/export", "student-registrations.xlsx").then((err) => {
                  if (err) setBanner({ tone: "error", text: err });
                });
              }}
              className="m3-btn m3-btn-ghost"
            >
              Export Registration Sheet ↓
            </button>
          }
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[240px] flex-1">
              <Field label="Target Class & Section">
                <select className="m3-input" value={linkSectionId} onChange={(e) => setLinkSectionId(e.target.value)}>
                  <option value="">Choose section…</option>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {sectionLabelMap.get(s.id)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <button type="button" onClick={createFormLink} disabled={!linkSectionId || busy} className="m3-btn m3-btn-gold">
              Generate Form Link
            </button>
            {links.length > 0 ? (
              <button type="button" onClick={closeSectionLinks} disabled={busy} className="m3-btn m3-btn-danger">
                Close Open Links ({links.length})
              </button>
            ) : null}
          </div>

          {issuedLink ? (
            <div className="mt-4 rounded-xl border border-amber-300/70 bg-amber-50/70 p-4">
              <p className="text-xs font-bold text-[#0A2142]">Active Registration Link (expires {formatDateShort(issuedLink.expires_at)})</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="flex-1 truncate rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800">{issuedLink.url}</code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(issuedLink.url).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    });
                  }}
                  className="m3-btn m3-btn-ghost text-xs"
                >
                  {copied ? "Copied ✓" : "Copy Link"}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`${schoolName} student registration form: ${issuedLink.url}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="m3-btn m3-btn-primary text-xs"
                >
                  Share on WhatsApp ↗
                </a>
              </div>
            </div>
          ) : null}
        </GlassPanel>
      ) : null}

      {/* Two-Check Registration Queue */}
      <GlassPanel
        title="Two-Check Registration & Admission Queue"
        subtitle="Check 1 (Class Teacher / Office) verifies parent data. Check 2 (a different authorized approver) assigns Admission No. and enrolls the student."
      >
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          {(["submitted", "verified", "approved", "rejected", ""] as const).map((st) => (
            <button
              key={st || "all"}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === st ? "bg-[#0A2142] text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {st ? st.charAt(0).toUpperCase() + st.slice(1) : "All"}
            </button>
          ))}
          <select className="m3-input ml-auto w-auto text-xs" value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)} aria-label="Filter intake by section">
            <option value="">All Sections</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {sectionLabelMap.get(s.id)}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white/70 p-8 text-center text-sm text-slate-500">
            Loading registration queue…
          </div>
        ) : submissions.length === 0 ? (
          <EmptyBox
            title="No registration submissions in this state"
            description="Generate a section form link above to collect student registration details from parents."
          />
        ) : (
          <div className="m3-table-wrap">
            <table className="m3-table">
              <thead>
                <tr>
                  <th>Student Name</th>
                  <th>Section</th>
                  <th>Guardian Contact</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th className="text-right">Two-Check Actions</th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((sub) => {
                  const d = sub.data ?? {};
                  const studentName = String(d.full_name ?? d.student_name ?? "Unnamed Student");
                  const guardianName = String(d.guardian_name ?? d.father_name ?? d.mother_name ?? "—");
                  const phone = String(d.guardian_phone ?? d.phone ?? "");
                  return (
                    <tr key={sub.id}>
                      <td>
                        <p className="font-semibold text-[#0A2142]">{studentName}</p>
                        {sub.rejection_reason ? <p className="text-[11px] text-rose-600">Rejected: {sub.rejection_reason}</p> : null}
                      </td>
                      <td className="text-xs font-medium text-slate-700">
                        {sub.section_label ?? sectionLabelMap.get(sub.section_id) ?? "Assigned Section"}
                      </td>
                      <td className="text-xs text-slate-600">
                        <div>{guardianName}</div>
                        {phone ? <div className="text-[11px] text-slate-500">{phone}</div> : null}
                      </td>
                      <td>
                        <StatusPill
                          label={sub.status}
                          tone={
                            sub.status === "approved"
                              ? "emerald"
                              : sub.status === "verified"
                                ? "sky"
                                : sub.status === "rejected"
                                  ? "rose"
                                  : "amber"
                          }
                        />
                      </td>
                      <td className="text-xs text-slate-600">{formatDateShort(sub.submitted_at)}</td>
                      <td className="text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {sub.status === "submitted" && perms.canVerifyIntake ? (
                            <button type="button" onClick={() => handleVerify(sub)} disabled={busy} className="m3-btn m3-btn-primary px-2.5 py-1 text-xs">
                              Verify (Check 1)
                            </button>
                          ) : null}
                          {sub.status === "verified" && perms.canApproveIntake ? (
                            <button
                              type="button"
                              onClick={() => {
                                setApproveTarget(sub);
                                setApproveAdmNo("");
                                setApproveRollNo("");
                              }}
                              className="m3-btn m3-btn-gold px-2.5 py-1 text-xs"
                            >
                              Approve & Enroll (Check 2)
                            </button>
                          ) : null}
                          {(sub.status === "submitted" || sub.status === "verified") && (perms.canVerifyIntake || perms.canApproveIntake) ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRejectTarget(sub);
                                setRejectReason("");
                              }}
                              className="m3-btn m3-btn-danger px-2.5 py-1 text-xs"
                            >
                              Reject
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>

      {approveTarget ? (
        <ModalShell
          title="Approve & Enroll Student (Check 2)"
          subtitle="Assign the official school admission number to create the verified SIS student record."
          onClose={() => setApproveTarget(null)}
        >
          <div className="space-y-4">
            <Field label="Official Admission Number" required hint="Letters, digits, / - _ only">
              <input className="m3-input font-mono" value={approveAdmNo} onChange={(e) => setApproveAdmNo(e.target.value)} placeholder="e.g. 2026/0201" />
            </Field>
            <Field label="Roll Number (Optional)">
              <input type="number" min={1} max={9999} className="m3-input" value={approveRollNo} onChange={(e) => setApproveRollNo(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setApproveTarget(null)} className="m3-btn m3-btn-ghost">
                Cancel
              </button>
              <button type="button" onClick={handleApprove} disabled={busy || !approveAdmNo.trim()} className="m3-btn m3-btn-primary">
                {busy ? "Enrolling…" : "Confirm Enrollment"}
              </button>
            </div>
          </div>
        </ModalShell>
      ) : null}

      {rejectTarget ? (
        <ModalShell title="Reject Registration Record" subtitle="Provide a clear reason (minimum 3 characters) for audit history." onClose={() => setRejectTarget(null)}>
          <div className="space-y-4">
            <Field label="Rejection Reason" required>
              <textarea className="m3-input min-h-[84px]" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="e.g. Duplicate submission or incomplete guardian details…" />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectTarget(null)} className="m3-btn m3-btn-ghost">
                Cancel
              </button>
              <button type="button" onClick={handleReject} disabled={busy || rejectReason.trim().length < 3} className="m3-btn m3-btn-danger">
                {busy ? "Rejecting…" : "Confirm Rejection"}
              </button>
            </div>
          </div>
        </ModalShell>
      ) : null}
    </div>
  );
}

"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CampusSelect } from "@/components/admin/CampusSelect";
import {
  AlumniApiError,
  alumniApi,
  extractList,
  isValidIndianPhone,
  mapAlumniApiError,
  type AlumniProfileDetail,
  type AlumniProfileSummary,
  type AlumniRequestItem,
  type RequestKind,
  type StaffAssignment,
  type StaffRole,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/AlumniUI";

type ProfileSection = "profiles" | "requests" | "self_service" | "staff";

const STAFF_ROLES: StaffRole[] = [
  "alumni_admin",
  "coordinator",
  "fundraising",
  "events",
  "moderator",
  "auditor",
];

const REQUEST_KINDS: RequestKind[] = [
  "verification",
  "profile_change",
  "career_update",
  "achievement",
  "success_story",
];

export default function ProfilesConsole() {
  const [section, setSection] = useState<ProfileSection>("profiles");
  const [profiles, setProfiles] = useState<AlumniProfileSummary[]>([]);
  const [requests, setRequests] = useState<AlumniRequestItem[]>([]);
  const [staff, setStaff] = useState<StaffAssignment[]>([]);
  const [me, setMe] = useState<AlumniProfileDetail | null>(null);
  const [myHistory, setMyHistory] = useState<unknown[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Create profile state (including 409 duplicate confirmation)
  const [newName, setNewName] = useState("");
  const [newYear, setNewYear] = useState("");
  const [newProgramme, setNewProgramme] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [duplicateCandidates, setDuplicateCandidates] = useState<AlumniProfileSummary[]>([]);
  const [confirmNotDuplicate, setConfirmNotDuplicate] = useState(false);

  // Convert from M3 student
  const [studentId, setStudentId] = useState("");

  // Edit / detail modal
  const [activeProfile, setActiveProfile] = useState<AlumniProfileDetail | null>(null);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editCity, setEditCity] = useState("");
  const [editEmployer, setEditEmployer] = useState("");
  const [editJobTitle, setEditJobTitle] = useState("");
  const [linkUserId, setLinkUserId] = useState("");
  const [attProgramme, setAttProgramme] = useState("");
  const [attFrom, setAttFrom] = useState("");
  const [attTo, setAttTo] = useState("");
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [mergeReason, setMergeReason] = useState("");
  const [archiveReason, setArchiveReason] = useState("");
  const [archiveRedact, setArchiveRedact] = useState(false);
  const [profileDuplicates, setProfileDuplicates] = useState<AlumniProfileSummary[]>([]);

  // Staff assignment form
  const [staffUserId, setStaffUserId] = useState("");
  const [staffRole, setStaffRole] = useState<StaffRole>("coordinator");
  const [staffCampusId, setStaffCampusId] = useState("");

  // Self-service request form
  const [reqKind, setReqKind] = useState<RequestKind>("career_update");
  const [reqTitle, setReqTitle] = useState("");
  const [reqSummary, setReqSummary] = useState("");
  const [meBio, setMeBio] = useState("");

  // Privacy switches
  const [privDirectory, setPrivDirectory] = useState(false);
  const [privGraduation, setPrivGraduation] = useState(true);
  const [privEmployment, setPrivEmployment] = useState(false);
  const [privCity, setPrivCity] = useState(false);
  const [privEmail, setPrivEmail] = useState(false);
  const [privPhone, setPrivPhone] = useState(false);

  const loadSection = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (section === "profiles") {
        const res = await alumniApi.listProfiles({ limit: 50 });
        setProfiles(extractList<AlumniProfileSummary>(res, ["profiles", "items", "rows"]));
      } else if (section === "requests") {
        const res = await alumniApi.listRequests({ limit: 50 });
        setRequests(extractList<AlumniRequestItem>(res, ["requests", "items", "rows"]));
      } else if (section === "staff") {
        const res = await alumniApi.listStaff();
        setStaff(extractList<StaffAssignment>(res, ["staff", "assignments", "items", "rows"]));
      } else {
        const [meRes, histRes] = await Promise.all([
          alumniApi.getMe().catch(() => null),
          alumniApi.getMyHistory().catch(() => []),
        ]);
        setMe(meRes);
        setMyHistory(extractList<unknown>(histRes, ["history", "requests", "items", "rows"]));
        if (meRes) {
          setMeBio(meRes.bio ?? "");
          setPrivDirectory(Boolean(meRes.directory_consent));
          setPrivGraduation(Boolean(meRes.show_graduation));
          setPrivEmployment(Boolean(meRes.show_employment));
          setPrivCity(Boolean(meRes.show_city));
          setPrivEmail(Boolean(meRes.show_email));
          setPrivPhone(Boolean(meRes.show_phone));
        }
      }
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setLoading(false);
    }
  }, [section]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSection();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSection]);

  async function handleCreateProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (newPhone.trim() && !isValidIndianPhone(newPhone)) {
      setError("Phone must be in Indian +91 format (e.g. +919876543210).");
      return;
    }
    try {
      await alumniApi.createProfile({
        full_name: newName.trim(),
        passing_year: newYear ? Number(newYear) : undefined,
        programme: newProgramme.trim() || undefined,
        email: newEmail.trim() || undefined,
        phone: newPhone.trim() || undefined,
        confirm_not_duplicate: confirmNotDuplicate || undefined,
      });
      setSuccess("Alumni profile created in pending status. A second staff member must verify it.");
      setNewName("");
      setNewYear("");
      setNewProgramme("");
      setNewEmail("");
      setNewPhone("");
      setDuplicateCandidates([]);
      setConfirmNotDuplicate(false);
      await loadSection();
    } catch (err) {
      if (err instanceof AlumniApiError && err.status === 409) {
        const cands = extractList<AlumniProfileSummary>(err.details, ["duplicates", "candidates", "items"]);
        setDuplicateCandidates(cands);
      }
      setError(mapAlumniApiError(err));
    }
  }

  async function handleConvertStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!studentId.trim()) return;
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.convertFromStudent(studentId.trim());
      setSuccess(`Converted M3 student ${studentId.trim()} into an alumni profile.`);
      setStudentId("");
      await loadSection();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function openManageProfile(id: string) {
    setError(null);
    setSuccess(null);
    setEditModalOpen(true);
    try {
      const [detail, dups] = await Promise.all([
        alumniApi.getProfile(id),
        alumniApi.getDuplicates(id).catch(() => []),
      ]);
      setActiveProfile(detail);
      setEditCity(detail.city ?? "");
      setEditEmployer(detail.employer ?? "");
      setEditJobTitle(detail.job_title ?? "");
      setProfileDuplicates(extractList<AlumniProfileSummary>(dups, ["duplicates", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
      setEditModalOpen(false);
    }
  }

  async function handleUpdateProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProfile) return;
    setError(null);
    setSuccess(null);
    try {
      const updated = await alumniApi.updateProfile(activeProfile.id, {
        expected_version: activeProfile.version ?? 1,
        city: editCity.trim() || undefined,
        employer: editEmployer.trim() || undefined,
        job_title: editJobTitle.trim() || undefined,
      });
      setActiveProfile(updated);
      setSuccess("Profile updated using optimistic version lock.");
      await loadSection();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleVerifyDecision(id: string, decision: "verify" | "reject") {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.decideProfile(id, {
        decision,
        reason: decision === "reject" ? "Verification criteria not met" : "Verified by reviewer",
      });
      setSuccess(`Profile ${decision === "verify" ? "verified" : "rejected"}.`);
      await loadSection();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleLinkUser() {
    if (!activeProfile || !linkUserId.trim()) return;
    setError(null);
    try {
      await alumniApi.linkUser(activeProfile.id, { user_id: linkUserId.trim() });
      setSuccess("M27 login linked to alumni profile.");
      setLinkUserId("");
      await openManageProfile(activeProfile.id);
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleAddAttendance() {
    if (!activeProfile || !attProgramme.trim() || !attFrom || !attTo) return;
    setError(null);
    try {
      await alumniApi.addAttendance(activeProfile.id, {
        programme: attProgramme.trim(),
        from_year: Number(attFrom),
        to_year: Number(attTo),
      });
      setSuccess("Attendance history record added.");
      setAttProgramme("");
      setAttFrom("");
      setAttTo("");
      await openManageProfile(activeProfile.id);
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleMerge() {
    if (!activeProfile || !mergeTargetId.trim() || !mergeReason.trim()) return;
    setError(null);
    try {
      await alumniApi.mergeProfiles(activeProfile.id, {
        target_profile_id: mergeTargetId.trim(),
        reason: mergeReason.trim(),
      });
      setSuccess("Profiles merged. Consent flags were intentionally NOT transferred.");
      setMergeTargetId("");
      setMergeReason("");
      setEditModalOpen(false);
      await loadSection();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleArchive() {
    if (!activeProfile || !archiveReason.trim()) return;
    setError(null);
    try {
      await alumniApi.archiveProfile(activeProfile.id, {
        reason: archiveReason.trim(),
        redact: archiveRedact,
      });
      setSuccess(archiveRedact ? "Profile archived and personal fields redacted." : "Profile archived.");
      setArchiveReason("");
      setEditModalOpen(false);
      await loadSection();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleRestore(id: string) {
    setError(null);
    try {
      await alumniApi.restoreProfile(id, { reason: "Restored by alumni administrator" });
      setSuccess("Profile restored.");
      await loadSection();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleDecideRequest(id: string, decision: "approve" | "reject", publish = false) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.decideRequest(id, { decision, publish });
      setSuccess(`Request ${decision === "approve" ? "approved" : "rejected"}.`);
      await loadSection();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleAssignStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!staffUserId.trim()) return;
    setError(null);
    try {
      await alumniApi.assignStaff({
        user_id: staffUserId.trim(),
        role: staffRole,
        campus_id: staffCampusId.trim() || null,
      });
      setSuccess("Staff duty assigned.");
      setStaffUserId("");
      setStaffCampusId("");
      await loadSection();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleRemoveStaff(id: string) {
    setError(null);
    try {
      await alumniApi.removeStaff(id);
      setSuccess("Staff duty removed.");
      await loadSection();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleSaveSelfService(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await alumniApi.updateMe({ bio: meBio.trim() });
      await alumniApi.updateMyPrivacy({
        directory_consent: privDirectory,
        show_graduation: privGraduation,
        show_employment: privEmployment,
        show_city: privCity,
        show_email: privEmail,
        show_phone: privPhone,
      });
      setSuccess("Your alumni profile and privacy controls have been updated.");
      await loadSection();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleSubmitMyRequest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await alumniApi.submitMyRequest({
        kind: reqKind,
        title: reqTitle.trim() || undefined,
        summary: reqSummary.trim() || undefined,
      });
      setSuccess("Self-service request submitted for staff review.");
      setReqTitle("");
      setReqSummary("");
      await loadSection();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Module 33 · Identity, Verification & Consent"
        title="Alumni Profiles & Verification"
        subtitle="Create, verify with separation of duties, convert M3 students, deduplicate/merge, manage self-service privacy, and assign M33 staff duties."
      />

      <BoundaryDisclosure
        title="Separation of Duties & Consent Safety"
        text="The staff member who creates a profile cannot verify it (self_verification 403). Merging duplicate profiles never transfers privacy consent flags automatically — the surviving alumnus must re-confirm consent."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["profiles", "Profiles & Verification"],
            ["requests", "Staff Requests Queue"],
            ["self_service", "Self-Service & Privacy"],
            ["staff", "M33 Staff Duties"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`alu-btn alu-btn-sm ${section === key ? "alu-btn-primary" : "alu-btn-secondary"}`}
            onClick={() => setSection(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingBlock />
      ) : section === "profiles" ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <Panel title="Create Alumni Profile" subtitle="Checks for duplicates automatically (409 handling)." className="lg:col-span-2">
              <form className="grid grid-cols-1 sm:grid-cols-2 gap-3" onSubmit={(e) => void handleCreateProfile(e)}>
                <div>
                  <label className="alu-label" htmlFor="p-name">Full Name *</label>
                  <input id="p-name" className="alu-input" required value={newName} onChange={(e) => setNewName(e.target.value)} />
                </div>
                <div>
                  <label className="alu-label" htmlFor="p-year">Passing Year</label>
                  <input id="p-year" className="alu-input" type="number" value={newYear} onChange={(e) => setNewYear(e.target.value)} />
                </div>
                <div>
                  <label className="alu-label" htmlFor="p-prog">Programme</label>
                  <input id="p-prog" className="alu-input" value={newProgramme} onChange={(e) => setNewProgramme(e.target.value)} />
                </div>
                <div>
                  <label className="alu-label" htmlFor="p-email">Email</label>
                  <input id="p-email" className="alu-input" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
                </div>
                <div>
                  <label className="alu-label" htmlFor="p-phone">Phone (+91...)</label>
                  <input id="p-phone" className="alu-input" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="+919876543210" />
                </div>
                <div className="flex items-end">
                  <button type="submit" className="alu-btn alu-btn-primary w-full">
                    Create Profile
                  </button>
                </div>

                {duplicateCandidates.length > 0 ? (
                  <div className="sm:col-span-2 alu-alert alu-alert-warning flex-col items-start">
                    <div className="font-semibold">Possible duplicate records detected:</div>
                    <ul className="list-disc pl-5 text-xs space-y-1">
                      {duplicateCandidates.map((d) => (
                        <li key={d.id}>
                          {d.full_name} (Batch {d.passing_year ?? "—"}, {d.programme ?? "—"}) — status: {d.status}
                        </li>
                      ))}
                    </ul>
                    <label className="flex items-center gap-2 text-xs font-semibold mt-2">
                      <input
                        type="checkbox"
                        checked={confirmNotDuplicate}
                        onChange={(e) => setConfirmNotDuplicate(e.target.checked)}
                      />
                      Confirm this is a distinct person (confirm_not_duplicate) and resubmit
                    </label>
                  </div>
                ) : null}
              </form>
            </Panel>

            <Panel title="Convert M3 Student" subtitle="Promote a graduated student record into M33.">
              <form className="space-y-3" onSubmit={(e) => void handleConvertStudent(e)}>
                <div>
                  <label className="alu-label" htmlFor="m3-student-id">M3 Student ID</label>
                  <input
                    id="m3-student-id"
                    className="alu-input"
                    required
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value)}
                    placeholder="UUID of graduated student"
                  />
                </div>
                <button type="submit" className="alu-btn alu-btn-gold w-full">
                  Convert to Alumni
                </button>
              </form>
            </Panel>
          </div>

          <Panel title="Alumni Profiles Registry" subtitle="Verify, inspect (audit-logged), merge, or restore profiles.">
            {profiles.length === 0 ? (
              <EmptyState title="No alumni profiles" description="Create a profile or convert a graduated M3 student above." />
            ) : (
              <div className="alu-table-wrap">
                <table className="alu-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Batch</th>
                      <th>Programme</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profiles.map((p) => (
                      <tr key={p.id}>
                        <td className="font-semibold text-[#10243D]">{p.full_name}</td>
                        <td className="alu-num">{p.passing_year ?? "—"}</td>
                        <td>{p.programme ?? "—"}</td>
                        <td>
                          <StatusBadge status={p.status} />
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-secondary"
                              onClick={() => void openManageProfile(p.id)}
                            >
                              Manage
                            </button>
                            {p.status === "pending" ? (
                              <>
                                <button
                                  type="button"
                                  className="alu-btn alu-btn-sm alu-btn-primary"
                                  onClick={() => void handleVerifyDecision(p.id, "verify")}
                                >
                                  Verify
                                </button>
                                <button
                                  type="button"
                                  className="alu-btn alu-btn-sm alu-btn-danger"
                                  onClick={() => void handleVerifyDecision(p.id, "reject")}
                                >
                                  Reject
                                </button>
                              </>
                            ) : null}
                            {p.status === "archived" ? (
                              <button
                                type="button"
                                className="alu-btn alu-btn-sm alu-btn-gold"
                                onClick={() => void handleRestore(p.id)}
                              >
                                Restore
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
          </Panel>
        </div>
      ) : section === "requests" ? (
        <Panel title="Staff Requests Queue" subtitle="Verification, profile changes, career updates, achievements, and stories.">
          {requests.length === 0 ? (
            <EmptyState title="No pending alumni requests" description="All alumni requests have been reviewed." />
          ) : (
            <div className="alu-table-wrap">
              <table className="alu-table">
                <thead>
                  <tr>
                    <th>Kind</th>
                    <th>Alumnus</th>
                    <th>Summary</th>
                    <th>Status</th>
                    <th>Review</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <StatusBadge status={r.kind} />
                      </td>
                      <td className="font-semibold text-[#10243D]">{r.alumni_name ?? r.profile_id ?? "—"}</td>
                      <td className="text-xs text-[#52647C]">{r.title || r.summary || "—"}</td>
                      <td>
                        <StatusBadge status={r.status} />
                      </td>
                      <td>
                        {r.status === "pending" ? (
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-primary"
                              onClick={() => void handleDecideRequest(r.id, "approve", false)}
                            >
                              Approve
                            </button>
                            {r.kind === "achievement" || r.kind === "success_story" ? (
                              <button
                                type="button"
                                className="alu-btn alu-btn-sm alu-btn-gold"
                                onClick={() => void handleDecideRequest(r.id, "approve", true)}
                              >
                                Approve & Publish
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-danger"
                              onClick={() => void handleDecideRequest(r.id, "reject", false)}
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-[#52647C]">Decided</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ) : section === "self_service" ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Panel title="My Alumni Profile & Privacy Controls" subtitle="Explicit consent switches enforced across directory and public feeds.">
            <form className="space-y-3" onSubmit={(e) => void handleSaveSelfService(e)}>
              <div className="text-xs text-[#52647C]">
                Signed-in alumni profile: <strong>{me?.full_name ?? "No linked alumni profile on this account"}</strong>
              </div>
              <div>
                <label className="alu-label" htmlFor="me-bio">Short Bio</label>
                <textarea id="me-bio" className="alu-textarea" value={meBio} onChange={(e) => setMeBio(e.target.value)} />
              </div>
              <div className="space-y-2 text-xs text-[#10243D]">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={privDirectory} onChange={(e) => setPrivDirectory(e.target.checked)} />
                  Include my profile in the alumni directory (directory_consent)
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={privGraduation} onChange={(e) => setPrivGraduation(e.target.checked)} />
                  Show graduation year & programme
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={privEmployment} onChange={(e) => setPrivEmployment(e.target.checked)} />
                  Show employer & job title
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={privCity} onChange={(e) => setPrivCity(e.target.checked)} />
                  Show city
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={privEmail} onChange={(e) => setPrivEmail(e.target.checked)} />
                  Show email (only to authorized/consented contexts)
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={privPhone} onChange={(e) => setPrivPhone(e.target.checked)} />
                  Show phone (only to authorized/consented contexts)
                </label>
              </div>
              <button type="submit" className="alu-btn alu-btn-primary">
                Save Profile & Privacy
              </button>
            </form>
          </Panel>

          <Panel title="Submit Self-Service Request" subtitle="Career update, profile change, achievement, or success story.">
            <form className="space-y-3" onSubmit={(e) => void handleSubmitMyRequest(e)}>
              <div>
                <label className="alu-label" htmlFor="req-kind">Request Kind</label>
                <select id="req-kind" className="alu-select" value={reqKind} onChange={(e) => setReqKind(e.target.value as RequestKind)}>
                  {REQUEST_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="alu-label" htmlFor="req-title">Title</label>
                <input id="req-title" className="alu-input" value={reqTitle} onChange={(e) => setReqTitle(e.target.value)} />
              </div>
              <div>
                <label className="alu-label" htmlFor="req-summary">Details</label>
                <textarea id="req-summary" className="alu-textarea" value={reqSummary} onChange={(e) => setReqSummary(e.target.value)} />
              </div>
              <button type="submit" className="alu-btn alu-btn-gold">
                Submit Request
              </button>
            </form>

            {myHistory.length > 0 ? (
              <div className="mt-4 pt-4 border-t border-[#10243D]/10 space-y-2">
                <div className="alu-label">My Recent Requests / History</div>
                {myHistory.slice(0, 5).map((item, idx) => {
                  const rec = item as { id?: string; kind?: string; status?: string; title?: string };
                  return (
                    <div key={rec.id ?? idx} className="flex items-center justify-between text-xs py-1">
                      <span>{rec.title ?? rec.kind ?? "Activity"}</span>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={rec.status ?? "open"} />
                        {rec.id && rec.status === "pending" ? (
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-secondary"
                            onClick={() => void alumniApi.withdrawMyRequest(rec.id!).then(loadSection)}
                          >
                            Withdraw
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </Panel>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <Panel title="Assign M33 Staff Duty" subtitle="Grant role-scoped alumni advancement duties.">
            <form className="space-y-3" onSubmit={(e) => void handleAssignStaff(e)}>
              <div>
                <label className="alu-label" htmlFor="st-user">M27 User ID *</label>
                <input id="st-user" className="alu-input" required value={staffUserId} onChange={(e) => setStaffUserId(e.target.value)} />
              </div>
              <div>
                <label className="alu-label" htmlFor="st-role">Role</label>
                <select id="st-role" className="alu-select" value={staffRole} onChange={(e) => setStaffRole(e.target.value as StaffRole)}>
                  {STAFF_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="alu-label" htmlFor="st-campus">Campus (optional)</label>
                <CampusSelect id="st-campus" className="alu-input" emptyLabel="All campuses" value={staffCampusId} onChange={setStaffCampusId} />
              </div>
              <button type="submit" className="alu-btn alu-btn-primary w-full">
                Assign Duty
              </button>
            </form>
          </Panel>

          <Panel title="Active M33 Staff Assignments" className="lg:col-span-2">
            {staff.length === 0 ? (
              <EmptyState title="No staff duties assigned" description="Assign an alumni_admin, coordinator, fundraising, events, moderator, or auditor role." />
            ) : (
              <div className="alu-table-wrap">
                <table className="alu-table">
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Role</th>
                      <th>Campus</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staff.map((s) => (
                      <tr key={s.id}>
                        <td className="font-semibold text-[#10243D]">{s.user_name ?? s.user_email ?? s.user_id}</td>
                        <td>
                          <StatusBadge status={s.role} />
                        </td>
                        <td>{s.campus_id ?? "All Campuses"}</td>
                        <td>
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-danger"
                            onClick={() => void handleRemoveStaff(s.id)}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}

      <ModalShell open={editModalOpen} title="Manage Alumni Profile" onClose={() => setEditModalOpen(false)}>
        {activeProfile ? (
          <div className="space-y-5">
            <div className="alu-alert alu-alert-warning">
              <strong>Opening this record is logged.</strong> Optimistic version lock: v{activeProfile.version ?? 1}.
            </div>

            <form className="grid grid-cols-1 sm:grid-cols-3 gap-3" onSubmit={(e) => void handleUpdateProfile(e)}>
              <div>
                <label className="alu-label" htmlFor="ed-city">City</label>
                <input id="ed-city" className="alu-input" value={editCity} onChange={(e) => setEditCity(e.target.value)} />
              </div>
              <div>
                <label className="alu-label" htmlFor="ed-emp">Employer</label>
                <input id="ed-emp" className="alu-input" value={editEmployer} onChange={(e) => setEditEmployer(e.target.value)} />
              </div>
              <div>
                <label className="alu-label" htmlFor="ed-job">Job Title</label>
                <input id="ed-job" className="alu-input" value={editJobTitle} onChange={(e) => setEditJobTitle(e.target.value)} />
              </div>
              <div className="sm:col-span-3">
                <button type="submit" className="alu-btn alu-btn-primary alu-btn-sm">
                  Save Changes (with expected_version)
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#10243D]/10">
              <div className="space-y-2">
                <div className="alu-label">Link M27 Login</div>
                <input
                  className="alu-input"
                  value={linkUserId}
                  onChange={(e) => setLinkUserId(e.target.value)}
                  placeholder="M27 User UUID"
                />
                <button type="button" className="alu-btn alu-btn-sm alu-btn-secondary" onClick={() => void handleLinkUser()}>
                  Link User Account
                </button>
              </div>

              <div className="space-y-2">
                <div className="alu-label">Add Attendance History</div>
                <div className="grid grid-cols-3 gap-2">
                  <input className="alu-input" placeholder="Programme" value={attProgramme} onChange={(e) => setAttProgramme(e.target.value)} />
                  <input className="alu-input" type="number" placeholder="From" value={attFrom} onChange={(e) => setAttFrom(e.target.value)} />
                  <input className="alu-input" type="number" placeholder="To" value={attTo} onChange={(e) => setAttTo(e.target.value)} />
                </div>
                <button type="button" className="alu-btn alu-btn-sm alu-btn-secondary" onClick={() => void handleAddAttendance()}>
                  Add Attendance Row
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-[#10243D]/10 space-y-2">
              <div className="alu-label">Duplicate Detection & Merge (Never Transfers Consent)</div>
              {profileDuplicates.length > 0 ? (
                <div className="text-xs text-[#b45309]">
                  Potential duplicates: {profileDuplicates.map((d) => `${d.full_name} (${d.id})`).join(", ")}
                </div>
              ) : (
                <div className="text-xs text-[#52647C]">No automatic duplicate matches found.</div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  className="alu-input"
                  placeholder="Surviving target profile ID"
                  value={mergeTargetId}
                  onChange={(e) => setMergeTargetId(e.target.value)}
                />
                <input
                  className="alu-input"
                  placeholder="Merge reason (audited)"
                  value={mergeReason}
                  onChange={(e) => setMergeReason(e.target.value)}
                />
              </div>
              <button type="button" className="alu-btn alu-btn-sm alu-btn-gold" onClick={() => void handleMerge()}>
                Merge into Target Profile
              </button>
            </div>

            <div className="pt-3 border-t border-[#10243D]/10 space-y-2">
              <div className="alu-label">Archive / Redact Profile</div>
              <input
                className="alu-input"
                placeholder="Reason for archiving"
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
              />
              <label className="flex items-center gap-2 text-xs text-[#b91c1c] font-semibold">
                <input type="checkbox" checked={archiveRedact} onChange={(e) => setArchiveRedact(e.target.checked)} />
                Redact personal contact fields upon archive
              </label>
              <button type="button" className="alu-btn alu-btn-sm alu-btn-danger" onClick={() => void handleArchive()}>
                Archive Profile
              </button>
            </div>
          </div>
        ) : (
          <LoadingBlock label="Loading profile details..." />
        )}
      </ModalShell>
    </div>
  );
}

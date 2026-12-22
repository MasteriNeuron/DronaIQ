"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ResultsDirectory } from "../_lib/directory";
import {
  generateResultIdempotencyKey,
  resultsApi,
  type ResultBatch,
  type ResultHandoffRecord,
  type ResultPolicyVersion,
} from "../_lib/api";
import {
  EmptyState,
  InlineBanner,
  ModalDialog,
  ResultCard,
  StatusBadge,
} from "../_components/ResultsUI";

export function BatchesConsole({ directory }: { directory: ResultsDirectory }) {
  const [batches, setBatches] = useState<ResultBatch[]>([]);
  const [handoffs, setHandoffs] = useState<ResultHandoffRecord[]>([]);
  const [policies, setPolicies] = useState<ResultPolicyVersion[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);

  // Create Batch Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newSessionId, setNewSessionId] = useState(directory.defaultSessionId);
  const [newTermId, setNewTermId] = useState(directory.terms[0]?.id ?? "");
  const [newSectionId, setNewSectionId] = useState(directory.sections[0]?.id ?? "");
  const [newPolicyId, setNewPolicyId] = useState("");
  const [selectedHandoffIds, setSelectedHandoffIds] = useState<string[]>([]);

  // Reject / Amend Modal
  const [actionModal, setActionModal] = useState<{
    mode: "reject" | "amend";
    batch: ResultBatch;
  } | null>(null);
  const [actionReason, setActionReason] = useState("");

  // Moderation Proposal Form
  const [modScope, setModScope] = useState<"class" | "subject" | "student">("student");
  const [modType, setModType] = useState<
    "grace_marks" | "scaling" | "remark_override" | "status_override" | "withhold"
  >("grace_marks");
  const [modStudentId, setModStudentId] = useState("");
  const [modSubjectId, setModSubjectId] = useState("");
  const [modDelta, setModDelta] = useState("2");
  const [modValue, setModValue] = useState("");
  const [modReason, setModReason] = useState("");

  // Remarks Editor Form
  const [remarkStudentId, setRemarkStudentId] = useState("");
  const [teacherRemark, setTeacherRemark] = useState("");
  const [principalRemark, setPrincipalRemark] = useState("");

  const termMap = useMemo(
    () => new Map(directory.terms.map((t) => [t.id, t])),
    [directory.terms],
  );
  const sectionMap = useMemo(
    () => new Map(directory.sections.map((s) => [s.id, s])),
    [directory.sections],
  );
  const studentMap = useMemo(
    () => new Map(directory.students.map((s) => [s.id, s])),
    [directory.students],
  );

  const loadAll = useCallback(async () => {
    const [bRes, hRes, pRes] = await Promise.allSettled([
      resultsApi.listBatches(),
      resultsApi.listHandoffs(),
      resultsApi.listPolicies(),
    ]);
    if (bRes.status === "fulfilled") {
      const items = bRes.value.items ?? [];
      setBatches(items);
      setSelectedBatchId((prev) =>
        prev && items.some((b) => b.id === prev) ? prev : (items[0]?.id ?? ""),
      );
    }
    if (hRes.status === "fulfilled") {
      setHandoffs(hRes.value.items ?? []);
    }
    if (pRes.status === "fulfilled") {
      const pItems = pRes.value.items ?? [];
      setPolicies(pItems);
      const approved = pItems.find((p) => p.approval_status === "approved") ?? pItems[0];
      if (approved) setNewPolicyId((prev) => prev || approved.id);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      resultsApi.listBatches(),
      resultsApi.listHandoffs(),
      resultsApi.listPolicies(),
    ]).then(([bRes, hRes, pRes]) => {
      if (!active) return;
      if (bRes.status === "fulfilled") {
        const items = bRes.value.items ?? [];
        setBatches(items);
        setSelectedBatchId(items[0]?.id ?? "");
      }
      if (hRes.status === "fulfilled") setHandoffs(hRes.value.items ?? []);
      if (pRes.status === "fulfilled") {
        const pItems = pRes.value.items ?? [];
        setPolicies(pItems);
        const approved = pItems.find((p) => p.approval_status === "approved") ?? pItems[0];
        if (approved) setNewPolicyId(approved.id);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const selectedBatch = useMemo(
    () => batches.find((b) => b.id === selectedBatchId) ?? null,
    [batches, selectedBatchId],
  );

  const batchModerations = useMemo(
    () => directory.moderations.filter((m) => !selectedBatchId || m.batch_id === selectedBatchId),
    [directory.moderations, selectedBatchId],
  );

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const sec = sectionMap.get(newSectionId);
    if (!newSessionId || !newTermId || !sec || !newPolicyId) {
      setBanner({
        tone: "warning",
        message: "Select session, exam term, section, and an approved grading policy.",
      });
      return;
    }
    setBusyKey("create-batch");
    setBanner(null);
    try {
      await resultsApi.createBatch({
        idempotency_key: generateResultIdempotencyKey("m10-batch"),
        academic_session_id: newSessionId,
        exam_term_id: newTermId,
        class_id: sec.class_id,
        section_id: sec.id,
        policy_version_id: newPolicyId,
        source_handoff_ids: selectedHandoffIds,
      });
      setCreateOpen(false);
      setSelectedHandoffIds([]);
      setBanner({ tone: "success", message: "Result batch created in draft status." });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to create result batch.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const runBatchAction = async (
    batch: ResultBatch,
    action: "calculate" | "submit" | "approve" | "publish",
  ) => {
    setBusyKey(`${batch.id}:${action}`);
    setBanner(null);
    try {
      if (action === "calculate") {
        await resultsApi.calculateBatch(batch.id, batch.optimistic_version);
        setBanner({ tone: "success", message: "Atomic result calculation completed." });
      } else if (action === "submit") {
        await resultsApi.submitBatch(batch.id, {
          expected_optimistic_version: batch.optimistic_version,
        });
        setBanner({ tone: "success", message: "Batch submitted for Principal approval." });
      } else if (action === "approve") {
        await resultsApi.approveBatch(batch.id, {
          expected_optimistic_version: batch.optimistic_version,
        });
        setBanner({ tone: "success", message: "Batch approved and ready for publication." });
      } else {
        await resultsApi.publishBatch(batch.id, batch.optimistic_version);
        setBanner({
          tone: "success",
          message:
            "Official results published! Immutable versioned report cards generated and M18 notification events queued.",
        });
      }
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : `Failed to ${action} batch.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmModalAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionModal) return;
    const reason = actionReason.trim();
    if (reason.length < 5) {
      setBanner({ tone: "warning", message: "Enter a clear reason (at least 5 characters)." });
      return;
    }
    setBusyKey(`modal:${actionModal.mode}`);
    setBanner(null);
    try {
      if (actionModal.mode === "reject") {
        await resultsApi.rejectBatch(actionModal.batch.id, {
          reason,
          expected_optimistic_version: actionModal.batch.optimistic_version,
        });
        setBanner({ tone: "success", message: "Batch rejected and returned for revision." });
      } else {
        await resultsApi.amendBatch(actionModal.batch.id, {
          idempotency_key: generateResultIdempotencyKey("m10-amend"),
          amendment_reason: reason,
        });
        setBanner({
          tone: "success",
          message: "Amendment batch created from published lineage for re-evaluation.",
        });
      }
      setActionModal(null);
      setActionReason("");
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Batch transition failed.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleProposeModeration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBatch) return;
    if (modReason.trim().length < 3) {
      setBanner({ tone: "warning", message: "Provide a justification for the moderation proposal." });
      return;
    }
    setBusyKey("propose-mod");
    setBanner(null);
    try {
      await resultsApi.proposeModeration(selectedBatch.id, {
        scope: modScope,
        proposal_type: modType,
        student_id: modStudentId || undefined,
        subject_id: modSubjectId || undefined,
        proposed_delta:
          modType === "grace_marks" || modType === "scaling" ? Number(modDelta) : undefined,
        proposed_value:
          modType === "remark_override" || modType === "status_override"
            ? modValue.trim() || undefined
            : undefined,
        reason: modReason.trim(),
        expected_optimistic_version: selectedBatch.optimistic_version,
      });
      setModReason("");
      setModValue("");
      setBanner({
        tone: "success",
        message: "Moderation / re-evaluation proposal submitted for Principal decision.",
      });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to submit moderation proposal.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDecideModeration = async (
    moderationId: string,
    decision: "approved" | "rejected",
  ) => {
    setBusyKey(`mod:${moderationId}`);
    setBanner(null);
    try {
      await resultsApi.decideModeration(moderationId, {
        decision,
        decision_reason:
          decision === "approved"
            ? "Approved by Principal / Exam Office"
            : "Rejected during moderation review",
      });
      setBanner({
        tone: "success",
        message: `Moderation proposal ${decision}. Recalculate batch to reflect changes.`,
      });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to record moderation decision.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveRemarks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBatch || !remarkStudentId) {
      setBanner({ tone: "warning", message: "Select a batch and student to update remarks." });
      return;
    }
    setBusyKey("save-remarks");
    setBanner(null);
    try {
      await resultsApi.updateRemarks(selectedBatch.id, {
        student_id: remarkStudentId,
        teacher_remarks: teacherRemark.trim() || null,
        principal_remarks: directory.canApprovePublish ? principalRemark.trim() || null : undefined,
        expected_optimistic_version: selectedBatch.optimistic_version,
      });
      setBanner({ tone: "success", message: "Student report-card remarks saved." });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to save remarks.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {banner ? (
        <InlineBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      {/* Result Batches Pipeline */}
      <ResultCard className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0f1e3c]">
              Result Processing, Approval & Publication Pipeline
            </h2>
            <p className="text-xs text-slate-600">
              Maker-checker workflow: Calculate → Submit → Principal Approve → Publish Official
              Report Cards (or Amend post-publication).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={loadAll} className="res-btn-ghost">
              Refresh
            </button>
            <button
              type="button"
              disabled={!directory.canProcess}
              onClick={() => setCreateOpen(true)}
              className="res-btn-primary"
            >
              + New Result Batch
            </button>
          </div>
        </div>

        {batches.length === 0 ? (
          <EmptyState
            title="No result batches created yet"
            description="Create a result batch from an approved grading policy and verified M9 marks handoffs."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="res-table">
              <thead>
                <tr>
                  <th>Select</th>
                  <th>Term</th>
                  <th>Section</th>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Workflow Actions</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => {
                  const isSelected = b.id === selectedBatchId;
                  return (
                    <tr key={b.id} className={isSelected ? "bg-[#c8a24a]/10" : ""}>
                      <td>
                        <input
                          type="radio"
                          name="active-batch"
                          aria-label={`Select batch ${b.id}`}
                          checked={isSelected}
                          onChange={() => setSelectedBatchId(b.id)}
                        />
                      </td>
                      <td className="font-semibold text-[#0f1e3c]">
                        {termMap.get(b.exam_term_id)?.name ?? b.exam_term_id.slice(0, 8)}
                        {b.is_amendment ? (
                          <span className="ml-1.5 text-[10px] font-bold uppercase text-amber-700">
                            (Amendment)
                          </span>
                        ) : null}
                      </td>
                      <td className="text-xs text-slate-600">
                        {sectionMap.get(b.section_id)?.display_label ?? b.section_id.slice(0, 8)}
                      </td>
                      <td className="font-mono text-xs text-slate-600">
                        v{b.batch_version} · opt#{b.optimistic_version}
                      </td>
                      <td>
                        <StatusBadge
                          tone={
                            b.status === "published"
                              ? "emerald"
                              : b.status === "approved"
                                ? "sky"
                                : b.status === "rejected"
                                  ? "rose"
                                  : "amber"
                          }
                        >
                          {b.status.replace(/_/g, " ")}
                        </StatusBadge>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          {(b.status === "draft" ||
                            b.status === "processing" ||
                            b.status === "rejected") && (
                            <button
                              type="button"
                              disabled={!directory.canProcess || busyKey !== null}
                              onClick={() => runBatchAction(b, "calculate")}
                              className="res-btn-ghost !px-2.5 !py-1 text-xs"
                            >
                              Calculate
                            </button>
                          )}
                          {(b.status === "draft" ||
                            b.status === "processing" ||
                            b.status === "rejected") && (
                            <button
                              type="button"
                              disabled={!directory.canProcess || busyKey !== null}
                              onClick={() => runBatchAction(b, "submit")}
                              className="res-btn-primary !px-2.5 !py-1 text-xs"
                            >
                              Submit
                            </button>
                          )}
                          {(b.status === "in_review" || b.status === "moderation_requested") && (
                            <>
                              <button
                                type="button"
                                disabled={!directory.canApprovePublish || busyKey !== null}
                                onClick={() => runBatchAction(b, "approve")}
                                className="res-btn-primary !px-2.5 !py-1 text-xs"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={!directory.canApprovePublish || busyKey !== null}
                                onClick={() => setActionModal({ mode: "reject", batch: b })}
                                className="res-btn-ghost !px-2.5 !py-1 text-xs text-rose-700"
                              >
                                Reject
                              </button>
                            </>
                          )}
                          {b.status === "approved" && (
                            <button
                              type="button"
                              disabled={!directory.canApprovePublish || busyKey !== null}
                              onClick={() => runBatchAction(b, "publish")}
                              className="res-btn-gold !px-2.5 !py-1 text-xs"
                            >
                              Publish Official
                            </button>
                          )}
                          {b.status === "published" && (
                            <button
                              type="button"
                              disabled={!directory.canApprovePublish || busyKey !== null}
                              onClick={() => setActionModal({ mode: "amend", batch: b })}
                              className="res-btn-ghost !px-2.5 !py-1 text-xs"
                            >
                              Create Amendment
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </ResultCard>

      {/* M9 Handoffs Inbox */}
      <ResultCard className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[#0f1e3c]">Verified M9 Marks Handoffs</h3>
            <p className="text-xs text-slate-600">
              Immutable `exam-results-handoff.v1` envelopes received from Module 9 Examinations
            </p>
          </div>
          <StatusBadge tone="navy">{handoffs.length} handoffs</StatusBadge>
        </div>
        {handoffs.length === 0 ? (
          <p className="text-xs text-slate-500">
            No M9 handoff envelopes ingested yet. Complete marks verification & handoff in M9
            Examinations.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="res-table">
              <thead>
                <tr>
                  <th>Handoff ID</th>
                  <th>Exam Term</th>
                  <th>Schedule</th>
                  <th>Source Ver.</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {handoffs.slice(0, 10).map((h) => (
                  <tr key={h.id}>
                    <td className="font-mono text-xs text-slate-700">{h.id.slice(0, 12)}…</td>
                    <td className="text-xs font-medium text-[#0f1e3c]">
                      {termMap.get(h.exam_term_id)?.name ?? h.exam_term_id.slice(0, 8)}
                    </td>
                    <td className="font-mono text-xs text-slate-600">
                      {h.exam_schedule_id.slice(0, 10)}…
                    </td>
                    <td className="text-xs text-slate-600">v{h.source_version}</td>
                    <td>
                      <StatusBadge tone="emerald">{h.status}</StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ResultCard>

      {/* Moderation / Re-evaluation & Remarks Panels */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ResultCard className="p-5">
          <h3 className="mb-1 text-base font-bold text-[#0f1e3c]">
            Moderation & Re-evaluation Proposals
          </h3>
          <p className="mb-4 text-xs text-slate-600">
            Propose grace marks, scaling, status override, or withhold for the selected batch.
          </p>
          <form onSubmit={handleProposeModeration} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="mod-scope" className="mb-1 block text-xs font-semibold text-slate-600">
                  Scope
                </label>
                <select
                  id="mod-scope"
                  className="res-select"
                  value={modScope}
                  onChange={(e) => setModScope(e.target.value as typeof modScope)}
                >
                  <option value="student">Student</option>
                  <option value="subject">Subject</option>
                  <option value="class">Class</option>
                </select>
              </div>
              <div>
                <label htmlFor="mod-type" className="mb-1 block text-xs font-semibold text-slate-600">
                  Proposal Type
                </label>
                <select
                  id="mod-type"
                  className="res-select"
                  value={modType}
                  onChange={(e) => setModType(e.target.value as typeof modType)}
                >
                  <option value="grace_marks">Grace Marks</option>
                  <option value="scaling">Scaling</option>
                  <option value="status_override">Status Override</option>
                  <option value="remark_override">Remark Override</option>
                  <option value="withhold">Withhold Result</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="mod-student" className="mb-1 block text-xs font-semibold text-slate-600">
                  Student (optional for class)
                </label>
                <select
                  id="mod-student"
                  className="res-select"
                  value={modStudentId}
                  onChange={(e) => setModStudentId(e.target.value)}
                >
                  <option value="">All / Not scoped</option>
                  {directory.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mod-subject" className="mb-1 block text-xs font-semibold text-slate-600">
                  Subject (optional)
                </label>
                <select
                  id="mod-subject"
                  className="res-select"
                  value={modSubjectId}
                  onChange={(e) => setModSubjectId(e.target.value)}
                >
                  <option value="">All / Not scoped</option>
                  {directory.subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {(modType === "grace_marks" || modType === "scaling") && (
              <div>
                <label htmlFor="mod-delta" className="mb-1 block text-xs font-semibold text-slate-600">
                  Marks Delta (-100 to +100)
                </label>
                <input
                  id="mod-delta"
                  type="number"
                  className="res-input"
                  value={modDelta}
                  onChange={(e) => setModDelta(e.target.value)}
                />
              </div>
            )}
            {(modType === "remark_override" || modType === "status_override") && (
              <div>
                <label htmlFor="mod-val" className="mb-1 block text-xs font-semibold text-slate-600">
                  Proposed Override Value
                </label>
                <input
                  id="mod-val"
                  className="res-input"
                  placeholder="e.g. pass / Promoted on review"
                  value={modValue}
                  onChange={(e) => setModValue(e.target.value)}
                />
              </div>
            )}
            <div>
              <label htmlFor="mod-reason" className="mb-1 block text-xs font-semibold text-slate-600">
                Justification Reason
              </label>
              <input
                id="mod-reason"
                className="res-input"
                placeholder="Document academic committee / re-evaluation basis"
                value={modReason}
                onChange={(e) => setModReason(e.target.value)}
              />
            </div>
            <button
              type="submit"
              disabled={!selectedBatch || busyKey !== null}
              className="res-btn-primary"
            >
              Submit Moderation Proposal
            </button>
          </form>

          {batchModerations.length > 0 ? (
            <div className="mt-5 space-y-2 border-t border-slate-100 pt-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Moderation Queue ({batchModerations.length})
              </h4>
              {batchModerations.slice(0, 6).map((m) => (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#0f1e3c]">
                      {m.proposal_type.replace(/_/g, " ")} ({m.scope})
                      {m.proposed_delta != null ? ` · Δ${m.proposed_delta}` : ""}
                    </div>
                    <div className="text-slate-600">
                      {m.student_id ? `${studentMap.get(m.student_id)?.full_name ?? m.student_id.slice(0, 8)} — ` : ""}
                      {m.reason}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge
                      tone={
                        m.status === "approved"
                          ? "emerald"
                          : m.status === "rejected"
                            ? "rose"
                            : "amber"
                      }
                    >
                      {m.status}
                    </StatusBadge>
                    {m.status === "pending" && directory.canApprovePublish ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDecideModeration(m.id, "approved")}
                          className="res-btn-primary !px-2 !py-1 text-[11px]"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecideModeration(m.id, "rejected")}
                          className="res-btn-ghost !px-2 !py-1 text-[11px] text-rose-700"
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </ResultCard>

        <ResultCard className="p-5">
          <h3 className="mb-1 text-base font-bold text-[#0f1e3c]">
            Class Teacher & Principal Remarks
          </h3>
          <p className="mb-4 text-xs text-slate-600">
            Attach personalized remarks to a student&apos;s report card before the batch is locked
            for publication.
          </p>
          <form onSubmit={handleSaveRemarks} className="space-y-3">
            <div>
              <label htmlFor="rem-student" className="mb-1 block text-xs font-semibold text-slate-600">
                Student
              </label>
              <select
                id="rem-student"
                className="res-select"
                value={remarkStudentId}
                onChange={(e) => setRemarkStudentId(e.target.value)}
              >
                <option value="">Select student...</option>
                {directory.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                    {s.roll_number ? ` (Roll ${s.roll_number})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rem-teacher" className="mb-1 block text-xs font-semibold text-slate-600">
                Class Teacher Remarks
              </label>
              <textarea
                id="rem-teacher"
                rows={3}
                className="res-textarea"
                placeholder="Consistent academic effort and active classroom participation."
                value={teacherRemark}
                onChange={(e) => setTeacherRemark(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="rem-principal" className="mb-1 block text-xs font-semibold text-slate-600">
                Principal Remarks
              </label>
              <textarea
                id="rem-principal"
                rows={2}
                disabled={!directory.canApprovePublish}
                className="res-textarea"
                placeholder={
                  directory.canApprovePublish
                    ? "Promoted to next grade. Keep up the exemplary standard."
                    : "Principal role required to edit principal remarks"
                }
                value={principalRemark}
                onChange={(e) => setPrincipalRemark(e.target.value)}
              />
            </div>
            <button
              type="submit"
              disabled={!selectedBatch || !remarkStudentId || busyKey !== null}
              className="res-btn-primary"
            >
              Save Report Card Remarks
            </button>
          </form>
        </ResultCard>
      </div>

      {/* Create Batch Modal */}
      <ModalDialog
        open={createOpen}
        title="Create Result Processing Batch"
        subtitle="Bind a class section to an approved grading policy and verified M9 handoffs."
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreateBatch} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="cb-session" className="mb-1 block text-xs font-semibold text-slate-600">
                Academic Session
              </label>
              <select
                id="cb-session"
                className="res-select"
                value={newSessionId}
                onChange={(e) => setNewSessionId(e.target.value)}
              >
                {directory.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cb-term" className="mb-1 block text-xs font-semibold text-slate-600">
                Exam Term
              </label>
              <select
                id="cb-term"
                className="res-select"
                value={newTermId}
                onChange={(e) => setNewTermId(e.target.value)}
              >
                {directory.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.term_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cb-section" className="mb-1 block text-xs font-semibold text-slate-600">
                Class & Section
              </label>
              <select
                id="cb-section"
                className="res-select"
                value={newSectionId}
                onChange={(e) => setNewSectionId(e.target.value)}
              >
                {directory.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.display_label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cb-policy" className="mb-1 block text-xs font-semibold text-slate-600">
                Result Policy Version
              </label>
              <select
                id="cb-policy"
                className="res-select"
                value={newPolicyId}
                onChange={(e) => setNewPolicyId(e.target.value)}
              >
                {policies.length === 0 ? <option value="">No policies found</option> : null}
                {policies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (v{p.version_number} · {p.approval_status})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {handoffs.length > 0 ? (
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">
                Source M9 Handoffs (optional selection)
              </span>
              <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2.5">
                {handoffs.map((h) => {
                  const checked = selectedHandoffIds.includes(h.id);
                  return (
                    <label key={h.id} className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedHandoffIds((prev) => [...prev, h.id]);
                          } else {
                            setSelectedHandoffIds((prev) => prev.filter((id) => id !== h.id));
                          }
                        }}
                      />
                      <span className="font-mono">{h.id.slice(0, 10)}…</span>
                      <span>({h.status})</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="res-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={busyKey !== null} className="res-btn-primary">
              Create Batch
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Reject / Amend Modal */}
      <ModalDialog
        open={actionModal !== null}
        title={
          actionModal?.mode === "reject"
            ? "Reject Result Batch"
            : "Create Post-Publication Amendment Batch"
        }
        subtitle={
          actionModal?.mode === "reject"
            ? "Return the batch to the exam office for recalculation or marks review."
            : "Creates a new amendment lineage version without mutating published report cards."
        }
        onClose={() => {
          setActionModal(null);
          setActionReason("");
        }}
      >
        <form onSubmit={handleConfirmModalAction} className="space-y-4">
          <div>
            <label htmlFor="act-reason" className="mb-1 block text-xs font-semibold text-slate-600">
              Mandatory Reason
            </label>
            <textarea
              id="act-reason"
              rows={3}
              className="res-textarea"
              placeholder="Explain the audit reason for this action..."
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setActionModal(null);
                setActionReason("");
              }}
              className="res-btn-ghost"
            >
              Cancel
            </button>
            <button type="submit" disabled={busyKey !== null} className="res-btn-primary">
              Confirm
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

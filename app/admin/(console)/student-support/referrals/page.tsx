"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  deriveM34Capabilities,
  formatDateTime,
  formatLabel,
  generateIdempotencyKey,
  m34SupportApi,
  M34ApiError,
  REFERRAL_STATUSES,
  REFERRAL_TARGET_ROLES,
  shortId,
  type MyDuty,
  type ReferralStatus,
  type ReferralTargetRole,
  type SupportReferral,
  type SupportTask,
} from "../_lib/api";
import {
  DutyChipBar,
  EmptyState,
  ErrorBanner,
  GlassCard,
  NoticeBanner,
  StatusBadge,
  SupportHero,
} from "../_components/SupportUI";

export default function SupportReferralsPage() {
  const [duties, setDuties] = useState<MyDuty[]>([]);
  const [referrals, setReferrals] = useState<SupportReferral[]>([]);
  const [tasks, setTasks] = useState<SupportTask[]>([]);
  const [statusFilter, setStatusFilter] = useState<ReferralStatus | "">("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New referral form
  const [studentId, setStudentId] = useState("");
  const [toRole, setToRole] = useState<ReferralTargetRole>("special_educator");
  const [urgency, setUrgency] = useState<"routine" | "urgent">("routine");
  const [reason, setReason] = useState("");
  const [idemKey, setIdemKey] = useState(() => generateIdempotencyKey("sup-ref"));

  // Per-referral action inputs
  const [assignMap, setAssignMap] = useState<Record<string, string>>({});
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});

  // New task form
  const [taskRefId, setTaskRefId] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskAssignee, setTaskAssignee] = useState("");
  const [taskDue, setTaskDue] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myDuties, refs, tks] = await Promise.all([
        m34SupportApi.myDuties(),
        m34SupportApi.listReferrals({ status: statusFilter || undefined, limit: 100 }),
        m34SupportApi.listTasks(),
      ]);
      setDuties(myDuties);
      setReferrals(refs);
      setTasks(tks);
    } catch (e) {
      setError(e instanceof M34ApiError ? e.message : "Failed to load referrals and tasks.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const caps = deriveM34Capabilities(duties);

  async function handleCreateReferral(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.createReferral({
        student_id: studentId.trim(),
        to_role: toRole,
        reason: reason.trim(),
        urgency,
        idempotency_key: idemKey,
      });
      setNotice("Referral submitted. A support referral grants no access to safeguarding cases or M22 records.");
      setStudentId("");
      setReason("");
      setIdemKey(generateIdempotencyKey("sup-ref"));
      await load();
    } catch (err) {
      setError(err instanceof M34ApiError ? err.message : "Referral submission failed.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(id: string, accept: boolean) {
    const note = (noteMap[id] || "").trim();
    const assignTo = (assignMap[id] || "").trim();
    if (!accept && note.length < 3) {
      setError("A rejection note of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.decideReferral(id, {
        accept,
        assign_to: assignTo || undefined,
        note: note || undefined,
      });
      setNotice(accept ? "Referral accepted and assignee added to student support team." : "Referral rejected.");
      await load();
    } catch (err) {
      setError(
        err instanceof M34ApiError && err.status === 403
          ? "Not permitted. A referrer cannot decide their own referral."
          : err instanceof M34ApiError
            ? err.message
            : "Decision failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function complete(id: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.completeReferral(id, {
        handover_note: (noteMap[id] || "").trim() || undefined,
      });
      setNotice("Referral completed and open referral tasks cancelled.");
      await load();
    } catch (err) {
      setError(err instanceof M34ApiError ? err.message : "Completion failed.");
    } finally {
      setBusy(false);
    }
  }

  async function withdrawRef(id: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.withdrawReferral(id);
      setNotice("Referral withdrawn.");
      await load();
    } catch (err) {
      setError(err instanceof M34ApiError ? err.message : "Withdrawal failed.");
    } finally {
      setBusy(false);
    }
  }

  async function createTask(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await m34SupportApi.saveTask({
        referral_id: taskRefId.trim(),
        title: taskTitle.trim(),
        assigned_to: taskAssignee.trim(),
        due_on: taskDue || undefined,
      });
      setNotice("Follow-up task created.");
      setTaskTitle("");
      setTaskAssignee("");
      setTaskDue("");
      await load();
    } catch (err) {
      setError(err instanceof M34ApiError ? err.message : "Unable to create task.");
    } finally {
      setBusy(false);
    }
  }

  async function updateTask(id: string, status: "done" | "cancelled") {
    setBusy(true);
    setError(null);
    try {
      await m34SupportApi.saveTask({ id, status });
      setNotice(`Task marked ${status}.`);
      await load();
    } catch (err) {
      setError(err instanceof M34ApiError ? err.message : "Task update failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sup-stack">
      <SupportHero
        title="Referrals, Collaboration & Follow-Up Tasks"
        subtitle="Submit referrals to special educators, counsellors, or coordinators with idempotency protection and separation of duties (referrers cannot decide their own referrals)."
      />

      <DutyChipBar duties={duties} />
      <ErrorBanner message={error} />
      <NoticeBanner message={notice} />

      <div className="sup-banner sup-banner-info">
        <strong>Strict Isolation Notice:</strong> Accepting a support referral adds the assignee to the student&apos;s support team only. A referral grants zero access to safeguarding cases or M22 records.
      </div>

      <GlassCard title="Submit Support Referral" subtitle={`Idempotency Key: ${idemKey}`}>
        <form onSubmit={(e) => void handleCreateReferral(e)} className="sup-stack">
          <div className="sup-form-grid">
            <div className="sup-field">
              <label className="sup-label">Student UUID *</label>
              <input required className="sup-input" value={studentId} onChange={(e) => setStudentId(e.target.value)} placeholder="Student UUID" />
            </div>
            <div className="sup-field">
              <label className="sup-label">Target Support Role</label>
              <select className="sup-select" value={toRole} onChange={(e) => setToRole(e.target.value as ReferralTargetRole)}>
                {REFERRAL_TARGET_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {formatLabel(r)}
                  </option>
                ))}
              </select>
            </div>
            <div className="sup-field">
              <label className="sup-label">Urgency</label>
              <select className="sup-select" value={urgency} onChange={(e) => setUrgency(e.target.value as "routine" | "urgent")}>
                <option value="routine">Routine</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>
          <div className="sup-field">
            <label className="sup-label">Referral Reason (min 3 characters) *</label>
            <textarea required className="sup-textarea" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={800} />
          </div>
          <div className="sup-row-actions">
            <button type="submit" className="sup-btn sup-btn-primary" disabled={busy}>
              Submit Referral
            </button>
          </div>
        </form>
      </GlassCard>

      <GlassCard
        title="Visible Referrals"
        subtitle="Visible only to the referrer, the assignee, matching role duty holders, and coordinators."
        actions={
          <select
            className="sup-select"
            style={{ width: "160px" }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ReferralStatus | "")}
          >
            <option value="">All Statuses</option>
            {REFERRAL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {formatLabel(s)}
              </option>
            ))}
          </select>
        }
      >
        {loading ? (
          <EmptyState message="Loading referrals…" />
        ) : referrals.length === 0 ? (
          <EmptyState message="No referrals match the current filter." />
        ) : (
          <div className="sup-table-wrap">
            <table className="sup-table">
              <thead>
                <tr>
                  <th>Student &amp; Reason</th>
                  <th>Target Role</th>
                  <th>Urgency</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {referrals.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{r.student_name || shortId(r.student_id)}</div>
                      <div style={{ fontSize: "0.78rem", color: "#52627a" }}>{r.reason}</div>
                      {r.handover_note ? (
                        <div style={{ fontSize: "0.75rem", color: "#166534", marginTop: "0.2rem" }}>
                          Handover: {r.handover_note}
                        </div>
                      ) : null}
                    </td>
                    <td>{formatLabel(r.to_role)}</td>
                    <td>
                      <StatusBadge status={r.urgency} />
                    </td>
                    <td>
                      <StatusBadge status={r.status} />
                    </td>
                    <td>
                      <div className="sup-stack" style={{ gap: "0.35rem" }}>
                        {r.status === "submitted" || r.status === "accepted" ? (
                          <input
                            className="sup-input"
                            style={{ width: "180px" }}
                            placeholder={r.status === "submitted" ? "Decision note…" : "Handover note…"}
                            value={noteMap[r.id] || ""}
                            onChange={(e) => setNoteMap((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          />
                        ) : null}
                        {r.status === "submitted" && caps.canAssignReferrals ? (
                          <input
                            className="sup-input"
                            style={{ width: "180px" }}
                            placeholder="Assign Staff UUID (optional)"
                            value={assignMap[r.id] || ""}
                            onChange={(e) => setAssignMap((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          />
                        ) : null}
                        <div className="sup-row-actions">
                          {r.status === "submitted" ? (
                            <>
                              <button type="button" className="sup-btn sup-btn-primary sup-btn-sm" disabled={busy} onClick={() => void decide(r.id, true)}>
                                Accept
                              </button>
                              <button type="button" className="sup-btn sup-btn-danger sup-btn-sm" disabled={busy} onClick={() => void decide(r.id, false)}>
                                Reject
                              </button>
                              <button type="button" className="sup-btn sup-btn-outline sup-btn-sm" disabled={busy} onClick={() => void withdrawRef(r.id)}>
                                Withdraw
                              </button>
                            </>
                          ) : null}
                          {r.status === "accepted" ? (
                            <button type="button" className="sup-btn sup-btn-gold sup-btn-sm" disabled={busy} onClick={() => void complete(r.id)}>
                              Complete
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <div className="sup-grid-2">
        <GlassCard title="Open Follow-Up Tasks">
          {tasks.length === 0 ? (
            <EmptyState message="No open follow-up tasks." />
          ) : (
            <div className="sup-table-wrap">
              <table className="sup-table">
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Due</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{t.title}</div>
                        <div style={{ fontSize: "0.74rem", color: "#52627a" }}>
                          Created {formatDateTime(t.created_at)}
                        </div>
                      </td>
                      <td className="sup-tabular">{t.due_on || "—"}</td>
                      <td>
                        <div className="sup-row-actions">
                          <button type="button" className="sup-btn sup-btn-primary sup-btn-sm" disabled={busy} onClick={() => void updateTask(t.id, "done")}>
                            Done
                          </button>
                          <button type="button" className="sup-btn sup-btn-outline sup-btn-sm" disabled={busy} onClick={() => void updateTask(t.id, "cancelled")}>
                            Cancel
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>

        <GlassCard title="Create Referral Follow-Up Task">
          <form onSubmit={(e) => void createTask(e)} className="sup-stack">
            <div className="sup-field">
              <label className="sup-label">Referral UUID *</label>
              <input required className="sup-input" value={taskRefId} onChange={(e) => setTaskRefId(e.target.value)} placeholder="Accepted referral UUID" />
            </div>
            <div className="sup-field">
              <label className="sup-label">Task Title *</label>
              <input required className="sup-input" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="Follow-up action" />
            </div>
            <div className="sup-form-grid">
              <div className="sup-field">
                <label className="sup-label">Assign To Staff UUID *</label>
                <input required className="sup-input" value={taskAssignee} onChange={(e) => setTaskAssignee(e.target.value)} placeholder="Staff UUID" />
              </div>
              <div className="sup-field">
                <label className="sup-label">Due Date</label>
                <input type="date" className="sup-input" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} />
              </div>
            </div>
            <button type="submit" className="sup-btn sup-btn-primary sup-btn-sm" disabled={busy}>
              Create Task
            </button>
          </form>
        </GlassCard>
      </div>
    </div>
  );
}

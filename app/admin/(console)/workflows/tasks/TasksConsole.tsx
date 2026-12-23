"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  workflowApi,
  formatWorkflowError,
  formatIstDateTime,
  shortId,
  WorkflowApiError,
  type WorkflowTask,
  type TaskStatus,
  type TaskPriority,
  type StaffRole,
} from "../_lib/api";
import {
  WfAlert,
  WfBadge,
  WfEmptyState,
  WfLoadingBlock,
  WfModal,
  WfPageHeader,
  WfPanel,
  statusTone,
} from "../_components/WorkflowUI";

const ROLES: StaffRole[] = ["principal", "admin_staff", "accountant", "teacher", "trustee"];

export default function TasksConsole() {
  const [scope, setScope] = useState<"mine" | "all">("all");
  const [statusFilter, setStatusFilter] = useState<"" | TaskStatus>("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [tasks, setTasks] = useState<WorkflowTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Action modal (complete / cancel)
  const [actionModal, setActionModal] = useState<{ task: WorkflowTask; action: "complete" | "cancel" } | null>(null);
  const [actionNote, setActionNote] = useState("");

  // Reassign modal
  const [reassignTarget, setReassignTarget] = useState<WorkflowTask | null>(null);
  const [reassignUserId, setReassignUserId] = useState("");
  const [reassignRole, setReassignRole] = useState<"" | StaffRole>("");
  const [reassignReason, setReassignReason] = useState("");

  // Create standalone task modal
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newRole, setNewRole] = useState<StaffRole>("admin_staff");
  const [newUserId, setNewUserId] = useState("");
  const [newPriority, setNewPriority] = useState<TaskPriority>("normal");
  const [newDueMin, setNewDueMin] = useState(1440);
  const [newCampusId, setNewCampusId] = useState("");

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await workflowApi.listTasks({
        scope,
        status: statusFilter || undefined,
        overdue: overdueOnly ? "true" : undefined,
      });
      setTasks(Array.isArray(list) ? list : []);
    } catch (e) {
      if (e instanceof WorkflowApiError && e.status === 403 && scope === "all") {
        setScope("mine");
      } else {
        setError(formatWorkflowError(e));
      }
    } finally {
      setLoading(false);
    }
  }, [scope, statusFilter, overdueOnly]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadTasks();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadTasks]);

  async function handleStart(task: WorkflowTask) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await workflowApi.updateTask(task.id, { action: "start" });
      setNotice(`Started & claimed task "${task.title}".`);
      await loadTasks();
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmAction() {
    if (!actionModal) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await workflowApi.updateTask(actionModal.task.id, {
        action: actionModal.action,
        note: actionNote.trim() || null,
      });
      setNotice(
        actionModal.action === "complete"
          ? `Task "${updated.title}" completed${updated.run_id ? " and linked workflow run resumed" : ""}.`
          : `Task "${updated.title}" cancelled.`,
      );
      setActionModal(null);
      setActionNote("");
      await loadTasks();
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleReassign() {
    if (!reassignTarget) return;
    if (!reassignUserId.trim() && !reassignRole) {
      setError("Provide either a staff user UUID or a role.");
      return;
    }
    if (reassignReason.trim().length < 3) {
      setError("A reassignment reason of at least 3 characters is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await workflowApi.reassignTask(reassignTarget.id, {
        user_id: reassignUserId.trim() || null,
        role: reassignUserId.trim() ? null : reassignRole || null,
        reason: reassignReason.trim(),
      });
      setNotice(`Task "${reassignTarget.title}" reassigned.`);
      setReassignTarget(null);
      setReassignUserId("");
      setReassignRole("");
      setReassignReason("");
      await loadTasks();
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTask() {
    if (newTitle.trim().length < 3) {
      setError("Task title must be at least 3 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await workflowApi.createTask({
        title: newTitle.trim(),
        description: newDesc.trim() || undefined,
        assignee_user_id: newUserId.trim() || undefined,
        assignee_role: newUserId.trim() ? undefined : newRole,
        campus_id: newCampusId.trim() || undefined,
        priority: newPriority,
        due_minutes: newDueMin,
      });
      setNotice(`Created task "${created.title}".`);
      setShowCreate(false);
      setNewTitle("");
      setNewDesc("");
      setNewUserId("");
      setNewCampusId("");
      await loadTasks();
    } catch (e) {
      setError(formatWorkflowError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <WfPageHeader
        kicker="Module 29 · Operational Task & SLA Queue"
        title="Task Inbox"
        description="Track workflow-generated and standalone operational tasks, monitor SLA states (ok, at risk, breached), claim/start open items, complete tasks to resume paused runs, or reassign workload."
        actions={
          <>
            <button type="button" className="wf-btn wf-btn-gold" onClick={() => setShowCreate(true)}>
              + New Task
            </button>
            <button type="button" className="wf-btn wf-btn-ghost-dark" onClick={() => void loadTasks()}>
              Refresh
            </button>
          </>
        }
      />

      {error ? (
        <WfAlert tone="danger" title="Task action failed">
          {error}
        </WfAlert>
      ) : null}
      {notice ? (
        <WfAlert tone="ok" title="Updated">
          {notice}
        </WfAlert>
      ) : null}

      <div className="wf-toolbar">
        <div className="wf-tabs">
          <button type="button" className="wf-tab" data-active={scope === "mine"} onClick={() => setScope("mine")}>
            My Tasks
          </button>
          <button type="button" className="wf-tab" data-active={scope === "all"} onClick={() => setScope("all")}>
            All Visible Tasks
          </button>
        </div>
        <select
          className="wf-select"
          style={{ width: "160px" }}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as "" | TaskStatus)}
          aria-label="Filter task status"
        >
          <option value="">All statuses</option>
          <option value="open">Open</option>
          <option value="in_progress">In Progress</option>
          <option value="done">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.82rem", fontWeight: 600 }}>
          <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />
          Overdue only
        </label>
      </div>

      {loading ? (
        <WfLoadingBlock />
      ) : (
        <WfPanel title={`Tasks (${tasks.length})`} subtitle="Completing a workflow-linked task automatically resumes its waiting workflow run.">
          {tasks.length === 0 ? (
            <WfEmptyState title="No matching tasks" description="All tasks for this filter are clear." />
          ) : (
            <div className="wf-table-wrap">
              <table className="wf-table">
                <thead>
                  <tr>
                    <th>Task & Context</th>
                    <th>Assignee</th>
                    <th>Priority</th>
                    <th>Status & SLA</th>
                    <th className="wf-tabular">Due (IST)</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((t) => {
                    const isOpen = t.status === "open" || t.status === "in_progress";
                    return (
                      <tr key={t.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--wf-navy)" }}>{t.title}</div>
                          {t.description ? (
                            <div style={{ fontSize: "0.78rem", color: "var(--wf-ink-2)", marginTop: "0.15rem" }}>
                              {t.description}
                            </div>
                          ) : null}
                          <div style={{ fontSize: "0.73rem", color: "var(--wf-muted)", marginTop: "0.2rem" }}>
                            {t.run_id ? (
                              <>
                                Workflow Run:{" "}
                                <Link href={`/admin/workflows/executions?runId=${encodeURIComponent(t.run_id)}`} className="wf-mono">
                                  {shortId(t.run_id)}
                                </Link>
                              </>
                            ) : (
                              "Standalone task"
                            )}
                            {t.completion_note ? ` · Note: "${t.completion_note}"` : ""}
                          </div>
                        </td>
                        <td style={{ fontSize: "0.78rem" }}>
                          {t.assignee_user_id ? <span className="wf-mono">{shortId(t.assignee_user_id)}</span> : null}
                          {t.assignee_role ? (
                            <div>
                              <WfBadge tone="neutral">{t.assignee_role}</WfBadge>
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <WfBadge tone={statusTone(t.priority)}>{t.priority}</WfBadge>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                            <WfBadge tone={statusTone(t.status)}>{t.status.replace("_", " ")}</WfBadge>
                            {t.sla_state ? <WfBadge tone={statusTone(t.sla_state)}>SLA: {t.sla_state.replace("_", " ")}</WfBadge> : null}
                            {t.overdue ? <WfBadge tone="danger">Overdue</WfBadge> : null}
                            {(t.escalation_level ?? 0) > 0 ? <WfBadge tone="warn">Escalated L{t.escalation_level}</WfBadge> : null}
                          </div>
                        </td>
                        <td className="wf-tabular" style={{ whiteSpace: "nowrap", fontSize: "0.78rem" }}>
                          {formatIstDateTime(t.due_at)}
                        </td>
                        <td>
                          {isOpen ? (
                            <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                              {t.status === "open" ? (
                                <button
                                  type="button"
                                  className="wf-btn wf-btn-outline wf-btn-sm"
                                  disabled={busy}
                                  onClick={() => void handleStart(t)}
                                >
                                  Start / Claim
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="wf-btn wf-btn-ok wf-btn-sm"
                                disabled={busy}
                                onClick={() => {
                                  setActionModal({ task: t, action: "complete" });
                                  setActionNote("");
                                }}
                              >
                                Complete
                              </button>
                              <button
                                type="button"
                                className="wf-btn wf-btn-outline wf-btn-sm"
                                disabled={busy}
                                onClick={() => setReassignTarget(t)}
                              >
                                Reassign
                              </button>
                              <button
                                type="button"
                                className="wf-btn wf-btn-danger wf-btn-sm"
                                disabled={busy}
                                onClick={() => {
                                  setActionModal({ task: t, action: "cancel" });
                                  setActionNote("");
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <span style={{ fontSize: "0.74rem", color: "var(--wf-muted)" }}>Closed</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </WfPanel>
      )}

      {/* Complete / Cancel Modal */}
      <WfModal
        open={Boolean(actionModal)}
        title={actionModal?.action === "complete" ? "Complete Task" : "Cancel Task (Admin Only)"}
        onClose={() => setActionModal(null)}
        footer={
          <>
            <button type="button" className="wf-btn wf-btn-outline" onClick={() => setActionModal(null)}>
              Close
            </button>
            <button
              type="button"
              className={actionModal?.action === "complete" ? "wf-btn wf-btn-ok" : "wf-btn wf-btn-danger"}
              disabled={busy}
              onClick={() => void handleConfirmAction()}
            >
              Confirm {actionModal?.action}
            </button>
          </>
        }
      >
        <p style={{ marginTop: 0, fontSize: "0.84rem" }}>
          <strong>{actionModal?.task.title}</strong>
        </p>
        <div className="wf-field">
          <label className="wf-label" htmlFor="wf-t-note">
            Completion / Cancellation Note (optional)
          </label>
          <textarea
            id="wf-t-note"
            className="wf-textarea"
            value={actionNote}
            onChange={(e) => setActionNote(e.target.value)}
          />
        </div>
      </WfModal>

      {/* Reassign Modal */}
      <WfModal
        open={Boolean(reassignTarget)}
        title={`Reassign Task · ${reassignTarget?.title ?? ""}`}
        onClose={() => setReassignTarget(null)}
        footer={
          <>
            <button type="button" className="wf-btn wf-btn-outline" onClick={() => setReassignTarget(null)}>
              Cancel
            </button>
            <button type="button" className="wf-btn wf-btn-primary" disabled={busy} onClick={() => void handleReassign()}>
              Reassign
            </button>
          </>
        }
      >
        <div className="wf-form-grid">
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-re-uid">
              Staff User UUID (takes precedence if filled)
            </label>
            <input
              id="wf-re-uid"
              className="wf-input wf-mono"
              value={reassignUserId}
              onChange={(e) => setReassignUserId(e.target.value)}
              placeholder="Optional staff UUID"
            />
          </div>
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-re-role">
              Or Reassign to Role
            </label>
            <select
              id="wf-re-role"
              className="wf-select"
              value={reassignRole}
              onChange={(e) => setReassignRole(e.target.value as "" | StaffRole)}
            >
              <option value="">— Select role —</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-re-reason">
              Reason (mandatory, min 3 characters)
            </label>
            <input
              id="wf-re-reason"
              className="wf-input"
              value={reassignReason}
              onChange={(e) => setReassignReason(e.target.value)}
            />
          </div>
        </div>
      </WfModal>

      {/* Create Task Modal */}
      <WfModal
        open={showCreate}
        title="Create Standalone Operational Task"
        onClose={() => setShowCreate(false)}
        footer={
          <>
            <button type="button" className="wf-btn wf-btn-outline" onClick={() => setShowCreate(false)}>
              Cancel
            </button>
            <button type="button" className="wf-btn wf-btn-primary" disabled={busy} onClick={() => void handleCreateTask()}>
              Create Task
            </button>
          </>
        }
      >
        <div className="wf-form-grid">
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-nt-title">
              Title *
            </label>
            <input id="wf-nt-title" className="wf-input" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
          </div>
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-nt-desc">
              Description
            </label>
            <textarea id="wf-nt-desc" className="wf-textarea" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
          </div>
          <div className="wf-field">
            <label className="wf-label" htmlFor="wf-nt-role">
              Assignee Role
            </label>
            <select
              id="wf-nt-role"
              className="wf-select"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as StaffRole)}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="wf-field">
            <label className="wf-label" htmlFor="wf-nt-prio">
              Priority
            </label>
            <select
              id="wf-nt-prio"
              className="wf-select"
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
            >
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
          <div className="wf-field">
            <label className="wf-label" htmlFor="wf-nt-uid">
              Specific User UUID (optional)
            </label>
            <input id="wf-nt-uid" className="wf-input wf-mono" value={newUserId} onChange={(e) => setNewUserId(e.target.value)} />
          </div>
          <div className="wf-field">
            <label className="wf-label" htmlFor="wf-nt-due">
              Due Minutes
            </label>
            <input
              id="wf-nt-due"
              type="number"
              min={5}
              max={525600}
              className="wf-input wf-tabular"
              value={newDueMin}
              onChange={(e) => setNewDueMin(Number(e.target.value))}
            />
          </div>
          <div className="wf-field wf-field-full">
            <label className="wf-label" htmlFor="wf-nt-camp">
              Campus UUID (required for campus-scoped admins)
            </label>
            <input id="wf-nt-camp" className="wf-input wf-mono" value={newCampusId} onChange={(e) => setNewCampusId(e.target.value)} />
          </div>
        </div>
      </WfModal>
    </div>
  );
}

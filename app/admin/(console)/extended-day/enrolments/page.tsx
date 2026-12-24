"use client";

import { useCallback, useEffect, useState } from "react";
import { extApi, formatLabel, makeIdempotencyKey, type ExtEnrolment, type ExtProgramme } from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ExtDayUI";

export default function EnrolmentsPage() {
  const [rows, setRows] = useState<ExtEnrolment[]>([]);
  const [programmes, setProgrammes] = useState<ExtProgramme[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [progFilter, setProgFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [newProgId, setNewProgId] = useState("");
  const [newStudentId, setNewStudentId] = useState("");
  const [autoApprove, setAutoApprove] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [transferId, setTransferId] = useState<string | null>(null);
  const [transferTarget, setTransferTarget] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [enrs, progs] = await Promise.all([
        extApi.listEnrolments({
          programme_id: progFilter || undefined,
          status: statusFilter || undefined,
        }),
        extApi.listProgrammes(),
      ]);
      setRows(enrs);
      setProgrammes(progs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load enrolments");
    } finally {
      setLoading(false);
    }
  }, [progFilter, statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleEnrol(e: React.FormEvent) {
    e.preventDefault();
    if (!newProgId || !newStudentId.trim()) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const created = await extApi.enrol({
        programme_id: newProgId,
        student_id: newStudentId.trim(),
        auto_approve: autoApprove,
        idempotency_key: makeIdempotencyKey("enrol"),
      });
      setNotice(`Enrolment recorded with status: ${formatLabel(created.status)}.`);
      setNewStudentId("");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enrolment failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecide(id: string, approve: boolean) {
    setError(null);
    setNotice(null);
    try {
      const res = await extApi.decideEnrolment(id, approve, approve ? "Approved by coordinator" : "Declined by coordinator");
      setNotice(`Enrolment updated to ${formatLabel(res.status)}.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Decision failed");
    }
  }

  async function handleCancel(id: string) {
    const reason = window.prompt("Reason for cancelling/withdrawing this enrolment:");
    if (!reason || reason.trim().length < 2) return;
    setError(null);
    setNotice(null);
    try {
      await extApi.cancelEnrolment(id, "withdrawn", reason.trim());
      setNotice("Enrolment withdrawn. Seat freed for waitlist promotion.");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Withdrawal failed");
    }
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!transferId || !transferTarget) return;
    setError(null);
    setNotice(null);
    try {
      await extApi.transferEnrolment(transferId, transferTarget, "Coordinator transfer");
      setNotice("Student transferred to target programme.");
      setTransferId(null);
      setTransferTarget("");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transfer failed");
    }
  }

  return (
    <div>
      <PageHero
        title="Enrolments & Approval Queue"
        subtitle="Concurrency-safe student enrolments with automatic capacity locking, overlap protection, guardian approval workflow, programme transfers, and withdrawals."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard title="Enrol Student (Staff Action)">
        <form onSubmit={handleEnrol} className="ext-form-grid" style={{ alignItems: "end" }}>
          <div className="ext-field">
            <label htmlFor="enr-prog">Published Programme</label>
            <select id="enr-prog" className="ext-select" value={newProgId} onChange={(e) => setNewProgId(e.target.value)} required>
              <option value="">Select programme…</option>
              {programmes.filter((p) => p.status === "published").map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.title} ({p.active_enrolments}/{p.capacity})
                </option>
              ))}
            </select>
          </div>
          <div className="ext-field">
            <label htmlFor="enr-stu">Student UUID</label>
            <input id="enr-stu" className="ext-input" value={newStudentId} onChange={(e) => setNewStudentId(e.target.value)} required placeholder="Student UUID" />
          </div>
          <div className="ext-field">
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 8 }}>
              <input type="checkbox" checked={autoApprove} onChange={(e) => setAutoApprove(e.target.checked)} />
              Auto-approve if seat available
            </label>
          </div>
          <div>
            <button type="submit" className="ext-btn ext-btn-primary" disabled={submitting}>
              {submitting ? "Enrolling…" : "Enrol Student"}
            </button>
          </div>
        </form>
      </GlassCard>

      {transferId ? (
        <GlassCard
          title="Transfer Active Enrolment"
          actions={
            <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => setTransferId(null)}>
              Cancel
            </button>
          }
        >
          <form onSubmit={handleTransfer} className="ext-form-grid" style={{ alignItems: "end" }}>
            <div className="ext-field">
              <label htmlFor="tr-target">Target Published Programme</label>
              <select id="tr-target" className="ext-select" value={transferTarget} onChange={(e) => setTransferTarget(e.target.value)} required>
                <option value="">Select target programme…</option>
                {programmes.filter((p) => p.status === "published").map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.title} ({p.active_enrolments}/{p.capacity})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <button type="submit" className="ext-btn ext-btn-primary">Confirm Transfer</button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard
        title={`Enrolment Records (${rows.length})`}
        actions={
          <div className="ext-actions">
            <select className="ext-select" style={{ width: 200 }} value={progFilter} onChange={(e) => setProgFilter(e.target.value)}>
              <option value="">All Programmes</option>
              {programmes.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
            <select className="ext-select" style={{ width: 165 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="pending_approval">Pending Approval</option>
              <option value="active">Active</option>
              <option value="waitlisted">Waitlisted</option>
              <option value="transferred">Transferred</option>
              <option value="withdrawn">Withdrawn</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        }
      >
        {rows.length === 0 ? (
          <EmptyState message={loading ? "Loading enrolments…" : "No enrolment records found."} />
        ) : (
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Programme</th>
                  <th>Initiated By</th>
                  <th>Status</th>
                  <th>Waitlist #</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.student_name}</strong></td>
                    <td>{r.programme_title}</td>
                    <td>{formatLabel(r.initiated_by_role)}</td>
                    <td><StatusPill status={r.status} /></td>
                    <td className="ext-tabular">{r.waitlist_position ?? "—"}</td>
                    <td>
                      <div className="ext-actions">
                        {r.status === "pending_approval" ? (
                          <>
                            <button type="button" className="ext-btn ext-btn-primary ext-btn-sm" onClick={() => void handleDecide(r.id, true)}>
                              Approve
                            </button>
                            <button type="button" className="ext-btn ext-btn-danger ext-btn-sm" onClick={() => void handleDecide(r.id, false)}>
                              Decline
                            </button>
                          </>
                        ) : null}
                        {r.status === "active" ? (
                          <>
                            <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => setTransferId(r.id)}>
                              Transfer
                            </button>
                            <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => void handleCancel(r.id)}>
                              Withdraw
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}

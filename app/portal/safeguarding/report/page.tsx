"use client";

import React, { useState } from "react";
import "../../../admin/(console)/safeguarding/safeguarding.css";
import {
  formatDateTime,
  formatLabel,
  generateIdempotencyKey,
  m34SafeguardingApi,
  M34ApiError,
  URGENCY_LEVELS,
  type ConcernReceipt,
  type UrgencyLevel,
} from "../../../admin/(console)/student-support/_lib/api";

interface SessionReceipt {
  case_no: string;
  urgency: UrgencyLevel;
  submitted_at: string;
  replayed?: boolean;
}

export default function ConfidentialSafeguardingIntakePage() {
  const [studentId, setStudentId] = useState("");
  const [subjectUserId, setSubjectUserId] = useState("");
  const [urgency, setUrgency] = useState<UrgencyLevel>("routine");
  const [body, setBody] = useState("");
  const [idemKey, setIdemKey] = useState(() => generateIdempotencyKey("sg-concern"));
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<ConcernReceipt | null>(null);
  const [sessionReceipts, setSessionReceipts] = useState<SessionReceipt[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await m34SafeguardingApi.submitConcern({
        student_id: studentId.trim() || undefined,
        subject_user_id: subjectUserId.trim() || undefined,
        urgency,
        body: body.trim().length >= 3 ? body.trim() : undefined,
        idempotency_key: idemKey,
      });
      setReceipt(res);
      setSessionReceipts((prev) => [
        {
          case_no: res.case_no,
          urgency,
          submitted_at: new Date().toISOString(),
          replayed: res.replayed,
        },
        ...prev.filter((r) => r.case_no !== res.case_no),
      ]);
      // Clear sensitive narrative from client memory immediately after receipt
      setStudentId("");
      setSubjectUserId("");
      setBody("");
      setUrgency("routine");
      setIdemKey(generateIdempotencyKey("sg-concern"));
    } catch (err) {
      setError(err instanceof M34ApiError ? err.message : "Unable to submit confidential concern.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="sg-shell" style={{ maxWidth: "820px", margin: "0 auto", padding: "1.5rem 1rem" }}>
      <div className="sg-stack">
        <div className="sg-lock-strip">
          <div>
            <div className="sg-lock-title">Confidential Safeguarding Concern Intake</div>
            <div className="sg-lock-sub">
              Open to all active school members (staff, parents, and students). Submissions route directly to authorised safeguarding leads only.
            </div>
          </div>
        </div>

        <div className="sg-banner sg-banner-neutral">
          <strong>Confidentiality &amp; Receipt Policy:</strong> Submitting a concern returns <strong>only a restricted case-number receipt</strong>. To protect everyone involved, reporters cannot view, list, or act on their submitted case, and any person named as the subject of a concern is automatically excluded from every access path and alert.
        </div>

        {error ? (
          <div role="alert" className="sg-banner sg-banner-error">
            {error}
          </div>
        ) : null}

        {receipt ? (
          <section className="sg-panel" role="status" aria-live="polite" style={{ borderLeft: "4px solid #166534" }}>
            <div className="sg-panel-header">
              <div>
                <h2 className="sg-panel-title">Confidential Concern Received</h2>
                <p className="sg-panel-sub">
                  Record this case reference number if you need to follow up in person with a Safeguarding Lead.
                </p>
              </div>
              <span className="sg-badge sg-badge-green">Received</span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "1rem" }}>
              <div>
                <div className="sg-kpi-label">Restricted Case Reference</div>
                <div className="sg-kpi-value sg-mono" data-testid="concern-receipt-case-no">
                  {receipt.case_no}
                </div>
              </div>
              <div style={{ fontSize: "0.82rem", color: "#475569", maxWidth: "460px" }}>
                Your submission has been recorded and authorised safeguarding leads have been notified generically without case details. No further case contents are displayed to the reporter.
              </div>
            </div>
          </section>
        ) : null}

        <section className="sg-panel">
          <div className="sg-panel-header">
            <div>
              <h2 className="sg-panel-title">Submit a Safeguarding Concern</h2>
              <p className="sg-panel-sub">
                All fields below are optional — if details are not yet known, you may still submit an urgent alert and the system records &ldquo;Details are not yet known.&rdquo;
              </p>
            </div>
            <span className="sg-mono" style={{ color: "#64748b" }}>
              Key: {idemKey}
            </span>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="sg-stack">
            <div className="sg-form-grid">
              <div className="sg-field">
                <label className="sg-label" htmlFor="sg-urgency">
                  Urgency
                </label>
                <select
                  id="sg-urgency"
                  className="sg-select"
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value as UrgencyLevel)}
                >
                  {URGENCY_LEVELS.map((u) => (
                    <option key={u} value={u}>
                      {formatLabel(u)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sg-field">
                <label className="sg-label" htmlFor="sg-student-id">
                  Student UUID (optional)
                </label>
                <input
                  id="sg-student-id"
                  className="sg-input"
                  placeholder="Optional student UUID"
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                />
              </div>
              <div className="sg-field">
                <label className="sg-label" htmlFor="sg-subject-id">
                  Named Subject User UUID (optional — excluded from all access)
                </label>
                <input
                  id="sg-subject-id"
                  className="sg-input"
                  placeholder="Optional staff/user UUID named in concern"
                  value={subjectUserId}
                  onChange={(e) => setSubjectUserId(e.target.value)}
                />
              </div>
            </div>

            <div className="sg-field">
              <label className="sg-label" htmlFor="sg-body">
                Concern Statement (optional, max 4000 characters)
              </label>
              <textarea
                id="sg-body"
                className="sg-textarea"
                style={{ minHeight: "130px" }}
                maxLength={4000}
                placeholder="Describe factual observations, dates, and who was present. Leave blank if details are not yet known."
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>

            <div className="sg-row-actions">
              <button type="submit" className="sg-btn sg-btn-primary" disabled={submitting}>
                {submitting ? "Submitting Confidentially…" : "Submit Confidential Concern"}
              </button>
            </div>
          </form>
        </section>

        {sessionReceipts.length > 0 ? (
          <section className="sg-panel">
            <div className="sg-panel-header">
              <div>
                <h2 className="sg-panel-title">Receipts Issued This Session</h2>
                <p className="sg-panel-sub">
                  Case numbers only — no narratives or case details are retained or accessible here.
                </p>
              </div>
            </div>
            <table className="sg-table">
              <thead>
                <tr>
                  <th>Case Number</th>
                  <th>Submitted Urgency</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {sessionReceipts.map((r) => (
                  <tr key={r.case_no}>
                    <td className="sg-mono" style={{ fontWeight: 700 }}>
                      {r.case_no}
                    </td>
                    <td>{formatLabel(r.urgency)}</td>
                    <td className="sg-tabular">{formatDateTime(r.submitted_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>
    </div>
  );
}
